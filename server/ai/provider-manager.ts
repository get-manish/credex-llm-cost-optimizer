import { getConfig, type AppConfig } from "@/server/config";
import { ExtractiveProvider } from "@/server/ai/extractive-provider";
import { GeminiProvider } from "@/server/ai/gemini-provider";
import {
  AIManagerError,
  AIProviderError,
  toSafeAIErrorMessage,
  type AIAttemptSummary,
  type AIConversationMessage,
  type AIErrorCode,
  type AIProvider,
  type AIProviderId,
  type AIProviderResponse,
  type AIRequest,
  type AIResponse,
  type AIStreamChunk,
} from "@/server/ai/types";

export type ProviderManagerOptions = {
  config?: AppConfig;
  providers?: Partial<Record<AIProviderId, AIProvider>>;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  now?: () => number;
};

export function resolveProviderName(value: string): AIProviderId | null {
  const normalized = value.trim().toLowerCase();
  // The project's pre-existing AI provider is Gemini, so "existing" aliases it.
  if (normalized === "existing" || normalized === "gemini") return "gemini";
  if (normalized === "extractive") return "extractive";
  return null;
}

/** Resolve the configured ordered, de-duplicated provider chain. */
export function resolveProviderChain(config: AppConfig = getConfig()): AIProviderId[] {
  const configured: string[] = [config.AI_PRIMARY_PROVIDER];
  if (config.AI_ENABLE_AUTO_FALLBACK === "true") {
    configured.push(config.AI_SECONDARY_PROVIDER, config.AI_FALLBACK_PROVIDER);
  }
  const chain: AIProviderId[] = [];
  for (const value of configured) {
    const resolved = resolveProviderName(value);
    if (resolved && !chain.includes(resolved)) chain.push(resolved);
  }
  return chain;
}

export function isRetryableAIError(error: unknown): error is AIProviderError {
  return error instanceof AIProviderError && error.retryable;
}

/** Exponential backoff with a bounded respect for provider Retry-After. */
export function computeRetryDelayMs(
  error: AIProviderError,
  attempt: number,
  baseDelayMs: number,
): number {
  const exponential = baseDelayMs * 2 ** Math.max(0, attempt - 1);
  const requested = (error.retryAfterSeconds ?? 0) * 1_000;
  // Never sleep for minutes inside a request; cap Retry-After at 3 seconds.
  const boundedRequested = Math.min(Math.max(0, requested), 3_000);
  return Math.min(5_000, Math.max(exponential, boundedRequested));
}

function normaliseProviderError(error: unknown, provider: AIProviderId): AIProviderError {
  if (error instanceof AIProviderError) {
    // Preserve only allowlisted fields. Raw provider messages may contain
    // request metadata or credentials and must never reach clients or logs.
    return new AIProviderError(error.code, {
      provider,
      retryable: error.retryable,
      retryAfterSeconds: error.retryAfterSeconds,
      message: toSafeAIErrorMessage(error.code),
      cause: error,
    });
  }
  if (error instanceof AIManagerError) {
    return new AIProviderError(error.code, {
      provider,
      retryable: false,
      message: toSafeAIErrorMessage(error.code),
    });
  }
  if (error instanceof Error) {
    const lower = `${error.name} ${error.message}`.toLowerCase();
    if (lower.includes("timeout") || lower.includes("abort")) {
      return new AIProviderError("timeout", {
        provider,
        message: toSafeAIErrorMessage("timeout"),
      });
    }
  }
  return new AIProviderError("unavailable", {
    provider,
    message: toSafeAIErrorMessage("unavailable"),
  });
}

function normaliseMessageContent(content: unknown): string {
  return typeof content === "string" ? content.trim() : "";
}

function sanitiseRequest(input: AIRequest, config: AppConfig): AIRequest {
  const message = normaliseMessageContent(input?.message);
  if (!message) {
    throw new AIManagerError("invalid_request", [], "Message must not be empty.");
  }
  if (message.length > config.AI_MAX_MESSAGE_CHARS) {
    throw new AIManagerError(
      "invalid_request",
      [],
      `Message must be ${config.AI_MAX_MESSAGE_CHARS} characters or fewer.`,
    );
  }

  const requestedHistory = Array.isArray(input.conversationHistory)
    ? input.conversationHistory
        .filter(
          (entry): entry is AIConversationMessage =>
            Boolean(entry) &&
            (entry.role === "user" || entry.role === "assistant" || entry.role === "system") &&
            normaliseMessageContent(entry.content).length > 0,
        )
        .map((entry) => ({ role: entry.role, content: entry.content.trim() }))
    : [];
  const maxMessages = config.AI_MAX_HISTORY_MESSAGES;
  const recent = maxMessages <= 0 ? [] : requestedHistory.slice(-maxMessages);
  const kept: AIConversationMessage[] = [];
  let usedChars = 0;
  for (let index = recent.length - 1; index >= 0; index -= 1) {
    const entry = recent[index]!;
    const remaining = config.AI_MAX_HISTORY_CHARS - usedChars;
    if (remaining <= 0) break;
    const content =
      entry.content.length > remaining ? entry.content.slice(-remaining) : entry.content;
    kept.push({ role: entry.role, content });
    usedChars += content.length;
  }
  kept.reverse();

  const systemInstruction = input.systemInstruction?.trim().slice(0, 8_000);
  return {
    message,
    conversationHistory: kept,
    ...(systemInstruction ? { systemInstruction } : {}),
    ...(typeof input.maxOutputTokens === "number" && Number.isFinite(input.maxOutputTokens)
      ? { maxOutputTokens: input.maxOutputTokens }
      : {}),
    ...(typeof input.temperature === "number" && Number.isFinite(input.temperature)
      ? { temperature: input.temperature }
      : {}),
    ...(input.signal ? { signal: input.signal } : {}),
  };
}

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Centralised AI provider manager with ordered failover, per-provider retry
 * with exponential backoff, request timeouts, and consistent response shapes.
 */
export class ProviderManager {
  private readonly config: AppConfig;
  private readonly providers: Record<AIProviderId, AIProvider>;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly timeoutMs: number;
  private readonly now: () => number;

  constructor(options: ProviderManagerOptions = {}) {
    this.config = options.config ?? getConfig();
    const defaultProviders: Record<AIProviderId, AIProvider> = {
      gemini: new GeminiProvider(this.config),
      extractive: new ExtractiveProvider(),
    };
    this.providers = {
      gemini: options.providers?.gemini ?? defaultProviders.gemini,
      extractive: options.providers?.extractive ?? defaultProviders.extractive,
    };
    this.sleep = options.sleep ?? defaultSleep;
    this.timeoutMs = options.timeoutMs ?? this.config.LLM_REQUEST_TIMEOUT_MS;
    this.now = options.now ?? (() => Date.now());
  }

  providerChain(): AIProviderId[] {
    return resolveProviderChain(this.config);
  }

  private async withTimeout<T>(
    parentSignal: AbortSignal | undefined,
    operation: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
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
            message: toSafeAIErrorMessage("timeout"),
          }),
        );
      }, this.timeoutMs);
    });
    try {
      return await Promise.race([operation(controller.signal), timeoutPromise]);
    } catch (error) {
      if (timedOut || parentSignal?.aborted) {
        throw new AIProviderError("timeout", {
          message: toSafeAIErrorMessage("timeout"),
        });
      }
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
      parentSignal?.removeEventListener("abort", onAbort);
    }
  }

  private async checkAvailability(provider: AIProvider): Promise<boolean> {
    try {
      return await provider.isAvailable();
    } catch {
      return false;
    }
  }

  async generateResponse(input: AIRequest): Promise<AIResponse> {
    const startedAt = this.now();
    const prepared = sanitiseRequest(input, this.config);
    const chain = this.providerChain();
    const attempts: AIAttemptSummary[] = [];
    let lastError: AIProviderError | null = null;
    let sawProvider = false;

    for (const providerId of chain) {
      const provider = this.providers[providerId];
      if (!provider) continue;
      const available = await this.checkAvailability(provider);
      if (!available) {
        attempts.push({
          provider: providerId,
          attempt: 1,
          status: "skipped",
          code: "not_configured",
          durationMs: 0,
        });
        lastError = new AIProviderError("not_configured", { provider: providerId });
        continue;
      }
      sawProvider = true;
      const maxAttempts = this.config.AI_MAX_RETRIES + 1;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const attemptStarted = this.now();
        try {
          const response = await this.withTimeout(prepared.signal, (signal) =>
            provider.generateResponse({ ...prepared, signal }),
          );
          const durationMs = Math.max(0, this.now() - attemptStarted);
          attempts.push({
            provider: providerId,
            attempt,
            status: "success",
            durationMs,
          });
          const primaryProvider = chain[0];
          const finalResponse: AIResponse = {
            ...response,
            provider: response.provider ?? providerId,
            fallbackUsed: response.provider !== primaryProvider,
            attempts,
            durationMs: Math.max(0, this.now() - startedAt),
          };
          return finalResponse;
        } catch (error) {
          const aiError = normaliseProviderError(error, providerId);
          lastError = aiError;
          const durationMs = Math.max(0, this.now() - attemptStarted);
          attempts.push({
            provider: providerId,
            attempt,
            status: aiError.code === "timeout" ? "timeout" : "failed",
            code: aiError.code,
            durationMs,
          });
          if (!aiError.retryable || attempt >= maxAttempts) break;
          const delay = computeRetryDelayMs(aiError, attempt, this.config.AI_RETRY_BASE_DELAY_MS);
          await this.sleep(delay);
          if (prepared.signal?.aborted) {
            throw new AIManagerError("timeout", attempts, toSafeAIErrorMessage("timeout"));
          }
        }
      }
    }

    if (!sawProvider && lastError?.code === "not_configured") {
      throw new AIManagerError("not_configured", attempts, toSafeAIErrorMessage("not_configured"));
    }
    throw new AIManagerError(
      lastError?.code ?? "unavailable",
      attempts,
      toSafeAIErrorMessage(lastError?.code ?? "unavailable"),
    );
  }

  async *streamResponse(
    input: AIRequest,
  ): AsyncGenerator<AIStreamChunk<AIResponse>, void, unknown> {
    const startedAt = this.now();
    const prepared = sanitiseRequest(input, this.config);
    const chain = this.providerChain();
    const attempts: AIAttemptSummary[] = [];
    let lastError: AIProviderError | null = null;
    let sawProvider = false;

    for (const providerId of chain) {
      const provider = this.providers[providerId];
      if (!provider) continue;
      const available = await this.checkAvailability(provider);
      if (!available) {
        attempts.push({
          provider: providerId,
          attempt: 1,
          status: "skipped",
          code: "not_configured",
          durationMs: 0,
        });
        lastError = new AIProviderError("not_configured", { provider: providerId });
        continue;
      }
      sawProvider = true;
      const maxAttempts = this.config.AI_MAX_RETRIES + 1;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const attemptStarted = this.now();
        let emittedContent = false;
        let accumulated = "";
        let streamFailed = false;
        let streamError: AIProviderError | null = null;

        const controller = new AbortController();
        const onParentAbort = () => controller.abort();
        if (prepared.signal) {
          if (prepared.signal.aborted) controller.abort();
          else prepared.signal.addEventListener("abort", onParentAbort, { once: true });
        }
        let timedOut = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
            reject(
              new AIProviderError("timeout", {
                message: toSafeAIErrorMessage("timeout"),
              }),
            );
          }, this.timeoutMs);
        });

        try {
          const iterator = provider
            .streamResponse({ ...prepared, signal: controller.signal })
            [Symbol.asyncIterator]();
          try {
            while (true) {
              const next = await Promise.race([iterator.next(), timeoutPromise]);
              if (next.done) break;
              const chunk = next.value;
              if (chunk.type === "delta") {
                if (chunk.content) {
                  emittedContent = true;
                  accumulated += chunk.content;
                  yield { type: "delta", content: chunk.content };
                }
              } else if (chunk.type === "done") {
                const finalProvider = chunk.response.provider ?? providerId;
                const successEntry: AIAttemptSummary = {
                  provider: providerId,
                  attempt,
                  status: "success",
                  durationMs: Math.max(0, this.now() - attemptStarted),
                };
                attempts.push(successEntry);
                const response: AIResponse = {
                  ...chunk.response,
                  provider: finalProvider,
                  fallbackUsed: finalProvider !== chain[0],
                  attempts: [...attempts],
                  durationMs: Math.max(0, this.now() - startedAt),
                };
                yield { type: "done", response };
                return;
              } else if (chunk.type === "error") {
                throw new AIProviderError(chunk.error.code, {
                  message: chunk.error.message,
                  provider: providerId,
                });
              }
            }
          } finally {
            // Abort/cleanup must not keep a timed-out request alive.
            try {
              const cleanup = iterator.return?.();
              if (cleanup) void Promise.resolve(cleanup).catch(() => undefined);
            } catch {
              // Ignore cleanup errors; the request already failed or completed.
            }
          }
          if (!accumulated.trim() || !emittedContent) {
            throw new AIProviderError("invalid_output", {
              provider: providerId,
              message: "The provider returned an empty streamed response.",
            });
          }
          const baseResponse: AIProviderResponse = {
            content: accumulated.trim(),
            provider: providerId,
            providerLabel: provider.label,
          };
          const successEntry: AIAttemptSummary = {
            provider: providerId,
            attempt,
            status: "success",
            durationMs: Math.max(0, this.now() - attemptStarted),
          };
          attempts.push(successEntry);
          const response: AIResponse = {
            ...baseResponse,
            fallbackUsed: providerId !== chain[0],
            attempts: [...attempts],
            durationMs: Math.max(0, this.now() - startedAt),
          };
          yield { type: "done", response };
          return;
        } catch (error) {
          const aiError =
            timedOut || prepared.signal?.aborted
              ? new AIProviderError("timeout", {
                  provider: providerId,
                  message: toSafeAIErrorMessage("timeout"),
                })
              : error instanceof AIProviderError && error.code === "stream_interrupted"
                ? error
                : normaliseProviderError(error, providerId);
          lastError = aiError;
          streamError = aiError;
          streamFailed = true;
          attempts.push({
            provider: providerId,
            attempt,
            status: aiError.code === "timeout" ? "timeout" : "failed",
            code: aiError.code,
            durationMs: Math.max(0, this.now() - attemptStarted),
          });
        } finally {
          if (timer) clearTimeout(timer);
          prepared.signal?.removeEventListener("abort", onParentAbort);
        }

        if (streamFailed && streamError) {
          if (emittedContent) {
            // Never splice two providers mid-stream; surface a safe interruption.
            yield {
              type: "error",
              error: {
                code:
                  streamError.code === "timeout"
                    ? "timeout"
                    : streamError.code === "rate_limited"
                      ? "rate_limited"
                      : "stream_interrupted",
                message: toSafeAIErrorMessage(
                  streamError.code === "timeout"
                    ? "timeout"
                    : streamError.code === "rate_limited"
                      ? "rate_limited"
                      : "stream_interrupted",
                ),
              },
            };
            return;
          }
          if (!streamError.retryable || attempt >= maxAttempts) break;
          const delay = computeRetryDelayMs(
            streamError,
            attempt,
            this.config.AI_RETRY_BASE_DELAY_MS,
          );
          await this.sleep(delay);
          if (prepared.signal?.aborted) {
            yield {
              type: "error",
              error: {
                code: "timeout",
                message: toSafeAIErrorMessage("timeout"),
              },
            };
            return;
          }
        }
      }
    }

    const finalCode: AIErrorCode =
      !sawProvider && lastError?.code === "not_configured"
        ? "not_configured"
        : (lastError?.code ?? "unavailable");
    yield {
      type: "error",
      error: {
        code: finalCode,
        message: toSafeAIErrorMessage(finalCode),
      },
    };
  }
}

export function createProviderManager(options: ProviderManagerOptions = {}): ProviderManager {
  return new ProviderManager(options);
}
