export type AIProviderId = "gemini" | "extractive";

export type AIConversationRole = "user" | "assistant" | "system";

export type AIConversationMessage = {
  role: AIConversationRole;
  content: string;
};

export type AIRequest = {
  message: string;
  conversationHistory?: AIConversationMessage[];
  systemInstruction?: string;
  maxOutputTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
};

export type AISourceReference = {
  id: string;
  role: string;
  label: string;
  excerpt: string;
  score: number;
};

export type AIUsage = {
  inputTokens?: number;
  outputTokens?: number;
};

export type AIProviderResponse = {
  content: string;
  provider: AIProviderId;
  providerLabel: string;
  model?: string;
  citations?: AISourceReference[];
  usage?: AIUsage;
  /** True when deterministic extraction could not find enough grounding. */
  insufficientContext?: boolean;
  /** True when the response is quoted/ranked text only, not generated prose. */
  extractionOnly?: boolean;
};

export type AIAttemptSummary = {
  provider: AIProviderId;
  attempt: number;
  status: "success" | "failed" | "skipped" | "timeout";
  code?: AIErrorCode;
  durationMs: number;
};

export type AIResponse = AIProviderResponse & {
  fallbackUsed: boolean;
  attempts: AIAttemptSummary[];
  durationMs: number;
};

export type AIStreamChunk<TResponse extends AIProviderResponse = AIProviderResponse> =
  | { type: "delta"; content: string }
  | { type: "done"; response: TResponse }
  | { type: "error"; error: { code: AIErrorCode; message: string } };

export interface AIProvider {
  readonly id: AIProviderId;
  readonly label: string;
  generateResponse(input: AIRequest): Promise<AIProviderResponse>;
  streamResponse(input: AIRequest): AsyncGenerator<AIStreamChunk, void, unknown>;
  isAvailable(): Promise<boolean>;
}

export type AIErrorCode =
  | "invalid_request"
  | "not_configured"
  | "unavailable"
  | "timeout"
  | "rate_limited"
  | "invalid_output"
  | "insufficient_context"
  | "stream_interrupted";

export const AI_ERROR_MESSAGES: Record<AIErrorCode, string> = {
  invalid_request: "The AI request is invalid.",
  not_configured: "The AI provider is not configured on this deployment.",
  unavailable: "The AI provider is temporarily unavailable.",
  timeout: "The AI provider request timed out.",
  rate_limited: "The AI provider rate limit has been reached. Try again shortly.",
  invalid_output: "The AI provider returned an output that could not be validated.",
  insufficient_context:
    "There is not enough relevant information in the provided context to answer confidently.",
  stream_interrupted: "The streaming response was interrupted before completion.",
};

export class AIProviderError extends Error {
  readonly code: AIErrorCode;
  readonly retryable: boolean;
  readonly retryAfterSeconds?: number;
  readonly provider?: string;

  constructor(
    code: AIErrorCode,
    options: {
      message?: string;
      retryable?: boolean;
      retryAfterSeconds?: number;
      provider?: string;
      cause?: unknown;
    } = {},
  ) {
    super(options.message ?? AI_ERROR_MESSAGES[code], { cause: options.cause });
    this.name = "AIProviderError";
    this.code = code;
    this.retryable =
      options.retryable ??
      (code === "unavailable" || code === "timeout" || code === "rate_limited");
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.provider = options.provider;
  }
}

export class AIManagerError extends Error {
  readonly code: AIErrorCode;
  readonly attempts: AIAttemptSummary[];

  constructor(code: AIErrorCode, attempts: AIAttemptSummary[] = [], message?: string) {
    super(message ?? AI_ERROR_MESSAGES[code]);
    this.name = "AIManagerError";
    this.code = code;
    this.attempts = attempts;
  }
}

/** Central allowlist of safe, client-facing error messages by internal code. */
export function toSafeAIErrorMessage(code: AIErrorCode): string {
  return AI_ERROR_MESSAGES[code] ?? AI_ERROR_MESSAGES.unavailable;
}
