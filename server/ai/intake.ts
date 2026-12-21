import { GoogleGenAI, ThinkingLevel } from "@google/genai";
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
import {
  buildIntakeUserPrompt,
  INTAKE_JSON_SCHEMA,
  INTAKE_SYSTEM_PROMPT,
} from "@/server/ai/prompts";

export type IntakeErrorCode =
  "ai_not_configured" | "ai_unavailable" | "ai_timeout" | "ai_invalid_output";

export class IntakeServiceError extends Error {
  readonly code: IntakeErrorCode;
  constructor(code: IntakeErrorCode, message: string) {
    super(message);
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
// Model alias normalization (only against the supported catalogue)
// ---------------------------------------------------------------------------

const normaliseAliasKey = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, "");

const ALIAS_TO_ID = new Map<string, string>();

function registerAlias(alias: string, id: string): void {
  const key = normaliseAliasKey(alias);
  if (key && !ALIAS_TO_ID.has(key)) ALIAS_TO_ID.set(key, id);
}

for (const model of PRICING_CATALOGUE.models) {
  registerAlias(model.id, model.id);
  registerAlias(model.apiModelId, model.id);
  registerAlias(model.displayName, model.id);
  registerAlias(model.displayName.replace(/\s*\([^)]*\)\s*/g, ""), model.id);
}

// Common human-readable aliases. These only point at existing catalogue ids.
const COMMON_ALIASES: Array<[string, string]> = [
  ["gpt 6.3 astra", "openai:gpt-6.3-astra"],
  ["gpt-6.3-astra", "openai:gpt-6.3-astra"],
  ["astra", "openai:gpt-6.3-astra"],
  ["gpt 6.2 sol", "openai:gpt-6.2-sol"],
  ["sol", "openai:gpt-6.2-sol"],
  ["gpt 6 luna", "openai:gpt-6-luna"],
  ["gpt-6-luna", "openai:gpt-6-luna"],
  ["luna", "openai:gpt-6-luna"],
  ["claude opus 5.6", "anthropic:claude-opus-5.6"],
  ["opus 5.6", "anthropic:claude-opus-5.6"],
  ["opus", "anthropic:claude-opus-5.6"],
  ["claude sonnet 5.6", "anthropic:claude-sonnet-5.6"],
  ["sonnet 5.6", "anthropic:claude-sonnet-5.6"],
  ["sonnet", "anthropic:claude-sonnet-5.6"],
  ["claude haiku 5.5", "anthropic:claude-haiku-5.5"],
  ["haiku 5.5", "anthropic:claude-haiku-5.5"],
  ["haiku", "anthropic:claude-haiku-5.5"],
  ["gemini 4 carbon", "google:gemini-4-carbon"],
  ["gemini carbon", "google:gemini-4-carbon"],
  ["gemini 4 neon", "google:gemini-4-neon"],
  ["gemini neon", "google:gemini-4-neon"],
  ["gemini 4 helium", "google:gemini-helium"],
  ["gemini-4-helium", "google:gemini-helium"],
  ["gemini helium", "google:gemini-helium"],
  ["helium", "google:gemini-helium"],
  ["gemini 3.5 flash lite", "google:gemini-3.5-flash-lite"],
  ["gemini flash lite", "google:gemini-3.5-flash-lite"],
  ["flash-lite", "google:gemini-3.5-flash-lite"],
  ["mistral large 4", "mistral:mistral-large-4-0"],
  ["mistral large", "mistral:mistral-large-4-0"],
  ["mistral small 4", "mistral:mistral-small-4-0-26-03"],
  ["mistral small", "mistral:mistral-small-4-0-26-03"],
  ["mistral 5 nano", "mistral:mistral-5-nano"],
  ["mistral nano", "mistral:mistral-5-nano"],
  ["deepseek v4 pro", "deepseek:deepseek-v4-pro"],
  ["deepseek pro", "deepseek:deepseek-v4-pro"],
  ["deepseek v4.1 flash", "deepseek:deepseek-flash"],
  ["deepseek flash", "deepseek:deepseek-flash"],
  ["glm 5.3", "together:zai-org/GLM-5.3"],
  ["glm-5.3", "together:zai-org/GLM-5.3"],
  ["minimax m3.1 flash", "together:MiniMaxAI/MiniMax-M3.1-Flash"],
  ["minimax m3 1 flash", "together:MiniMaxAI/MiniMax-M3.1-Flash"],
  ["glm 5.3 flash", "together:zai-org/GLM-5.3-Flash"],
  ["glm-5.3-flash", "together:zai-org/GLM-5.3-Flash"],
];
for (const [alias, id] of COMMON_ALIASES) registerAlias(alias, id);

/** Resolve a model alias to a supported catalogue id, or null. */
export function normalizeModelAlias(alias: string): string | null {
  const exact = ALIAS_TO_ID.get(normaliseAliasKey(alias));
  if (exact) return exact;
  // Last attempt: provider-prefixed api id forms such as "openai/gpt-6.2-sol".
  const withoutProvider = alias.includes("/") ? alias.split("/").slice(1).join("/") : alias;
  return ALIAS_TO_ID.get(normaliseAliasKey(withoutProvider)) ?? null;
}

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

    lines.push({
      line: validatedLine.data,
      inferredFields: inferred,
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

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

/**
 * Call Gemini through the official @google/genai SDK, server-side only.
 * Uses structured JSON output, bounded output tokens, minimal thinking, and
 * an abort signal wired to the intake timeout. The API key never leaves the
 * server. Exported for adapter tests; route code goes through
 * `extractWorkloadFromDescription`.
 */
export async function callGeminiModel(
  input: IntakeModelCallInput,
  config: AppConfig = getConfig(),
): Promise<IntakeModelCallOutput> {
  if (!config.GEMINI_API_KEY) {
    throw new IntakeServiceError(
      "ai_not_configured",
      "Plain-English intake is not configured on this deployment. Use the manual form instead.",
    );
  }
  const ai = new GoogleGenAI({ apiKey: config.GEMINI_API_KEY });

  const response = await ai.models.generateContent({
    model: input.model,
    contents: input.userPrompt,
    config: {
      systemInstruction: input.systemPrompt,
      maxOutputTokens: input.maxOutputTokens,
      temperature: 0,
      responseMimeType: "application/json",
      responseJsonSchema: input.schema as unknown as Record<string, unknown>,
      thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL, includeThoughts: false },
      httpOptions: {
        timeout: config.LLM_REQUEST_TIMEOUT_MS,
        retryOptions: { attempts: 1 },
      },
      abortSignal: input.signal,
    },
  });

  const candidate = response.candidates?.[0];
  const finishReason = candidate?.finishReason;
  if (finishReason && finishReason !== "STOP") {
    throw new IntakeSchemaError(
      finishReason === "MAX_TOKENS"
        ? "The AI response was truncated before completing the required JSON."
        : "The AI response did not finish normally.",
      [`finishReason: ${finishReason}`],
    );
  }
  if (response.promptFeedback?.blockReason) {
    throw new IntakeSchemaError("The AI service blocked the request.", [
      `blockReason: ${response.promptFeedback.blockReason}`,
    ]);
  }

  let text = "";
  try {
    text = response.text ?? "";
  } catch {
    text = "";
  }
  if (!text.trim()) {
    throw new IntakeSchemaError("The AI response contained no structured output.", []);
  }

  const usage = response.usageMetadata;
  // Output pricing includes thinking tokens; count candidates + thoughts so
  // budget reconciliation cannot under-book a response with reasoning.
  return {
    text,
    inputTokens: usage?.promptTokenCount ?? 0,
    outputTokens: (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0),
  };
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
  const model = config.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL;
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
