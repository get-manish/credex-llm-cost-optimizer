import { describe, expect, it } from "vitest";
import { llmIntakeOutputSchema } from "@/domain/intake/schema";
import {
  IntakeSchemaError,
  IntakeServiceError,
  extractWorkloadFromDescription,
  normalizeIntakeOutput,
} from "@/server/ai/intake";
import { testConfig } from "./test-config";

function validLine(overrides: Record<string, unknown> = {}) {
  return {
    segment: "Support RAG assistant",
    providerId: "openai",
    modelId: "gpt-6.2-sol",
    requestsPerMonth: 100_000,
    inputTokensPerRequest: 1_200,
    outputTokensPerRequest: 250,
    taskType: "rag_qa",
    qualityRequirement: "good_enough",
    repeatedPrefixShare: 0.4,
    batchEligibleShare: 0.2,
    inferredFields: ["requestsPerMonth", "inputTokensPerRequest"],
    notes: "Volume and token counts assumed from the description.",
    ...overrides,
  };
}

function validOutput(overrides: Record<string, unknown> = {}) {
  return {
    lines: [validLine()],
    warnings: ["Request volume was estimated; confirm it against billing."],
    ...overrides,
  };
}

const fixedId = () => "line-test-1";

describe("LLM intake output validation with Zod", () => {
  it("accepts a valid strict output object", () => {
    const parsed = llmIntakeOutputSchema.safeParse(validOutput());
    expect(parsed.success).toBe(true);
  });

  it("normalizes a model alias to the catalogue id and flags it as inferred", () => {
    const result = normalizeIntakeOutput(validOutput(), fixedId);
    expect(result.lines).toHaveLength(1);
    const entry = result.lines[0]!;
    expect(entry.line.id).toBe("line-test-1");
    expect(entry.line.modelId).toBe("openai:gpt-6.2-sol");
    expect(entry.line.providerId).toBe("openai");
    expect(entry.inferredFields).toEqual(
      expect.arrayContaining(["requestsPerMonth", "inputTokensPerRequest", "modelId"]),
    );
    expect(entry.notes).toContain("assumed");
    expect(result.warnings).toHaveLength(1);
  });

  it("corrects a mismatched provider from the canonical model and flags providerId", () => {
    const result = normalizeIntakeOutput(
      validOutput({
        lines: [validLine({ providerId: "anthropic", modelId: "gpt-6-luna" })],
      }),
      fixedId,
    );
    const entry = result.lines[0]!;
    expect(entry.line.providerId).toBe("openai");
    expect(entry.line.modelId).toBe("openai:gpt-6-luna");
    expect(entry.inferredFields).toContain("providerId");
    expect(entry.inferredFields).toContain("modelId");
  });

  it("rejects unexpected extra keys (strict schema)", () => {
    const raw = validOutput({
      lines: [validLine({ secretExtraField: "should not pass" })],
    });
    expect(() => normalizeIntakeOutput(raw, fixedId)).toThrow(IntakeSchemaError);
    expect(() => llmIntakeOutputSchema.parse(raw)).toThrow();
  });

  it("rejects an unsupported or hallucinated model id", () => {
    const raw = validOutput({
      lines: [validLine({ modelId: "openai:gpt-999-ultra" })],
    });
    let caught: unknown;
    try {
      normalizeIntakeOutput(raw, fixedId);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(IntakeSchemaError);
    expect((caught as IntakeSchemaError).code).toBe("ai_invalid_output");
    expect((caught as IntakeSchemaError).issues[0]).toContain("modelId");
  });

  it("rejects out-of-range numbers, missing fields, and malformed shares", () => {
    expect(() =>
      normalizeIntakeOutput(validOutput({ lines: [validLine({ requestsPerMonth: 0 })] }), fixedId),
    ).toThrow(IntakeSchemaError);

    expect(() =>
      normalizeIntakeOutput(
        validOutput({ lines: [validLine({ requestsPerMonth: 100_000_001 })] }),
        fixedId,
      ),
    ).toThrow(IntakeSchemaError);

    expect(() =>
      normalizeIntakeOutput(
        validOutput({ lines: [validLine({ batchEligibleShare: 1.4 })] }),
        fixedId,
      ),
    ).toThrow(IntakeSchemaError);

    expect(() =>
      normalizeIntakeOutput(
        validOutput({ lines: [validLine({ inputTokensPerRequest: 0 })] }),
        fixedId,
      ),
    ).toThrow(IntakeSchemaError);

    expect(() =>
      normalizeIntakeOutput(
        validOutput({ lines: [validLine({ repeatedPrefixShare: -0.2 })] }),
        fixedId,
      ),
    ).toThrow(IntakeSchemaError);

    const missingField = validLine();
    delete (missingField as Record<string, unknown>).taskType;
    expect(() => normalizeIntakeOutput(validOutput({ lines: [missingField] }), fixedId)).toThrow(
      IntakeSchemaError,
    );
  });

  it("rejects a line whose input + output tokens exceed the model context limit", () => {
    const raw = validOutput({
      lines: [
        validLine({
          modelId: "gpt-6-luna",
          inputTokensPerRequest: 250_000,
          outputTokensPerRequest: 30_000,
        }),
      ],
    });
    expect(() => normalizeIntakeOutput(raw, fixedId)).toThrow(/context limit/i);
  });

  it("rejects more than eight lines", () => {
    const raw = validOutput({ lines: Array.from({ length: 9 }, () => validLine()) });
    expect(() => normalizeIntakeOutput(raw, fixedId)).toThrow(IntakeSchemaError);
  });

  it("regenerates duplicate line ids so aggregation stays unique", () => {
    const ids = ["line-a", "line-a", "line-b"];
    let i = 0;
    const result = normalizeIntakeOutput(
      validOutput({ lines: [validLine(), validLine()] }),
      () => ids[i++] ?? `line-extra-${i}`,
    );
    expect(new Set(result.lines.map((line) => line.line.id)).size).toBe(2);
  });
});

describe("intake model-call handling", () => {
  it("parses JSON output from an injected model caller and reports usage", async () => {
    const config = testConfig({ GEMINI_MODEL: "gemini-helium", LLM_REQUEST_TIMEOUT_MS: 1_000 });
    const calls: Array<{ maxOutputTokens: number; model: string; signal: AbortSignal }> = [];
    const { result, usage } = await extractWorkloadFromDescription(
      "Support RAG on GPT-6.2 Sol, 100k requests a month, 1200 input and 250 output tokens.",
      {
        config,
        idFactory: fixedId,
        callModel: async (input) => {
          calls.push({
            maxOutputTokens: input.maxOutputTokens,
            model: input.model,
            signal: input.signal,
          });
          expect(input.signal.aborted).toBe(false);
          return { text: JSON.stringify(validOutput()), inputTokens: 420, outputTokens: 310 };
        },
      },
    );
    expect(result.lines[0]?.line.id).toBe("line-test-1");
    expect(usage).toEqual({ inputTokens: 420, outputTokens: 310, model: "gemini-helium" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.maxOutputTokens).toBe(config.LLM_MAX_OUTPUT_TOKENS);
  });

  it("rejects non-JSON model output with a safe schema error", async () => {
    await expect(
      extractWorkloadFromDescription("A valid description of a workload that is long enough.", {
        config: testConfig({ LLM_REQUEST_TIMEOUT_MS: 1_000 }),
        idFactory: fixedId,
        callModel: async () => ({ text: "not json at all", inputTokens: 10, outputTokens: 2 }),
      }),
    ).rejects.toMatchObject({ name: "IntakeSchemaError", code: "ai_invalid_output" });
  });

  it("rejects JSON that violates the strict schema (wrong enum / invented model)", async () => {
    const bad = validOutput({
      lines: [validLine({ taskType: "do_my_taxes", modelId: "unknown:model" })],
    });
    await expect(
      extractWorkloadFromDescription("A valid description of a workload that is long enough.", {
        config: testConfig({ LLM_REQUEST_TIMEOUT_MS: 1_000 }),
        idFactory: fixedId,
        callModel: async () => ({ text: JSON.stringify(bad), inputTokens: 10, outputTokens: 2 }),
      }),
    ).rejects.toMatchObject({ code: "ai_invalid_output" });
  });

  it("times out a hanging model call and aborts its signal", async () => {
    let aborted = false;
    const started = Date.now();
    await expect(
      extractWorkloadFromDescription("A valid description of a workload that is long enough.", {
        config: testConfig({ LLM_REQUEST_TIMEOUT_MS: 40 }),
        idFactory: fixedId,
        callModel: (input) =>
          new Promise((_, reject) => {
            input.signal.addEventListener("abort", () => {
              aborted = true;
              reject(new Error("aborted by timeout"));
            });
          }),
      }),
    ).rejects.toMatchObject({ code: "ai_timeout" });
    expect(aborted).toBe(true);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("maps unexpected provider failures to a safe ai_unavailable error", async () => {
    await expect(
      extractWorkloadFromDescription("A valid description of a workload that is long enough.", {
        config: testConfig({ LLM_REQUEST_TIMEOUT_MS: 1_000 }),
        idFactory: fixedId,
        callModel: async () => {
          throw new Error("upstream 500 with secret details");
        },
      }),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof IntakeServiceError &&
        error.code === "ai_unavailable" &&
        !error.message.includes("secret details"),
    );
  });
});
