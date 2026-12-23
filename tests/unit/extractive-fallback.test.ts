import { describe, expect, it } from "vitest";
import { extractWorkloadWithFallback } from "@/server/ai/intake";
import { AIProviderError } from "@/server/ai/types";
import {
  buildExtractiveResponse,
  extractEntities,
  rankPassagesForRequest,
  splitSentences,
  tokenize,
} from "@/server/ai/extractive-provider";
import { testConfig } from "./test-config";

describe("deterministic extractive response", () => {
  it("tokenizes words without stopwords and splits sentences", () => {
    expect(tokenize("What is the refund window for Project Atlas?")).toEqual([
      "refund",
      "window",
      "project",
      "atlas",
    ]);
    expect(splitSentences("First claim. Second claim!\nThird line?")).toEqual([
      "First claim.",
      "Second claim!",
      "Third line?",
    ]);
  });

  it("extracts entities such as names, numbers, quoted terms, and identifiers", () => {
    const entities = extractEntities(
      'Project Atlas handles 300k requests in "Tier One" using eu-west-1.',
    );
    expect(entities).toEqual(
      expect.arrayContaining(["Project Atlas", "300k", "Tier One", "eu-west-1"]),
    );
  });

  it("ranks relevant passages with BM25-style term weighting and entity boosts", () => {
    const request = {
      message: "Where does Project Atlas run?",
      conversationHistory: [
        {
          role: "assistant" as const,
          content: "Generic notes mention several regions without naming the deployment.",
        },
        {
          role: "assistant" as const,
          content: "Project Atlas runs in eu-west-1 for production traffic.",
        },
      ],
    };
    const ranked = rankPassagesForRequest(request);
    expect(ranked.insufficient).toBe(false);
    expect(ranked.passages[0]?.text).toContain("Project Atlas runs in eu-west-1");
    expect(ranked.passages[0]?.score).toBeGreaterThan(0);
    expect(ranked.passages[0]?.citation.label).toContain("conversation history");
  });

  it("returns grounded quotes with source references and marks them as extracted, not generated", () => {
    const response = buildExtractiveResponse({
      message: "What is the refund window?",
      conversationHistory: [
        {
          role: "assistant",
          content: "Our refund window is 30 days from purchase. Support replies within one day.",
        },
      ],
    });

    expect(response.provider).toBe("extractive");
    expect(response.extractionOnly).toBe(true);
    expect(response.insufficientContext).toBe(false);
    expect(response.content).toContain("Extracted information");
    expect(response.content).toContain("quoted from supplied context; no generated conclusions");
    expect(response.content).toContain("Our refund window is 30 days from purchase.");
    expect(response.content).toContain("source: conversation history #1 (assistant)");
    expect(response.citations).toHaveLength(1);
    expect(response.citations?.[0]).toMatchObject({
      role: "assistant",
      label: "conversation history #1 (assistant)",
      excerpt: "Our refund window is 30 days from purchase.",
    });
    expect(response.citations?.[0]?.score).toBeGreaterThan(0);
  });

  it("explicitly admits insufficient information when no relevant passage exists", () => {
    const response = buildExtractiveResponse({
      message: "What is the capital of Mars?",
      conversationHistory: [{ role: "assistant", content: "Our support hours are 9 to 5." }],
    });

    expect(response.insufficientContext).toBe(true);
    expect(response.extractionOnly).toBe(true);
    expect(response.citations).toEqual([]);
    expect(response.content).toMatch(/can't confidently answer/i);
    expect(response.content).toMatch(/No conclusion has been generated/i);
  });

  it("handles an empty message without inventing content", () => {
    const response = buildExtractiveResponse({ message: "   " });
    expect(response.insufficientContext).toBe(true);
    expect(response.citations).toEqual([]);
    expect(response.content).toMatch(/can't confidently answer/i);
  });
});

describe("deterministic local intake routing", () => {
  const explicitDescription =
    "Support RAG on GPT-6.3 Astra with 300k requests a month, 1800 input tokens and 450 output tokens per request. 45% repeated prefix and 25% batch eligible. Must stay frontier.";

  it("parses explicit facts as explicit field statuses and flags derived fields for review", async () => {
    const outcome = await extractWorkloadWithFallback(explicitDescription, {
      config: testConfig({
        GEMINI_API_KEY: undefined,
        AI_PRIMARY_PROVIDER: "gemini",
        AI_ENABLE_AUTO_FALLBACK: "false",
        AI_MAX_RETRIES: 0,
      }),
      idFactory: () => "line-local-1",
      sleep: async () => undefined,
    });

    expect(outcome.provider).toBe("extractive");
    expect(outcome.fallbackUsed).toBe(true);
    const line = outcome.result.lines[0]!;
    expect(line.line).toMatchObject({
      id: "line-local-1",
      providerId: "openai",
      modelId: "openai:gpt-6.3-astra",
      requestsPerMonth: 300_000,
      inputTokensPerRequest: 1_800,
      outputTokensPerRequest: 450,
      taskType: "rag_qa",
      qualityRequirement: "must_stay_frontier",
      repeatedPrefixShare: 0.45,
      batchEligibleShare: 0.25,
    });
    // Explicit values are not badged as AI-estimated; inferred ones are.
    expect(line.fieldStatuses?.requestsPerMonth).toBe("explicit");
    expect(line.fieldStatuses?.repeatedPrefixShare).toBe("explicit");
    expect(line.fieldStatuses?.providerId).toBe("inferred");
    expect(line.fieldStatuses?.taskType).toBe("explicit");
    expect(line.inferredFields).toContain("providerId");
    expect(line.inferredFields).not.toContain("requestsPerMonth");
    expect(line.inferredFields).not.toContain("repeatedPrefixShare");
    expect(line.notes).toMatch(/Deterministic local extraction/i);
    expect(line.notes).toMatch(/Nothing was calculated/i);
    expect(outcome.result.warnings.join(" ")).toMatch(/no pricing/i);
  });

  it("returns an editable partial draft instead of guessing missing numbers or models", async () => {
    const outcome = await extractWorkloadWithFallback(
      "We run a support assistant for our customers.",
      {
        config: testConfig({
          GEMINI_API_KEY: "test-key-not-real",
          AI_PRIMARY_PROVIDER: "gemini",
          AI_SECONDARY_PROVIDER: "extractive",
          AI_FALLBACK_PROVIDER: "extractive",
          AI_ENABLE_AUTO_FALLBACK: "true",
          AI_MAX_RETRIES: 0,
        }),
        idFactory: () => "line-partial-1",
        sleep: async () => undefined,
        callModel: async () => {
          throw new Error("secret upstream details");
        },
      },
    );

    expect(outcome.provider).toBe("extractive");
    const line = outcome.result.lines[0]!;
    expect(line.line.providerId).toBeNull();
    expect(line.line.modelId).toBeNull();
    expect(line.line.requestsPerMonth).toBeNull();
    expect(line.line.inputTokensPerRequest).toBeNull();
    expect(line.line.outputTokensPerRequest).toBeNull();
    expect(line.line.repeatedPrefixShare).toBeNull();
    expect(line.line.batchEligibleShare).toBeNull();
    expect(line.fieldStatuses?.requestsPerMonth).toBe("unknown");
    expect(outcome.result.warnings.join(" ")).toMatch(/No values were invented/i);
    expect(outcome.result.warnings.join(" ")).not.toContain("secret");
  });

  it("returns a partial draft with a warning for an empty description", async () => {
    const outcome = await extractWorkloadWithFallback("   ", {
      config: testConfig({
        GEMINI_API_KEY: undefined,
        AI_PRIMARY_PROVIDER: "gemini",
        AI_ENABLE_AUTO_FALLBACK: "true",
        AI_MAX_RETRIES: 0,
      }),
      idFactory: () => "line-empty-1",
      sleep: async () => undefined,
    });
    expect(outcome.provider).toBe("extractive");
    expect(outcome.result.lines[0]?.line.requestsPerMonth).toBeNull();
    expect(outcome.result.warnings.join(" ")).toMatch(/empty/i);
  });

  it("routes intake to the local engine when Gemini has no key", async () => {
    const outcome = await extractWorkloadWithFallback(explicitDescription, {
      config: testConfig({
        GEMINI_API_KEY: undefined,
        AI_PRIMARY_PROVIDER: "gemini",
        AI_SECONDARY_PROVIDER: "gemini",
        AI_FALLBACK_PROVIDER: "extractive",
        AI_ENABLE_AUTO_FALLBACK: "true",
        AI_MAX_RETRIES: 0,
      }),
      idFactory: () => "line-fallback-1",
      sleep: async () => undefined,
    });

    expect(outcome.provider).toBe("extractive");
    expect(outcome.providerLabel).toBe("Extractive fallback");
    expect(outcome.fallbackUsed).toBe(true);
    expect(outcome.usage).toEqual({ inputTokens: 0, outputTokens: 0, model: "extractive" });
    expect(outcome.result.lines[0]?.line.id).toBe("line-fallback-1");
    expect(outcome.attempts[0]).toMatchObject({
      provider: "gemini",
      status: "skipped",
      code: "not_configured",
    });
  });

  it("routes intake to local extraction after Gemini retries fail and never leaks raw errors", async () => {
    let calls = 0;
    const sleeps: number[] = [];
    const outcome = await extractWorkloadWithFallback(explicitDescription, {
      config: testConfig({
        GEMINI_API_KEY: "test-key-not-real",
        AI_PRIMARY_PROVIDER: "gemini",
        AI_SECONDARY_PROVIDER: "extractive",
        AI_FALLBACK_PROVIDER: "extractive",
        AI_ENABLE_AUTO_FALLBACK: "true",
        AI_MAX_RETRIES: 1,
        AI_RETRY_BASE_DELAY_MS: 10,
        LLM_REQUEST_TIMEOUT_MS: 1_000,
      }),
      idFactory: () => "line-fallback-2",
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      callModel: async () => {
        calls += 1;
        throw new Error("upstream failure with secret token");
      },
    });

    expect(calls).toBe(2);
    expect(sleeps).toEqual([10]);
    expect(outcome.provider).toBe("extractive");
    expect(outcome.fallbackUsed).toBe(true);
    expect(outcome.attempts).toHaveLength(3);
    expect(outcome.attempts[0]).toMatchObject({ provider: "gemini", status: "failed" });
    expect(outcome.attempts[1]).toMatchObject({ provider: "gemini", status: "failed" });
    expect(outcome.attempts[2]).toMatchObject({ provider: "extractive", status: "success" });
  });

  it("falls back to local extraction when Gemini is rate-limited", async () => {
    const outcome = await extractWorkloadWithFallback(explicitDescription, {
      config: testConfig({
        GEMINI_API_KEY: "test-key-not-real",
        AI_PRIMARY_PROVIDER: "gemini",
        AI_SECONDARY_PROVIDER: "extractive",
        AI_FALLBACK_PROVIDER: "extractive",
        AI_ENABLE_AUTO_FALLBACK: "true",
        AI_MAX_RETRIES: 0,
      }),
      idFactory: () => "line-ratelimited-1",
      sleep: async () => undefined,
      callModel: async () => {
        throw new AIProviderError("rate_limited", {
          provider: "gemini",
          retryAfterSeconds: 2,
        });
      },
    });
    expect(outcome.provider).toBe("extractive");
    expect(outcome.attempts[0]).toMatchObject({
      provider: "gemini",
      status: "failed",
      code: "rate_limited",
    });
    expect(outcome.result.lines[0]?.line.requestsPerMonth).toBe(300_000);
  });

  it("times out Gemini and falls back to local extraction", async () => {
    const outcome = await extractWorkloadWithFallback(explicitDescription, {
      config: testConfig({
        GEMINI_API_KEY: "test-key-not-real",
        AI_PRIMARY_PROVIDER: "gemini",
        AI_SECONDARY_PROVIDER: "extractive",
        AI_FALLBACK_PROVIDER: "extractive",
        AI_ENABLE_AUTO_FALLBACK: "true",
        AI_MAX_RETRIES: 1,
        LLM_REQUEST_TIMEOUT_MS: 30,
      }),
      idFactory: () => "line-timeout-1",
      sleep: async () => undefined,
      callModel: (input) =>
        new Promise((_, reject) => {
          input.signal.addEventListener("abort", () => reject(new Error("aborted by timeout")));
        }),
    });
    expect(outcome.provider).toBe("extractive");
    expect(outcome.attempts[0]).toMatchObject({ provider: "gemini", status: "timeout" });
    expect(outcome.result.lines[0]?.line.requestsPerMonth).toBe(300_000);
  });

  it("still uses local extraction when auto fallback is disabled and Gemini is missing", async () => {
    const outcome = await extractWorkloadWithFallback(explicitDescription, {
      config: testConfig({
        GEMINI_API_KEY: undefined,
        AI_PRIMARY_PROVIDER: "gemini",
        AI_ENABLE_AUTO_FALLBACK: "false",
        AI_MAX_RETRIES: 0,
      }),
      sleep: async () => undefined,
    });
    expect(outcome.provider).toBe("extractive");
    expect(outcome.fallbackUsed).toBe(true);
    expect(outcome.result.lines[0]?.line.requestsPerMonth).toBe(300_000);
  });

  it("skips Gemini when geminiAllowed is false and returns a local draft", async () => {
    let called = false;
    const outcome = await extractWorkloadWithFallback(explicitDescription, {
      config: testConfig({
        GEMINI_API_KEY: "test-key-not-real",
        AI_PRIMARY_PROVIDER: "gemini",
        AI_SECONDARY_PROVIDER: "extractive",
        AI_FALLBACK_PROVIDER: "extractive",
        AI_ENABLE_AUTO_FALLBACK: "true",
        AI_MAX_RETRIES: 0,
      }),
      geminiAllowed: false,
      sleep: async () => undefined,
      callModel: async () => {
        called = true;
        throw new Error("should not be called");
      },
    });
    expect(called).toBe(false);
    expect(outcome.provider).toBe("extractive");
    expect(outcome.attempts[0]).toMatchObject({ provider: "gemini", status: "skipped" });
  });

  it("supports extractive as the configured primary provider without marking it as fallback", async () => {
    const outcome = await extractWorkloadWithFallback(explicitDescription, {
      config: testConfig({
        AI_PRIMARY_PROVIDER: "extractive",
        AI_SECONDARY_PROVIDER: "gemini",
        AI_FALLBACK_PROVIDER: "extractive",
        AI_ENABLE_AUTO_FALLBACK: "true",
        GEMINI_API_KEY: undefined,
        AI_MAX_RETRIES: 0,
      }),
      idFactory: () => "line-primary-extractive",
      sleep: async () => undefined,
    });
    expect(outcome.provider).toBe("extractive");
    expect(outcome.fallbackUsed).toBe(false);
    expect(outcome.attempts).toHaveLength(1);
  });
});
