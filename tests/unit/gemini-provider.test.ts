import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  generateContent: vi.fn(),
  generateContentStream: vi.fn(),
  ctor: vi.fn(),
}));

vi.mock("@google/genai", () => {
  class GoogleGenAI {
    models = {
      generateContent: mocks.generateContent,
      generateContentStream: mocks.generateContentStream,
    };
    constructor(options: unknown) {
      mocks.ctor(options);
    }
  }
  return { GoogleGenAI, ThinkingLevel: { MINIMAL: "MINIMAL" } };
});

import {
  DEFAULT_GEMINI_MODEL,
  GeminiProvider,
  classifyGeminiError,
} from "@/server/ai/gemini-provider";
import { AIProviderError } from "@/server/ai/types";
import { testConfig } from "./test-config";

describe("GeminiProvider", () => {
  beforeEach(() => {
    mocks.generateContent.mockReset();
    mocks.generateContentStream.mockReset();
    mocks.ctor.mockReset();
  });

  it("reports availability from server-side config and fails closed without a key", async () => {
    const missing = new GeminiProvider(
      testConfig({ GEMINI_API_KEY: undefined, LLM_REQUEST_TIMEOUT_MS: 1_000 }),
    );
    expect(await missing.isAvailable()).toBe(false);
    await expect(missing.generateResponse({ message: "Hello" })).rejects.toMatchObject({
      name: "AIProviderError",
      code: "not_configured",
    });
    expect(mocks.ctor).not.toHaveBeenCalled();
    expect(mocks.generateContent).not.toHaveBeenCalled();

    const configured = new GeminiProvider(
      testConfig({ GEMINI_API_KEY: "test-gemini-key", LLM_REQUEST_TIMEOUT_MS: 1_000 }),
    );
    expect(await configured.isAvailable()).toBe(true);
  });

  it("sends configurable model, system instructions, conversation history, and bounded options", async () => {
    mocks.generateContent.mockResolvedValue({
      text: " Model answer ",
      candidates: [{ finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 45, thoughtsTokenCount: 5 },
    });
    const config = testConfig({
      GEMINI_API_KEY: "test-gemini-key",
      GEMINI_MODEL: "gemini-custom-model",
      LLM_MAX_OUTPUT_TOKENS: 700,
      LLM_REQUEST_TIMEOUT_MS: 5_000,
    });
    const provider = new GeminiProvider(config);

    const response = await provider.generateResponse({
      message: "Current question?",
      systemInstruction: "System rules",
      conversationHistory: [
        { role: "user", content: "Earlier user" },
        { role: "assistant", content: "Earlier answer" },
        { role: "system", content: "Extra system" },
      ],
      maxOutputTokens: 5_000,
      temperature: 0.4,
    });

    expect(mocks.ctor).toHaveBeenCalledWith({ apiKey: "test-gemini-key" });
    const request = mocks.generateContent.mock.calls[0]?.[0] as {
      model: string;
      contents: unknown;
      config: Record<string, unknown>;
    };
    expect(request.model).toBe("gemini-custom-model");
    expect(request.contents).toEqual([
      { role: "user", parts: [{ text: "Earlier user" }] },
      { role: "model", parts: [{ text: "Earlier answer" }] },
      { role: "user", parts: [{ text: "Current question?" }] },
    ]);
    expect(request.config).toMatchObject({
      systemInstruction: "System rules\n\nExtra system",
      maxOutputTokens: 700,
      temperature: 0.4,
      thinkingConfig: { thinkingLevel: "MINIMAL", includeThoughts: false },
      httpOptions: { timeout: 5_000, retryOptions: { attempts: 1 } },
    });
    expect(request.config.abortSignal).toBeInstanceOf(AbortSignal);
    expect(response).toEqual({
      content: "Model answer",
      provider: "gemini",
      providerLabel: "Gemini AI",
      model: "gemini-custom-model",
      usage: { inputTokens: 120, outputTokens: 50 },
    });
  });

  it("uses the default configured model when GEMINI_MODEL is omitted", async () => {
    mocks.generateContent.mockResolvedValue({
      text: "ok",
      candidates: [{ finishReason: "STOP" }],
    });
    const provider = new GeminiProvider(
      testConfig({
        GEMINI_API_KEY: "test-gemini-key",
        GEMINI_MODEL: undefined,
        LLM_REQUEST_TIMEOUT_MS: 1_000,
      }),
    );
    const response = await provider.generateResponse({ message: "Hi" });
    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-3.5-flash-lite");
    expect(response.model).toBe("gemini-3.5-flash-lite");
    expect(mocks.generateContent.mock.calls[0]?.[0]).toMatchObject({
      model: "gemini-3.5-flash-lite",
    });
  });

  it("streams deltas, validates completion, and returns usage metadata", async () => {
    mocks.generateContentStream.mockResolvedValue(
      (async function* () {
        yield { text: "Hel" };
        yield {
          text: "lo",
          candidates: [{ finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 3, thoughtsTokenCount: 2 },
        };
      })(),
    );
    const provider = new GeminiProvider(
      testConfig({
        GEMINI_API_KEY: "test-gemini-key",
        GEMINI_MODEL: "gemini-stream-model",
        LLM_REQUEST_TIMEOUT_MS: 1_000,
      }),
    );

    const chunks = [];
    for await (const chunk of provider.streamResponse({ message: "Hi" })) chunks.push(chunk);

    expect(chunks).toEqual([
      { type: "delta", content: "Hel" },
      { type: "delta", content: "lo" },
      {
        type: "done",
        response: {
          content: "Hello",
          provider: "gemini",
          providerLabel: "Gemini AI",
          model: "gemini-stream-model",
          usage: { inputTokens: 10, outputTokens: 5 },
        },
      },
    ]);
    expect(mocks.generateContentStream.mock.calls[0]?.[0]).toMatchObject({
      model: "gemini-stream-model",
      contents: "Hi",
    });
  });

  it("maps rate-limit responses to a safe retryable error without leaking details", async () => {
    const error = Object.assign(new Error("429 quota exceeded with secret detail"), {
      status: 429,
      retryAfterSeconds: 2,
    });
    mocks.generateContent.mockRejectedValue(error);
    const provider = new GeminiProvider(
      testConfig({ GEMINI_API_KEY: "test-gemini-key", LLM_REQUEST_TIMEOUT_MS: 1_000 }),
    );

    let caught: unknown;
    try {
      await provider.generateResponse({ message: "Hi" });
    } catch (errorCaught) {
      caught = errorCaught;
    }
    expect(caught).toBeInstanceOf(AIProviderError);
    expect(caught).toMatchObject({
      name: "AIProviderError",
      code: "rate_limited",
      retryable: true,
      retryAfterSeconds: 2,
      message: "Gemini rate limit reached.",
    });
    expect((caught as Error).message).not.toContain("secret detail");
    expect(mocks.generateContent).toHaveBeenCalledTimes(1);

    const headerError = {
      statusCode: 429,
      response: {
        headers: {
          get: (name: string) => (name === "retry-after" ? "3" : null),
        },
      },
    };
    expect(classifyGeminiError(headerError)).toMatchObject({
      code: "rate_limited",
      retryAfterSeconds: 3,
    });
  });

  it("times out a hanging generation request and aborts its signal", async () => {
    let capturedSignal: AbortSignal | undefined;
    mocks.generateContent.mockImplementation(
      (request: { config?: { abortSignal?: AbortSignal } }) => {
        capturedSignal = request.config?.abortSignal;
        return new Promise(() => undefined);
      },
    );
    const provider = new GeminiProvider(
      testConfig({
        GEMINI_API_KEY: "test-gemini-key",
        LLM_REQUEST_TIMEOUT_MS: 25,
      }),
    );

    const started = Date.now();
    await expect(provider.generateResponse({ message: "Hi" })).rejects.toMatchObject({
      name: "AIProviderError",
      code: "timeout",
      message: "Gemini request timed out.",
    });
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(capturedSignal?.aborted).toBe(true);
  });

  it("reports a safe stream interruption when Gemini fails after emitting text", async () => {
    mocks.generateContentStream.mockResolvedValue(
      (async function* () {
        yield { text: "partial" };
        throw new Error("stream failed with unexpected detail");
      })(),
    );
    const provider = new GeminiProvider(
      testConfig({ GEMINI_API_KEY: "test-gemini-key", LLM_REQUEST_TIMEOUT_MS: 1_000 }),
    );

    const chunks = [];
    let caught: unknown;
    try {
      for await (const chunk of provider.streamResponse({ message: "Hi" })) chunks.push(chunk);
    } catch (error) {
      caught = error;
    }
    expect(chunks).toEqual([{ type: "delta", content: "partial" }]);
    expect(caught).toMatchObject({
      name: "AIProviderError",
      code: "stream_interrupted",
      message: "Gemini streaming was interrupted before completion.",
    });
    expect((caught as Error).message).not.toContain("unexpected detail");
  });

  it("times out a hanging stream without waiting forever", async () => {
    mocks.generateContentStream.mockReturnValue(new Promise(() => undefined));
    const provider = new GeminiProvider(
      testConfig({ GEMINI_API_KEY: "test-gemini-key", LLM_REQUEST_TIMEOUT_MS: 25 }),
    );

    const started = Date.now();
    const consume = async () => {
      for await (const chunk of provider.streamResponse({ message: "Hi" })) void chunk;
    };
    await expect(consume()).rejects.toMatchObject({
      name: "AIProviderError",
      code: "timeout",
    });
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
