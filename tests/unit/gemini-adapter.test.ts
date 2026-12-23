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
  IntakeSchemaError,
  IntakeServiceError,
  callGeminiModel,
  extractWorkloadFromDescription,
  extractWorkloadWithFallback,
} from "@/server/ai/intake";
import { testConfig } from "./test-config";

function validOutput() {
  return {
    lines: [
      {
        segment: "Support RAG assistant",
        providerId: "google",
        modelId: "google:gemini-helium",
        requestsPerMonth: 100_000,
        inputTokensPerRequest: 1_200,
        outputTokensPerRequest: 250,
        taskType: "rag_qa",
        qualityRequirement: "good_enough",
        repeatedPrefixShare: 0.4,
        batchEligibleShare: 0.2,
        inferredFields: ["requestsPerMonth", "inputTokensPerRequest"],
        notes: "Volume and token counts assumed from the description.",
      },
    ],
    warnings: ["Request volume was estimated; confirm it against billing."],
  };
}

function geminiResponse(overrides: Record<string, unknown> = {}) {
  return {
    text: JSON.stringify(validOutput()),
    candidates: [{ finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 420, candidatesTokenCount: 300, thoughtsTokenCount: 10 },
    ...overrides,
  };
}

const fixedId = () => "line-gemini-1";

describe("Google Gemini adapter (@google/genai)", () => {
  beforeEach(() => {
    mocks.generateContent.mockReset();
    mocks.generateContentStream.mockReset();
    mocks.ctor.mockReset();
  });

  it("fails closed with ai_not_configured when GEMINI_API_KEY is absent", async () => {
    await expect(
      extractWorkloadFromDescription("A valid description of a workload that is long enough.", {
        config: testConfig({ GEMINI_API_KEY: undefined, LLM_REQUEST_TIMEOUT_MS: 1_000 }),
      }),
    ).rejects.toMatchObject({ code: "ai_not_configured" });
    expect(mocks.generateContent).not.toHaveBeenCalled();
  });

  it("calls Gemini server-side with structured JSON, bounded tokens, minimal thinking, and safe options", async () => {
    mocks.generateContent.mockResolvedValue(geminiResponse());
    const config = testConfig({
      GEMINI_API_KEY: "test-gemini-key",
      GEMINI_MODEL: "gemini-helium",
      LLM_MAX_OUTPUT_TOKENS: 1_100,
      LLM_REQUEST_TIMEOUT_MS: 1_000,
    });
    const controller = new AbortController();
    const output = await callGeminiModel(
      {
        systemPrompt: "SYSTEM_PROMPT",
        userPrompt: "USER_PROMPT",
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["lines", "warnings"],
          properties: {},
        } as never,
        model: "gemini-helium",
        maxOutputTokens: 1_100,
        signal: controller.signal,
      },
      config,
    );

    expect(mocks.ctor).toHaveBeenCalledWith({ apiKey: "test-gemini-key" });
    expect(mocks.generateContent).toHaveBeenCalledTimes(1);
    const request = mocks.generateContent.mock.calls[0]?.[0] as {
      model: string;
      contents: string;
      config: Record<string, unknown>;
    };
    expect(request.model).toBe("gemini-helium");
    expect(request.contents).toBe("USER_PROMPT");
    expect(request.config).toMatchObject({
      systemInstruction: "SYSTEM_PROMPT",
      maxOutputTokens: 1_100,
      temperature: 0,
      responseMimeType: "application/json",
      thinkingConfig: { thinkingLevel: "MINIMAL", includeThoughts: false },
      httpOptions: { timeout: 1_000, retryOptions: { attempts: 1 } },
      abortSignal: controller.signal,
    });
    expect(request.config.responseJsonSchema).toEqual({
      type: "object",
      additionalProperties: false,
      required: ["lines", "warnings"],
      properties: {},
    });
    // Thinking tokens are counted as output tokens because output pricing includes them.
    expect(output).toEqual({
      text: JSON.stringify(validOutput()),
      inputTokens: 420,
      outputTokens: 310,
    });
  });

  it("extracts and normalizes a valid Gemini structured response with default model", async () => {
    mocks.generateContent.mockResolvedValue(geminiResponse());
    const config = testConfig({
      GEMINI_API_KEY: "test-gemini-key",
      GEMINI_MODEL: undefined,
      LLM_REQUEST_TIMEOUT_MS: 1_000,
    });
    const { result, usage } = await extractWorkloadFromDescription(
      "Support RAG on Gemini 3.5 Flash-Lite, 100k requests a month, 1200 input and 250 output tokens.",
      { config, idFactory: fixedId },
    );

    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-3.5-flash-lite");
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]?.line.id).toBe("line-gemini-1");
    expect(result.lines[0]?.line.modelId).toBe("google:gemini-helium");
    expect(result.lines[0]?.line.providerId).toBe("google");
    expect(usage).toEqual({ inputTokens: 420, outputTokens: 310, model: "gemini-3.5-flash-lite" });
    const request = mocks.generateContent.mock.calls[0]?.[0] as { model: string };
    expect(request.model).toBe("gemini-3.5-flash-lite");
  });

  it("maps truncated or empty Gemini responses to a safe ai_invalid_output error", async () => {
    const config = testConfig({ GEMINI_API_KEY: "test-gemini-key", LLM_REQUEST_TIMEOUT_MS: 1_000 });

    mocks.generateContent.mockResolvedValueOnce(
      geminiResponse({ candidates: [{ finishReason: "MAX_TOKENS" }], text: '{"lines":[' }),
    );
    await expect(
      extractWorkloadFromDescription("A valid description of a workload that is long enough.", {
        config,
        callModel: undefined,
      }),
    ).rejects.toMatchObject({ code: "ai_invalid_output" });

    mocks.generateContent.mockResolvedValueOnce(
      geminiResponse({
        text: "",
        usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 0 },
      }),
    );
    await expect(
      extractWorkloadFromDescription("A valid description of a workload that is long enough.", {
        config,
        callModel: undefined,
      }),
    ).rejects.toBeInstanceOf(IntakeSchemaError);
  });

  it("preserves allowlisted rate-limit retry timing when structured Gemini fails and falls back", async () => {
    mocks.generateContent.mockRejectedValue(
      Object.assign(new Error("429 quota with secret upstream detail"), {
        status: 429,
        retryAfterSeconds: 2,
      }),
    );
    const sleeps: number[] = [];
    const config = testConfig({
      GEMINI_API_KEY: "test-gemini-key",
      AI_PRIMARY_PROVIDER: "gemini",
      AI_SECONDARY_PROVIDER: "gemini",
      AI_FALLBACK_PROVIDER: "extractive",
      AI_ENABLE_AUTO_FALLBACK: "true",
      AI_MAX_RETRIES: 1,
      AI_RETRY_BASE_DELAY_MS: 50,
      LLM_REQUEST_TIMEOUT_MS: 2_000,
    });
    const outcome = await extractWorkloadWithFallback(
      "Support RAG on GPT-6.3 Astra with 300k requests per month, 1800 input and 450 output tokens each.",
      {
        config,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
        idFactory: fixedId,
      },
    );

    expect(mocks.generateContent).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([2_000]);
    expect(outcome.provider).toBe("extractive");
    expect(outcome.fallbackUsed).toBe(true);
    expect(outcome.attempts.map((attempt) => [attempt.provider, attempt.code])).toEqual([
      ["gemini", "rate_limited"],
      ["gemini", "rate_limited"],
      ["extractive", undefined],
    ]);
  });

  it("maps Gemini API failures to a safe ai_unavailable error without leaking details", async () => {
    mocks.generateContent.mockRejectedValue(new Error("upstream 503 with secret details"));
    await expect(
      extractWorkloadFromDescription("A valid description of a workload that is long enough.", {
        config: testConfig({ GEMINI_API_KEY: "test-gemini-key", LLM_REQUEST_TIMEOUT_MS: 1_000 }),
      }),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof IntakeServiceError &&
        error.code === "ai_unavailable" &&
        !error.message.includes("secret details"),
    );
  });
});
