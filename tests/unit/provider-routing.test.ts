import { describe, expect, it, vi } from "vitest";
import { ExtractiveProvider } from "@/server/ai/extractive-provider";
import {
  ProviderManager,
  computeRetryDelayMs,
  resolveProviderChain,
} from "@/server/ai/provider-manager";
import {
  AIManagerError,
  AIProviderError,
  type AIProvider,
  type AIProviderId,
  type AIProviderResponse,
  type AIRequest,
  type AIResponse,
  type AIStreamChunk,
} from "@/server/ai/types";
import { testConfig } from "./test-config";

function routedConfig(
  overrides: Partial<ReturnType<typeof testConfig>> = {},
): ReturnType<typeof testConfig> {
  return testConfig({
    AI_PRIMARY_PROVIDER: "gemini",
    AI_SECONDARY_PROVIDER: "extractive",
    AI_FALLBACK_PROVIDER: "extractive",
    AI_ENABLE_AUTO_FALLBACK: "true",
    AI_MAX_RETRIES: 1,
    AI_RETRY_BASE_DELAY_MS: 10,
    LLM_REQUEST_TIMEOUT_MS: 1_000,
    ...overrides,
  });
}

type FakeProvider = AIProvider & {
  generateResponse: ReturnType<typeof vi.fn>;
  streamResponse: ReturnType<typeof vi.fn>;
  isAvailable: ReturnType<typeof vi.fn>;
};

function fakeProvider(
  id: AIProviderId,
  options: {
    label?: string;
    available?: boolean | (() => boolean | Promise<boolean>);
    generate?: (input: AIRequest) => Promise<AIProviderResponse>;
    stream?: (input: AIRequest) => AsyncGenerator<AIStreamChunk, void, unknown>;
  } = {},
): FakeProvider {
  const label = options.label ?? `${id} fake`;
  const generateResponse = vi.fn(async (input: AIRequest): Promise<AIProviderResponse> => {
    if (options.generate) return options.generate(input);
    return { content: `${id} response`, provider: id, providerLabel: label };
  });
  const streamResponse = vi.fn((input: AIRequest): AsyncGenerator<AIStreamChunk, void, unknown> => {
    if (options.stream) return options.stream(input);
    return (async function* () {
      yield { type: "delta", content: `${id} response` };
      yield {
        type: "done",
        response: { content: `${id} response`, provider: id, providerLabel: label },
      };
    })();
  });
  const isAvailable = vi.fn(async () =>
    typeof options.available === "function" ? options.available() : (options.available ?? true),
  );
  return { id, label, generateResponse, streamResponse, isAvailable };
}

function collectStream(manager: ProviderManager, input: AIRequest) {
  return (async () => {
    const chunks: AIStreamChunk<AIResponse>[] = [];
    for await (const chunk of manager.streamResponse(input)) chunks.push(chunk);
    return chunks;
  })();
}

describe("provider routing configuration", () => {
  it("resolves a de-duplicated chain from priority env vars and supports disabling fallback", () => {
    expect(resolveProviderChain(routedConfig())).toEqual(["gemini", "extractive"]);
    expect(
      resolveProviderChain(
        routedConfig({
          AI_PRIMARY_PROVIDER: "existing",
          AI_SECONDARY_PROVIDER: "gemini",
          AI_FALLBACK_PROVIDER: "extractive",
        }),
      ),
    ).toEqual(["gemini", "extractive"]);
    expect(
      resolveProviderChain(
        routedConfig({
          AI_PRIMARY_PROVIDER: "extractive",
          AI_SECONDARY_PROVIDER: "gemini",
          AI_FALLBACK_PROVIDER: "extractive",
        }),
      ),
    ).toEqual(["extractive", "gemini"]);
    expect(resolveProviderChain(routedConfig({ AI_ENABLE_AUTO_FALLBACK: "false" }))).toEqual([
      "gemini",
    ]);
    expect(
      resolveProviderChain(
        routedConfig({
          AI_PRIMARY_PROVIDER: "none",
          AI_ENABLE_AUTO_FALLBACK: "false",
        }),
      ),
    ).toEqual([]);
  });

  it("bounds retry backoff and Retry-After delays", () => {
    const error = new AIProviderError("rate_limited", { retryAfterSeconds: 1 });
    expect(computeRetryDelayMs(error, 1, 250)).toBe(1_000);
    expect(computeRetryDelayMs(error, 3, 750)).toBe(3_000);
    expect(
      computeRetryDelayMs(new AIProviderError("rate_limited", { retryAfterSeconds: 60 }), 1, 250),
    ).toBe(3_000);
    expect(computeRetryDelayMs(new AIProviderError("unavailable"), 10, 5_000)).toBe(5_000);
  });
});

describe("ProviderManager fallback, validation, retries, and streaming", () => {
  it("uses the primary provider when it works", async () => {
    const gemini = fakeProvider("gemini", { label: "Gemini AI" });
    const extractive = fakeProvider("extractive");
    const manager = new ProviderManager({
      config: routedConfig(),
      providers: { gemini, extractive },
      sleep: vi.fn(async () => undefined),
    });

    const response = await manager.generateResponse({ message: "Explain the pricing delta." });

    expect(response).toMatchObject({
      content: "gemini response",
      provider: "gemini",
      providerLabel: "Gemini AI",
      fallbackUsed: false,
    });
    expect(response.attempts).toHaveLength(1);
    expect(response.attempts[0]).toMatchObject({
      provider: "gemini",
      attempt: 1,
      status: "success",
    });
    expect(gemini.generateResponse).toHaveBeenCalledTimes(1);
    expect(extractive.generateResponse).not.toHaveBeenCalled();
  });

  it("falls back when the primary provider is unavailable", async () => {
    const gemini = fakeProvider("gemini", { available: false });
    const extractive = fakeProvider("extractive", { label: "Extractive fallback" });
    const manager = new ProviderManager({
      config: routedConfig(),
      providers: { gemini, extractive },
      sleep: vi.fn(async () => undefined),
    });

    const response = await manager.generateResponse({ message: "Hello there." });

    expect(response).toMatchObject({
      provider: "extractive",
      providerLabel: "Extractive fallback",
      content: "extractive response",
      fallbackUsed: true,
    });
    expect(response.attempts).toEqual([
      {
        provider: "gemini",
        attempt: 1,
        status: "skipped",
        code: "not_configured",
        durationMs: 0,
      },
      expect.objectContaining({
        provider: "extractive",
        attempt: 1,
        status: "success",
      }),
    ]);
    expect(gemini.generateResponse).not.toHaveBeenCalled();
    expect(extractive.generateResponse).toHaveBeenCalledTimes(1);
  });

  it("uses Gemini when Gemini is configured as the secondary/fallback provider", async () => {
    const extractive = fakeProvider("extractive", { available: false });
    const gemini = fakeProvider("gemini", { label: "Gemini AI" });
    const manager = new ProviderManager({
      config: routedConfig({
        AI_PRIMARY_PROVIDER: "extractive",
        AI_SECONDARY_PROVIDER: "gemini",
        AI_FALLBACK_PROVIDER: "extractive",
      }),
      providers: { gemini, extractive },
      sleep: vi.fn(async () => undefined),
    });

    const response = await manager.generateResponse({ message: "Hello there." });

    expect(response).toMatchObject({
      provider: "gemini",
      providerLabel: "Gemini AI",
      content: "gemini response",
      fallbackUsed: true,
    });
    expect(response.attempts.map((attempt) => [attempt.provider, attempt.status])).toEqual([
      ["extractive", "skipped"],
      ["gemini", "success"],
    ]);
  });

  it("uses the deterministic extractive provider successfully when Gemini is unavailable", async () => {
    const manager = new ProviderManager({
      config: routedConfig({ AI_MAX_RETRIES: 0 }),
      providers: {
        gemini: fakeProvider("gemini", { available: false }),
        extractive: new ExtractiveProvider(),
      },
      sleep: vi.fn(async () => undefined),
    });

    const response = await manager.generateResponse({
      message: "What is the refund window?",
      conversationHistory: [
        { role: "assistant", content: "Our refund window is 30 days from purchase." },
      ],
    });

    expect(response).toMatchObject({
      provider: "extractive",
      providerLabel: "Extractive fallback",
      fallbackUsed: true,
      extractionOnly: true,
      insufficientContext: false,
    });
    expect(response.content).toContain("refund window is 30 days from purchase");
    expect(response.content).toMatch(/quoted from supplied context/i);
    expect(response.content).toMatch(/no generated conclusions/i);
    expect(response.citations?.[0]).toMatchObject({
      role: "assistant",
      excerpt: "Our refund window is 30 days from purchase.",
    });
    expect(response.attempts[0]).toMatchObject({ provider: "gemini", status: "skipped" });
  });

  it("explicitly reports insufficient context instead of inventing an answer", async () => {
    const manager = new ProviderManager({
      config: routedConfig({ AI_MAX_RETRIES: 0 }),
      providers: {
        gemini: fakeProvider("gemini", { available: false }),
        extractive: new ExtractiveProvider(),
      },
      sleep: vi.fn(async () => undefined),
    });

    const response = await manager.generateResponse({ message: "What is the capital of Mars?" });

    expect(response).toMatchObject({
      provider: "extractive",
      fallbackUsed: true,
      extractionOnly: true,
      insufficientContext: true,
      citations: [],
    });
    expect(response.content).toMatch(/can't confidently answer/i);
    expect(response.content).toMatch(/No conclusion has been generated/i);
  });

  it("rejects an empty message before calling any provider", async () => {
    const gemini = fakeProvider("gemini");
    const extractive = fakeProvider("extractive");
    const manager = new ProviderManager({
      config: routedConfig(),
      providers: { gemini, extractive },
      sleep: vi.fn(async () => undefined),
    });

    await expect(manager.generateResponse({ message: "   " })).rejects.toMatchObject({
      name: "AIManagerError",
      code: "invalid_request",
    });
    expect(gemini.isAvailable).not.toHaveBeenCalled();
    expect(gemini.generateResponse).not.toHaveBeenCalled();
    expect(extractive.generateResponse).not.toHaveBeenCalled();
  });

  it("truncates large conversation history to configured caps without mutating input", async () => {
    const gemini = fakeProvider("gemini");
    const manager = new ProviderManager({
      config: routedConfig({
        AI_MAX_HISTORY_MESSAGES: 3,
        AI_MAX_HISTORY_CHARS: 60,
      }),
      providers: { gemini, extractive: fakeProvider("extractive") },
      sleep: vi.fn(async () => undefined),
    });
    const history = Array.from({ length: 10 }, (_, index) => ({
      role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `history-${index}-${"x".repeat(18)}`,
    }));
    const original = JSON.stringify(history);

    await manager.generateResponse({
      message: "Summarise the latest notes.",
      conversationHistory: history,
    });

    expect(JSON.stringify(history)).toBe(original);
    const forwarded = gemini.generateResponse.mock.calls[0]?.[0] as AIRequest;
    expect(forwarded.conversationHistory?.length).toBeLessThanOrEqual(3);
    const totalChars =
      forwarded.conversationHistory?.reduce((sum, entry) => sum + entry.content.length, 0) ?? 0;
    expect(totalChars).toBeLessThanOrEqual(60);
    expect(forwarded.conversationHistory?.at(-1)?.content).toBe(history.at(-1)?.content);
    expect(
      forwarded.conversationHistory?.some((entry) => entry.content.includes("history-0-")),
    ).toBe(false);
  });

  it("retries rate-limited responses with bounded backoff and then falls back", async () => {
    const gemini = fakeProvider("gemini", {
      generate: async () => {
        throw new AIProviderError("rate_limited", {
          retryAfterSeconds: 1,
          message: "internal quota details should stay private",
        });
      },
    });
    const extractive = fakeProvider("extractive");
    const sleep = vi.fn(async () => undefined);
    const manager = new ProviderManager({
      config: routedConfig({ AI_MAX_RETRIES: 2, AI_RETRY_BASE_DELAY_MS: 100 }),
      providers: { gemini, extractive },
      sleep,
    });

    const response = await manager.generateResponse({ message: "Hello there." });

    expect(response.provider).toBe("extractive");
    expect(response.fallbackUsed).toBe(true);
    expect(gemini.generateResponse).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenNthCalledWith(1, 1_000);
    expect(sleep).toHaveBeenNthCalledWith(2, 1_000);
    expect(response.attempts.map((attempt) => [attempt.provider, attempt.code])).toEqual([
      ["gemini", "rate_limited"],
      ["gemini", "rate_limited"],
      ["gemini", "rate_limited"],
      ["extractive", undefined],
    ]);
    expect(response.attempts.at(-1)?.status).toBe("success");
  });

  it("times out a hanging provider, aborts its signal, and falls back", async () => {
    let capturedSignal: AbortSignal | undefined;
    const gemini = fakeProvider("gemini", {
      generate: (input) => {
        capturedSignal = input.signal;
        return new Promise<AIProviderResponse>(() => undefined);
      },
    });
    const extractive = fakeProvider("extractive");
    const manager = new ProviderManager({
      config: routedConfig({ AI_MAX_RETRIES: 0 }),
      providers: { gemini, extractive },
      sleep: vi.fn(async () => undefined),
      timeoutMs: 30,
    });

    const started = Date.now();
    const response = await manager.generateResponse({ message: "Hello there." });

    expect(response.provider).toBe("extractive");
    expect(response.fallbackUsed).toBe(true);
    expect(response.attempts[0]).toMatchObject({
      provider: "gemini",
      status: "timeout",
      code: "timeout",
    });
    expect(response.attempts[1]).toMatchObject({ provider: "extractive", status: "success" });
    expect(capturedSignal?.aborted).toBe(true);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("fails with a safe error when every provider is unavailable or failing", async () => {
    const gemini = fakeProvider("gemini", {
      generate: async () => {
        throw new AIProviderError("unavailable", { message: "secret upstream details" });
      },
    });
    const extractive = fakeProvider("extractive", {
      available: false,
    });
    const manager = new ProviderManager({
      config: routedConfig({ AI_MAX_RETRIES: 0 }),
      providers: { gemini, extractive },
      sleep: vi.fn(async () => undefined),
    });

    await expect(manager.generateResponse({ message: "Hello there." })).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AIManagerError &&
        error.code === "not_configured" &&
        !error.message.includes("secret upstream"),
    );
  });

  it("reports unavailable when all configured providers fail after retries", async () => {
    const gemini = fakeProvider("gemini", {
      generate: async () => {
        throw new AIProviderError("unavailable", { message: "secret upstream details" });
      },
    });
    const extractive = fakeProvider("extractive", {
      generate: async () => {
        throw new AIProviderError("unavailable", { message: "another secret detail" });
      },
    });
    const manager = new ProviderManager({
      config: routedConfig({ AI_MAX_RETRIES: 1, AI_RETRY_BASE_DELAY_MS: 0 }),
      providers: { gemini, extractive },
      sleep: vi.fn(async () => undefined),
    });

    await expect(manager.generateResponse({ message: "Hello there." })).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AIManagerError &&
        error.code === "unavailable" &&
        !error.message.includes("secret") &&
        error.attempts.length === 4,
    );
  });

  it("streams primary responses with provider metadata", async () => {
    const gemini = fakeProvider("gemini", { label: "Gemini AI" });
    const manager = new ProviderManager({
      config: routedConfig(),
      providers: { gemini, extractive: fakeProvider("extractive") },
      sleep: vi.fn(async () => undefined),
    });

    const chunks = await collectStream(manager, { message: "Hello there." });

    expect(chunks.filter((chunk) => chunk.type === "delta")).toEqual([
      { type: "delta", content: "gemini response" },
    ]);
    const done = chunks.find((chunk) => chunk.type === "done");
    expect(done).toMatchObject({
      type: "done",
      response: {
        provider: "gemini",
        providerLabel: "Gemini AI",
        fallbackUsed: false,
        content: "gemini response",
      },
    });
    if (done?.type === "done") {
      expect(done.response.attempts).toEqual([
        expect.objectContaining({ provider: "gemini", status: "success" }),
      ]);
    }
  });

  it("surfaces a safe streaming interruption instead of splicing a fallback mid-stream", async () => {
    const gemini = fakeProvider("gemini", {
      stream: () =>
        (async function* () {
          yield { type: "delta", content: "partial answer" };
          throw new AIProviderError("stream_interrupted", {
            message: "raw upstream stream error with secret token",
          });
        })(),
    });
    const extractive = fakeProvider("extractive");
    const manager = new ProviderManager({
      config: routedConfig({ AI_MAX_RETRIES: 0 }),
      providers: { gemini, extractive },
      sleep: vi.fn(async () => undefined),
    });

    const chunks = await collectStream(manager, { message: "Hello there." });

    expect(chunks[0]).toEqual({ type: "delta", content: "partial answer" });
    expect(chunks[1]).toEqual({
      type: "error",
      error: {
        code: "stream_interrupted",
        message: "The streaming response was interrupted before completion.",
      },
    });
    expect(JSON.stringify(chunks)).not.toContain("secret token");
    expect(extractive.streamResponse).not.toHaveBeenCalled();
  });

  it("falls back when a stream fails before emitting any content", async () => {
    const gemini = fakeProvider("gemini", {
      stream: () =>
        (async function* () {
          throw new AIProviderError("unavailable", { message: "secret stream setup failure" });
        })(),
    });
    const extractive = fakeProvider("extractive", { label: "Extractive fallback" });
    const manager = new ProviderManager({
      config: routedConfig({ AI_MAX_RETRIES: 0 }),
      providers: { gemini, extractive },
      sleep: vi.fn(async () => undefined),
    });

    const chunks = await collectStream(manager, { message: "Hello there." });

    expect(chunks.filter((chunk) => chunk.type === "delta")).toEqual([
      { type: "delta", content: "extractive response" },
    ]);
    const done = chunks.find((chunk) => chunk.type === "done");
    expect(done).toMatchObject({
      type: "done",
      response: {
        provider: "extractive",
        fallbackUsed: true,
      },
    });
    if (done?.type === "done") {
      expect(done.response.attempts.map((attempt) => attempt.provider)).toEqual([
        "gemini",
        "extractive",
      ]);
    }
  });
});
