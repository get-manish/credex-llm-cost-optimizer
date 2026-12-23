import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { getConfig, type AppConfig } from "@/server/config";
import {
  AIProviderError,
  type AIConversationMessage,
  type AIProvider,
  type AIProviderResponse,
  type AIRequest,
  type AIStreamChunk,
} from "@/server/ai/types";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export type GeminiStructuredInput = {
  systemPrompt: string;
  userPrompt: string;
  schema: Record<string, unknown>;
  model: string;
  maxOutputTokens: number;
  signal: AbortSignal;
};

export type GeminiStructuredOutput = {
  text: string;
  inputTokens: number;
  outputTokens: number;
  model: string;
};

export type GeminiProviderConfig = Pick<
  AppConfig,
  "GEMINI_API_KEY" | "GEMINI_MODEL" | "LLM_REQUEST_TIMEOUT_MS" | "LLM_MAX_OUTPUT_TOKENS"
>;

type GeminiLike = {
  models: {
    generateContent: (params: Record<string, unknown>) => Promise<GeminiResponseLike>;
    generateContentStream?: (
      params: Record<string, unknown>,
    ) => Promise<AsyncGenerator<GeminiResponseLike, void, unknown>>;
  };
};

type GeminiResponseLike = {
  text?: string;
  candidates?: Array<{ finishReason?: string }>;
  promptFeedback?: { blockReason?: string };
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
};

function safeText(response: GeminiResponseLike): string {
  try {
    return response.text ?? "";
  } catch {
    return "";
  }
}

function isAbortOrTimeout(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const name = error.name.toLowerCase();
  const message = error.message.toLowerCase();
  return (
    name.includes("abort") ||
    name.includes("timeout") ||
    message.includes("abort") ||
    message.includes("timeout") ||
    message.includes("timed out")
  );
}

function readStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const candidate = error as {
    status?: unknown;
    statusCode?: unknown;
    code?: unknown;
    response?: { status?: unknown };
  };
  for (const value of [
    candidate.status,
    candidate.statusCode,
    candidate.response?.status,
    candidate.code,
  ]) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && /^\d{3}$/.test(value)) return Number(value);
  }
  return undefined;
}

function readRetryAfterSeconds(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const record = error as {
    retryAfterSeconds?: unknown;
    retryAfter?: unknown;
    headers?: Record<string, string | undefined>;
    response?: { headers?: { get?: (name: string) => string | null } };
  };
  const direct = record.retryAfterSeconds ?? record.retryAfter;
  if (typeof direct === "number" && direct > 0) return direct;
  const headerValue =
    record.headers?.["retry-after"] ?? record.response?.headers?.get?.("retry-after");
  if (typeof headerValue === "string") {
    const seconds = Number(headerValue);
    if (Number.isFinite(seconds) && seconds > 0) return seconds;
  }
  return undefined;
}

/**
 * Convert an arbitrary SDK error into a safe allowlisted error. Raw provider
 * messages may contain request details, so they are never returned or logged.
 */
export function classifyGeminiError(error: unknown): AIProviderError {
  if (error instanceof AIProviderError) return error;
  if (isAbortOrTimeout(error)) {
    return new AIProviderError("timeout", {
      provider: "gemini",
      message: "Gemini request timed out.",
    });
  }
  const status = readStatus(error);
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (
    status === 429 ||
    message.includes("429") ||
    message.includes("resource_exhausted") ||
    message.includes("rate limit") ||
    message.includes("quota exceeded") ||
    message.includes("too many requests")
  ) {
    return new AIProviderError("rate_limited", {
      provider: "gemini",
      message: "Gemini rate limit reached.",
      retryAfterSeconds: readRetryAfterSeconds(error),
    });
  }
  return new AIProviderError("unavailable", {
    provider: "gemini",
    message: "Gemini is temporarily unavailable.",
  });
}

function buildSystemInstruction(input: AIRequest): string | undefined {
  const parts: string[] = [];
  if (input.systemInstruction?.trim()) parts.push(input.systemInstruction.trim());
  for (const message of input.conversationHistory ?? []) {
    if (message.role === "system" && message.content.trim()) {
      parts.push(message.content.trim());
    }
  }
  return parts.length > 0 ? parts.join("\n\n") : undefined;
}

function buildContents(
  input: AIRequest,
): Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> | string {
  const history = (input.conversationHistory ?? []).filter(
    (message): message is AIConversationMessage =>
      message.role !== "system" && Boolean(message.content?.trim()),
  );
  if (history.length === 0) return input.message;
  const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = history.map(
    (message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    }),
  );
  contents.push({ role: "user", parts: [{ text: input.message }] });
  return contents;
}

function usageFromResponse(response: GeminiResponseLike): {
  inputTokens: number;
  outputTokens: number;
} {
  const usage = response.usageMetadata;
  return {
    inputTokens: Math.max(0, Math.trunc(usage?.promptTokenCount ?? 0)),
    // Output pricing includes thinking tokens, so count candidates + thoughts.
    outputTokens: Math.max(
      0,
      Math.trunc((usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0)),
    ),
  };
}

/**
 * Dedicated Google Gemini provider using the official @google/genai SDK.
 * Every call stays on the server; the API key is read only from config.
 */
export class GeminiProvider implements AIProvider {
  readonly id = "gemini" as const;
  readonly label = "Gemini AI";

  private readonly explicitConfig?: GeminiProviderConfig;

  constructor(config?: GeminiProviderConfig) {
    this.explicitConfig = config;
  }

  private config(): GeminiProviderConfig {
    return this.explicitConfig ?? getConfig();
  }

  model(): string {
    return this.config().GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  }

  async isAvailable(): Promise<boolean> {
    return Boolean(this.config().GEMINI_API_KEY);
  }

  private client(): GeminiLike {
    const config = this.config();
    if (!config.GEMINI_API_KEY) {
      throw new AIProviderError("not_configured", {
        provider: "gemini",
        message: "Gemini is not configured on this deployment.",
      });
    }
    return new GoogleGenAI({ apiKey: config.GEMINI_API_KEY }) as unknown as GeminiLike;
  }

  private async runWithAbort<T>(
    parentSignal: AbortSignal | undefined,
    operation: (signal: AbortSignal, isTimedOut: () => boolean) => Promise<T>,
  ): Promise<T> {
    const timeoutMs = this.config().LLM_REQUEST_TIMEOUT_MS;
    const controller = new AbortController();
    let timedOut = false;
    const onAbort = () => controller.abort();
    if (parentSignal) {
      if (parentSignal.aborted) controller.abort();
      else parentSignal.addEventListener("abort", onAbort, { once: true });
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
        reject(
          new AIProviderError("timeout", {
            provider: "gemini",
            message: "Gemini request timed out.",
          }),
        );
      }, timeoutMs);
    });
    try {
      return await Promise.race([operation(controller.signal, () => timedOut), timeoutPromise]);
    } catch (error) {
      if (timedOut || parentSignal?.aborted) {
        throw new AIProviderError("timeout", {
          provider: "gemini",
          message: "Gemini request timed out.",
        });
      }
      throw classifyGeminiError(error);
    } finally {
      if (timer) clearTimeout(timer);
      parentSignal?.removeEventListener("abort", onAbort);
    }
  }

  async generateResponse(input: AIRequest): Promise<AIProviderResponse> {
    const config = this.config();
    const ai = this.client();
    const model = this.model();
    const response = await this.runWithAbort(input.signal, (signal) =>
      ai.models.generateContent({
        model,
        contents: buildContents(input),
        config: {
          ...(buildSystemInstruction(input)
            ? { systemInstruction: buildSystemInstruction(input) }
            : {}),
          maxOutputTokens: Math.min(
            input.maxOutputTokens ?? config.LLM_MAX_OUTPUT_TOKENS,
            config.LLM_MAX_OUTPUT_TOKENS,
          ),
          temperature: input.temperature ?? 0.2,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL, includeThoughts: false },
          httpOptions: {
            timeout: config.LLM_REQUEST_TIMEOUT_MS,
            retryOptions: { attempts: 1 },
          },
          abortSignal: signal,
        },
      }),
    );

    if (response.promptFeedback?.blockReason) {
      throw new AIProviderError("invalid_output", {
        provider: "gemini",
        message: "Gemini blocked the request.",
      });
    }
    const finishReason = response.candidates?.[0]?.finishReason;
    if (finishReason && finishReason !== "STOP") {
      throw new AIProviderError("invalid_output", {
        provider: "gemini",
        message:
          finishReason === "MAX_TOKENS"
            ? "Gemini response was truncated before completion."
            : "Gemini response did not finish normally.",
      });
    }
    const text = safeText(response).trim();
    if (!text) {
      throw new AIProviderError("invalid_output", {
        provider: "gemini",
        message: "Gemini returned an empty response.",
      });
    }
    const usage = usageFromResponse(response);
    return {
      content: text,
      provider: "gemini",
      providerLabel: this.label,
      model,
      usage,
    };
  }

  async *streamResponse(input: AIRequest): AsyncGenerator<AIStreamChunk, void, unknown> {
    const config = this.config();
    const ai = this.client();
    const model = this.model();
    const timeoutMs = config.LLM_REQUEST_TIMEOUT_MS;
    const controller = new AbortController();
    let timedOut = false;
    const onAbort = () => controller.abort();
    if (input.signal) {
      if (input.signal.aborted) controller.abort();
      else input.signal.addEventListener("abort", onAbort, { once: true });
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
        reject(
          new AIProviderError("timeout", {
            provider: "gemini",
            message: "Gemini request timed out.",
          }),
        );
      }, timeoutMs);
    });

    let emitted = false;
    let fullText = "";
    let lastResponse: GeminiResponseLike | undefined;
    try {
      if (!ai.models.generateContentStream) {
        throw new AIProviderError("unavailable", {
          provider: "gemini",
          message: "Gemini streaming is unavailable in this SDK configuration.",
        });
      }
      const stream = await Promise.race([
        ai.models.generateContentStream({
          model,
          contents: buildContents(input),
          config: {
            ...(buildSystemInstruction(input)
              ? { systemInstruction: buildSystemInstruction(input) }
              : {}),
            maxOutputTokens: Math.min(
              input.maxOutputTokens ?? config.LLM_MAX_OUTPUT_TOKENS,
              config.LLM_MAX_OUTPUT_TOKENS,
            ),
            temperature: input.temperature ?? 0.2,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL, includeThoughts: false },
            httpOptions: {
              timeout: timeoutMs,
              retryOptions: { attempts: 1 },
            },
            abortSignal: controller.signal,
          },
        }),
        timeoutPromise,
      ]);
      const iterator = stream[Symbol.asyncIterator]();
      try {
        while (true) {
          const next = await Promise.race([iterator.next(), timeoutPromise]);
          if (next.done) break;
          const chunk = next.value;
          if (timedOut || input.signal?.aborted) {
            throw new AIProviderError("timeout", {
              provider: "gemini",
              message: "Gemini request timed out.",
            });
          }
          lastResponse = chunk;
          const text = safeText(chunk);
          if (text) {
            emitted = true;
            fullText += text;
            yield { type: "delta", content: text };
          }
        }
      } finally {
        try {
          const cleanup = iterator.return?.();
          if (cleanup) void Promise.resolve(cleanup).catch(() => undefined);
        } catch {
          // Ignore cleanup errors; the request already failed or completed.
        }
      }
      if (timedOut) {
        throw new AIProviderError("timeout", {
          provider: "gemini",
          message: "Gemini request timed out.",
        });
      }
      if (lastResponse?.promptFeedback?.blockReason) {
        throw new AIProviderError("invalid_output", {
          provider: "gemini",
          message: "Gemini blocked the request.",
        });
      }
      const finishReason = lastResponse?.candidates?.[0]?.finishReason;
      if (finishReason && finishReason !== "STOP") {
        throw new AIProviderError("invalid_output", {
          provider: "gemini",
          message:
            finishReason === "MAX_TOKENS"
              ? "Gemini response was truncated before completion."
              : "Gemini response did not finish normally.",
        });
      }
      if (!fullText.trim()) {
        throw new AIProviderError("invalid_output", {
          provider: "gemini",
          message: "Gemini returned an empty response.",
        });
      }
      const usage = usageFromResponse(lastResponse ?? {});
      const response: AIProviderResponse = {
        content: fullText.trim(),
        provider: "gemini",
        providerLabel: this.label,
        model,
        usage,
      };
      yield { type: "done", response };
    } catch (error) {
      if (error instanceof AIProviderError) {
        if (emitted && error.code !== "timeout" && error.code !== "rate_limited") {
          throw new AIProviderError("stream_interrupted", {
            provider: "gemini",
            message: "Gemini streaming was interrupted before completion.",
            cause: error,
          });
        }
        throw error;
      }
      const classified =
        timedOut || input.signal?.aborted
          ? new AIProviderError("timeout", {
              provider: "gemini",
              message: "Gemini request timed out.",
            })
          : classifyGeminiError(error);
      if (emitted && classified.code !== "timeout" && classified.code !== "rate_limited") {
        throw new AIProviderError("stream_interrupted", {
          provider: "gemini",
          message: "Gemini streaming was interrupted before completion.",
          cause: error,
        });
      }
      throw classified;
    } finally {
      if (timer) clearTimeout(timer);
      input.signal?.removeEventListener("abort", onAbort);
    }
  }

  /**
   * Structured JSON call used by plain-English intake. Validates finish
   * reason and returns usage metadata; errors are allowlisted upstream.
   */
  async generateStructuredIntake(input: GeminiStructuredInput): Promise<GeminiStructuredOutput> {
    const config = this.config();
    const ai = this.client();
    const response = await this.runWithAbort(input.signal, (signal) =>
      ai.models.generateContent({
        model: input.model,
        contents: input.userPrompt,
        config: {
          systemInstruction: input.systemPrompt,
          maxOutputTokens: input.maxOutputTokens,
          temperature: 0,
          responseMimeType: "application/json",
          responseJsonSchema: input.schema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL, includeThoughts: false },
          httpOptions: {
            timeout: config.LLM_REQUEST_TIMEOUT_MS,
            retryOptions: { attempts: 1 },
          },
          abortSignal: signal,
        },
      }),
    );

    const candidate = response.candidates?.[0];
    const finishReason = candidate?.finishReason;
    if (finishReason && finishReason !== "STOP") {
      throw new AIProviderError("invalid_output", {
        provider: "gemini",
        message:
          finishReason === "MAX_TOKENS"
            ? "The AI response was truncated before completing the required JSON."
            : "The AI response did not finish normally.",
      });
    }
    if (response.promptFeedback?.blockReason) {
      throw new AIProviderError("invalid_output", {
        provider: "gemini",
        message: "The AI service blocked the request.",
      });
    }
    const text = safeText(response);
    if (!text.trim()) {
      throw new AIProviderError("invalid_output", {
        provider: "gemini",
        message: "The AI response contained no structured output.",
      });
    }
    const usage = usageFromResponse(response);
    return {
      text,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      model: input.model,
    };
  }
}
