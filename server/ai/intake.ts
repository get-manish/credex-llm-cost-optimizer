import {
  INTAKE_FIELDS,
  llmIntakeOutputSchema,
  intakeResultSchema,
  type IntakeField,
  type IntakeResult,
  type LlmIntakeOutput,
} from "@/domain/intake/schema";
import { PRICING_CATALOGUE } from "@/domain/pricing/catalogue";
import type { ProviderId, TaskType } from "@/domain/pricing/types";
import {
  newLineId,
  workloadLineSchema,
  WORKLOAD_LIMITS,
  type WorkloadLine,
} from "@/domain/workload/schema";
import { getConfig, type AppConfig } from "@/server/config";
import { DEFAULT_GEMINI_MODEL, GeminiProvider } from "@/server/ai/gemini-provider";
import { normalizeModelAlias } from "@/server/ai/model-aliases";
import { extractLocalIntakeDraft } from "@/server/ai/extractive-provider";
import { computeRetryDelayMs, resolveProviderChain } from "@/server/ai/provider-manager";
import {
  AIProviderError,
  toSafeAIErrorMessage,
  type AIAttemptSummary,
  type AIProviderId,
} from "@/server/ai/types";
import {
  buildIntakeUserPrompt,
  INTAKE_JSON_SCHEMA,
  INTAKE_SYSTEM_PROMPT,
} from "@/server/ai/prompts";

export type IntakeErrorCode =
  | "ai_not_configured"
  | "ai_unavailable"
  | "ai_timeout"
  | "ai_invalid_output"
  | "ai_insufficient_context";

export class IntakeServiceError extends Error {
  readonly code: IntakeErrorCode;
  constructor(code: IntakeErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "IntakeServiceError";
    this.code = code;
  }
}

export class IntakeSchemaError extends IntakeServiceError {
  readonly issues: string[];
  constructor(message: string, issues: string[] = []) {
    super("ai_invalid_output", message);
    this.name = "IntakeSchemaError";
    this.issues = issues;
  }
}

export type LlmUsage = {
  inputTokens: number;
  outputTokens: number;
  model: string;
};

export type IntakeModelCallInput = {
  systemPrompt: string;
  userPrompt: string;
  schema: typeof INTAKE_JSON_SCHEMA;
  model: string;
  maxOutputTokens: number;
  signal: AbortSignal;
};

export type IntakeModelCallOutput = {
  text: string;
  inputTokens: number;
  outputTokens: number;
};

export type IntakeModelCaller = (input: IntakeModelCallInput) => Promise<IntakeModelCallOutput>;

export type ExtractIntakeDeps = {
  config?: AppConfig;
  callModel?: IntakeModelCaller;
  idFactory?: () => string;
};

// ---------------------------------------------------------------------------
// Validation and normalization of the LLM output
// ---------------------------------------------------------------------------

function appendInferred(fields: IntakeField[], field: IntakeField): IntakeField[] {
  return fields.includes(field) ? fields : [...fields, field];
}

/**
 * Validate raw LLM JSON with Zod, normalize model aliases against the
 * catalogue, and produce review-ready workload lines with inferred-field
 * metadata. Throws IntakeSchemaError on any schema or alias failure.
 */
export function normalizeIntakeOutput(
  raw: unknown,
  idFactory: () => string = newLineId,
): IntakeResult {
  const parsed = llmIntakeOutputSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => {
      const path = issue.path.join(".");
      return `${path || "output"}: ${issue.message}`;
    });
    throw new IntakeSchemaError(
      "The AI response did not match the required workload schema.",
      issues,
    );
  }

  const output: LlmIntakeOutput = parsed.data;
  const warnings = [...output.warnings];
  const lines: IntakeResult["lines"] = [];

  output.lines.forEach((rawLine, index) => {
    const canonicalId = normalizeModelAlias(rawLine.modelId);
    if (!canonicalId) {
      throw new IntakeSchemaError("The AI response used an unsupported model.", [
        `lines.${index}.modelId: model is not in the supported pricing catalogue`,
      ]);
    }
    const model = PRICING_CATALOGUE.models.find((entry) => entry.id === canonicalId);
    if (!model) {
      throw new IntakeSchemaError("The AI response used an unsupported model.", [
        `lines.${index}.modelId: model is not in the supported pricing catalogue`,
      ]);
    }

    let inferred: IntakeField[] = [...new Set(rawLine.inferredFields)];
    if (model.providerId !== rawLine.providerId) {
      inferred = appendInferred(inferred, "providerId");
    }
    if (canonicalId !== rawLine.modelId) {
      inferred = appendInferred(inferred, "modelId");
    }

    // Ensure limits are respected before Zod line validation gives a generic message.
    if (
      rawLine.requestsPerMonth < 1 ||
      rawLine.requestsPerMonth > WORKLOAD_LIMITS.maxRequestsPerMonth
    ) {
      throw new IntakeSchemaError("The AI response contained an out-of-range request volume.", [
        `lines.${index}.requestsPerMonth: must be between 1 and ${WORKLOAD_LIMITS.maxRequestsPerMonth}`,
      ]);
    }
    if (
      rawLine.inputTokensPerRequest < 1 ||
      rawLine.inputTokensPerRequest > WORKLOAD_LIMITS.maxInputTokensPerRequest
    ) {
      throw new IntakeSchemaError("The AI response contained out-of-range input tokens.", [
        `lines.${index}.inputTokensPerRequest: must be between 1 and ${WORKLOAD_LIMITS.maxInputTokensPerRequest}`,
      ]);
    }
    if (
      rawLine.outputTokensPerRequest < 1 ||
      rawLine.outputTokensPerRequest > WORKLOAD_LIMITS.maxOutputTokensPerRequest
    ) {
      throw new IntakeSchemaError("The AI response contained out-of-range output tokens.", [
        `lines.${index}.outputTokensPerRequest: must be between 1 and ${WORKLOAD_LIMITS.maxOutputTokensPerRequest}`,
      ]);
    }
    if (rawLine.repeatedPrefixShare < 0 || rawLine.repeatedPrefixShare > 1) {
      throw new IntakeSchemaError("The AI response contained an invalid repeated-prefix share.", [
        `lines.${index}.repeatedPrefixShare: must be between 0 and 1`,
      ]);
    }
    if (rawLine.batchEligibleShare < 0 || rawLine.batchEligibleShare > 1) {
      throw new IntakeSchemaError("The AI response contained an invalid batch-eligible share.", [
        `lines.${index}.batchEligibleShare: must be between 0 and 1`,
      ]);
    }
    if (
      rawLine.inputTokensPerRequest + rawLine.outputTokensPerRequest >
      model.effectiveContextTokens
    ) {
      throw new IntakeSchemaError("The AI response exceeded the model context limit.", [
        `lines.${index}: input + output tokens exceed ${model.effectiveContextTokens} for ${model.displayName}`,
      ]);
    }
    if (inferred.length > INTAKE_FIELDS.length) {
      throw new IntakeSchemaError("The AI response returned invalid inferred-field metadata.", []);
    }

    const candidateLine: WorkloadLine = {
      id: idFactory(),
      providerId: model.providerId as ProviderId,
      modelId: model.id,
      requestsPerMonth: rawLine.requestsPerMonth,
      inputTokensPerRequest: rawLine.inputTokensPerRequest,
      outputTokensPerRequest: rawLine.outputTokensPerRequest,
      taskType: rawLine.taskType as TaskType,
      qualityRequirement: rawLine.qualityRequirement,
      repeatedPrefixShare: rawLine.repeatedPrefixShare,
      batchEligibleShare: rawLine.batchEligibleShare,
    };
    const validatedLine = workloadLineSchema.safeParse(candidateLine);
    if (!validatedLine.success) {
      throw new IntakeSchemaError("The AI response contained invalid workload values.", [
        ...validatedLine.error.issues.map(
          (issue) => `lines.${index}.${issue.path.join(".")}: ${issue.message}`,
        ),
      ]);
    }

    const fieldStatuses: Record<string, "explicit" | "inferred"> = {};
    const fieldMeta: Record<
      string,
      { value: string | number | null; status: "explicit" | "inferred"; confidence: number }
    > = {};
    for (const field of INTAKE_FIELDS) {
      const isInferred = inferred.includes(field);
      const status = isInferred ? ("inferred" as const) : ("explicit" as const);
      fieldStatuses[field] = status;
      fieldMeta[field] = {
        value: candidateLine[field] ?? null,
        status,
        confidence: isInferred ? 0.8 : 1,
      };
    }

    lines.push({
      line: validatedLine.data,
      label: rawLine.segment.slice(0, 240),
      inferredFields: inferred,
      fieldStatuses,
      fieldMeta,
      notes: rawLine.notes.slice(0, 400),
    });
  });

  // Duplicate line ids would break aggregation; regenerate collisions.
  const seenIds = new Set<string>();
  for (const entry of lines) {
    while (seenIds.has(entry.line.id)) {
      entry.line.id = idFactory();
    }
    seenIds.add(entry.line.id);
  }

  const result = intakeResultSchema.safeParse({ lines, warnings });
  if (!result.success) {
    throw new IntakeSchemaError("The normalized AI response failed validation.", [
      ...result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    ]);
  }
  return result.data;
}

// ---------------------------------------------------------------------------
// Google Gemini API caller with strict structured JSON output
// ---------------------------------------------------------------------------

export { DEFAULT_GEMINI_MODEL, normalizeModelAlias };

/**
 * Call Gemini through the dedicated server-only provider service. Kept as a
 * compatibility wrapper for existing intake tests and callers.
 */
export async function callGeminiModel(
  input: IntakeModelCallInput,
  config: AppConfig = getConfig(),
): Promise<IntakeModelCallOutput> {
  const provider = new GeminiProvider(config);
  try {
    const output = await provider.generateStructuredIntake({
      systemPrompt: input.systemPrompt,
      userPrompt: input.userPrompt,
      schema: input.schema as unknown as Record<string, unknown>,
      model: input.model,
      maxOutputTokens: input.maxOutputTokens,
      signal: input.signal,
    });
    return {
      text: output.text,
      inputTokens: output.inputTokens,
      outputTokens: output.outputTokens,
    };
  } catch (error) {
    if (error instanceof AIProviderError) {
      if (error.code === "not_configured") {
        throw new IntakeServiceError(
          "ai_not_configured",
          "Plain-English intake is not configured on this deployment. Use the manual form instead.",
        );
      }
      if (error.code === "timeout") {
        throw new IntakeServiceError("ai_timeout", "The AI intake request timed out.", {
          cause: error,
        });
      }
      if (error.code === "invalid_output") {
        const issues = error.message.includes("truncated")
          ? ["finishReason: MAX_TOKENS"]
          : error.message.includes("blocked")
            ? ["blockReason: blocked"]
            : [];
        throw new IntakeSchemaError(error.message, issues);
      }
    }
    throw new IntakeServiceError(
      "ai_unavailable",
      "The AI intake service is temporarily unavailable.",
      { cause: error },
    );
  }
}

function isAbortOrTimeout(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const name = error.name.toLowerCase();
  return (
    name === "abortError".toLowerCase() ||
    name.includes("abort") ||
    name.includes("timeout") ||
    error.message.toLowerCase().includes("timeout") ||
    error.message.toLowerCase().includes("aborted")
  );
}

/**
 * Extract workload lines from a description with a strict timeout and safe
 * error mapping. `deps` allows tests to inject a fake model caller.
 */
export async function extractWorkloadFromDescription(
  description: string,
  deps: ExtractIntakeDeps = {},
): Promise<{ result: IntakeResult; usage: LlmUsage }> {
  const config = deps.config ?? getConfig();
  const caller =
    deps.callModel ?? ((modelInput: IntakeModelCallInput) => callGeminiModel(modelInput, config));
  const model = config.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const idFactory = deps.idFactory ?? newLineId;

  const userPrompt = buildIntakeUserPrompt(description);
  const controller = new AbortController();
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      controller.abort();
      reject(new IntakeServiceError("ai_timeout", "The AI intake request timed out."));
    }, config.LLM_REQUEST_TIMEOUT_MS);
  });

  let modelOutput: IntakeModelCallOutput;
  try {
    modelOutput = await Promise.race([
      caller({
        systemPrompt: INTAKE_SYSTEM_PROMPT,
        userPrompt,
        schema: INTAKE_JSON_SCHEMA,
        model,
        maxOutputTokens: config.LLM_MAX_OUTPUT_TOKENS,
        signal: controller.signal,
      }),
      timeoutPromise,
    ]);
  } catch (error) {
    if (error instanceof IntakeServiceError) throw error;
    if (isAbortOrTimeout(error)) {
      throw new IntakeServiceError("ai_timeout", "The AI intake request timed out.");
    }
    // Never expose raw provider errors to the client or logs with user text.
    throw new IntakeServiceError(
      "ai_unavailable",
      "The AI intake service is temporarily unavailable.",
      { cause: error },
    );
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(modelOutput.text);
  } catch {
    throw new IntakeSchemaError("The AI response was not valid JSON.", []);
  }

  const result = normalizeIntakeOutput(parsedJson, idFactory);
  return {
    result,
    usage: {
      inputTokens: Math.max(0, Math.trunc(modelOutput.inputTokens)),
      outputTokens: Math.max(0, Math.trunc(modelOutput.outputTokens)),
      model,
    },
  };
}

// ---------------------------------------------------------------------------
// Structured intake with centralized provider routing and automatic failover
// ---------------------------------------------------------------------------

export type IntakeProviderMeta = {
  provider: AIProviderId;
  providerLabel: string;
  fallbackUsed: boolean;
  model?: string;
};

export type ExtractIntakeWithFallbackDeps = {
  config?: AppConfig;
  callModel?: IntakeModelCaller;
  idFactory?: () => string;
  sleep?: (ms: number) => Promise<void>;
  /** When false, Gemini is skipped but the deterministic local engine still runs. */
  geminiAllowed?: boolean;
};

export type ExtractIntakeWithFallbackResult = {
  result: IntakeResult;
  usage: LlmUsage;
  provider: AIProviderId;
  providerLabel: string;
  fallbackUsed: boolean;
  model?: string;
  attempts: AIAttemptSummary[];
};

const PROVIDER_LABELS: Record<AIProviderId, string> = {
  gemini: "Gemini AI",
  extractive: "Extractive fallback",
};

function defaultFailoverSleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toProviderError(error: unknown, provider: AIProviderId): AIProviderError {
  if (error instanceof AIProviderError) return error;
  if (error instanceof IntakeServiceError) {
    // Preserve allowlisted transport details (for example rate-limit
    // Retry-After) when the structured caller wrapped an AIProviderError.
    if (error.cause instanceof AIProviderError) return error.cause;
    if (error.code === "ai_not_configured") {
      return new AIProviderError("not_configured", {
        provider,
        retryable: false,
        message: error.message,
      });
    }
    if (error.code === "ai_timeout") {
      return new AIProviderError("timeout", {
        provider,
        retryable: true,
        message: toSafeAIErrorMessage("timeout"),
      });
    }
    if (error.code === "ai_invalid_output") {
      return new AIProviderError("invalid_output", {
        provider,
        retryable: false,
        message: toSafeAIErrorMessage("invalid_output"),
      });
    }
    return new AIProviderError("unavailable", {
      provider,
      retryable: true,
      message: toSafeAIErrorMessage("unavailable"),
    });
  }
  return new AIProviderError("unavailable", {
    provider,
    retryable: true,
    message: toSafeAIErrorMessage("unavailable"),
  });
}

/**
 * Extract workload lines using the configured provider chain. Gemini is tried
 * first (with bounded exponential-backoff retries); when it is missing or
 * unavailable, the deterministic extractive fallback parses explicitly stated
 * facts. If the fallback lacks essential context it fails with a clear
 * insufficient-context error instead of inventing values.
 */
export async function extractWorkloadWithFallback(
  description: string,
  deps: ExtractIntakeWithFallbackDeps = {},
): Promise<ExtractIntakeWithFallbackResult> {
  const config = deps.config ?? getConfig();
  const configuredChain = resolveProviderChain(config);
  // The local extractive engine is always available as the final reliability
  // layer, regardless of external configuration or provider availability.
  const chain =
    configuredChain.length === 0
      ? (["extractive"] as AIProviderId[])
      : configuredChain.includes("extractive")
        ? configuredChain
        : ([...configuredChain, "extractive"] as AIProviderId[]);
  const primaryProvider = chain[0];
  const sleep = deps.sleep ?? defaultFailoverSleep;
  const attempts: AIAttemptSummary[] = [];
  let lastError: AIProviderError | null = null;

  for (const providerId of chain) {
    if (providerId === "gemini") {
      if (!config.GEMINI_API_KEY || deps.geminiAllowed === false) {
        attempts.push({
          provider: "gemini",
          attempt: 1,
          status: "skipped",
          code: config.GEMINI_API_KEY ? "unavailable" : "not_configured",
          durationMs: 0,
        });
        lastError = new AIProviderError("not_configured", {
          provider: "gemini",
          retryable: false,
          message: "Plain-English intake is not configured on this deployment.",
        });
        continue;
      }
      const maxAttempts = config.AI_MAX_RETRIES + 1;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const startedAt = Date.now();
        try {
          const { result, usage } = await extractWorkloadFromDescription(description, {
            config,
            callModel: deps.callModel,
            idFactory: deps.idFactory,
          });
          attempts.push({
            provider: "gemini",
            attempt,
            status: "success",
            durationMs: Math.max(0, Date.now() - startedAt),
          });
          return {
            result,
            usage,
            provider: "gemini",
            providerLabel: PROVIDER_LABELS.gemini,
            fallbackUsed: primaryProvider !== "gemini",
            model: usage.model,
            attempts,
          };
        } catch (error) {
          const aiError = toProviderError(error, "gemini");
          lastError = aiError;
          attempts.push({
            provider: "gemini",
            attempt,
            status: aiError.code === "timeout" ? "timeout" : "failed",
            code: aiError.code,
            durationMs: Math.max(0, Date.now() - startedAt),
          });
          if (!aiError.retryable || aiError.code === "timeout" || attempt >= maxAttempts) break;
          await sleep(computeRetryDelayMs(aiError, attempt, config.AI_RETRY_BASE_DELAY_MS));
        }
      }
      continue;
    }

    if (providerId === "extractive") {
      const startedAt = Date.now();
      try {
        const result = extractLocalIntakeDraft(description, deps.idFactory ?? newLineId);
        attempts.push({
          provider: "extractive",
          attempt: 1,
          status: "success",
          durationMs: Math.max(0, Date.now() - startedAt),
        });
        return {
          result,
          usage: { inputTokens: 0, outputTokens: 0, model: "extractive" },
          provider: "extractive",
          providerLabel: PROVIDER_LABELS.extractive,
          fallbackUsed: primaryProvider !== "extractive",
          model: "extractive",
          attempts,
        };
      } catch (error) {
        const aiError = new AIProviderError("invalid_output", {
          provider: "extractive",
          retryable: false,
          message:
            error instanceof IntakeSchemaError
              ? "The local extractive engine could not produce a valid workload draft."
              : toSafeAIErrorMessage("invalid_output"),
        });
        lastError = aiError;
        attempts.push({
          provider: "extractive",
          attempt: 1,
          status: "failed",
          code: aiError.code,
          durationMs: Math.max(0, Date.now() - startedAt),
        });
      }
    }
  }

  if (!lastError) {
    throw new AIProviderError("unavailable", {
      message: toSafeAIErrorMessage("unavailable"),
    });
  }
  if (lastError.code === "insufficient_context") {
    throw new AIProviderError("insufficient_context", {
      message: lastError.message,
      provider: lastError.provider,
    });
  }
  if (lastError.code === "not_configured") {
    throw new AIProviderError("not_configured", {
      message: "Plain-English intake is not configured on this deployment.",
    });
  }
  throw new AIProviderError(lastError.code, {
    message: toSafeAIErrorMessage(lastError.code),
    provider: lastError.provider,
  });
}
