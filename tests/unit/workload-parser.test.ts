import { describe, expect, it } from "vitest";
import {
  extractWorkloadIntelligence,
  parseScaledNumber,
  parseWorkloadDescription,
} from "@/server/ai/workload-parser";
import { extractLocalIntakeDraft } from "@/server/ai/extractive-provider";

describe("deterministic local workload intelligence parser", () => {
  it("1. parses a complete natural description from the supported formats", () => {
    const { draft, result } = extractWorkloadIntelligence(
      "We run a support RAG assistant on OpenAI GPT-6.3 Astra: about 300k requests a month, 1,800 input tokens and 450 output tokens per request. Roughly 45% of input is a repeated system prompt and knowledge-base prefix, and about a quarter of requests could wait for batch processing. Quality needs to be good enough, not frontier.",
    );
    expect(draft.provider).toMatchObject({ value: "openai", status: "explicit" });
    expect(draft.modelId).toMatchObject({ value: "openai:gpt-6.3-astra", status: "explicit" });
    expect(draft.monthlyRequests).toMatchObject({ value: 300_000, status: "explicit" });
    expect(draft.inputTokensPerRequest).toMatchObject({ value: 1_800, status: "explicit" });
    expect(draft.outputTokensPerRequest).toMatchObject({ value: 450, status: "explicit" });
    expect(draft.repeatedPrefixShare).toMatchObject({ value: 0.45, status: "explicit" });
    expect(draft.batchShare).toMatchObject({ value: 0.25, status: "explicit" });
    expect(draft.quality).toMatchObject({ value: "good_enough", status: "explicit" });
    expect(draft.taskType).toMatchObject({ value: "rag_qa", status: "explicit" });

    const entry = result.lines[0]!;
    expect(entry.line).toMatchObject({
      providerId: "openai",
      modelId: "openai:gpt-6.3-astra",
      requestsPerMonth: 300_000,
      inputTokensPerRequest: 1_800,
      outputTokensPerRequest: 450,
      repeatedPrefixShare: 0.45,
      batchEligibleShare: 0.25,
    });
    // Directly stated facts are explicit and must not be badged as AI-estimated.
    for (const field of [
      "providerId",
      "modelId",
      "requestsPerMonth",
      "inputTokensPerRequest",
      "outputTokensPerRequest",
      "repeatedPrefixShare",
      "batchEligibleShare",
    ] as const) {
      expect(entry.fieldStatuses?.[field]).toBe("explicit");
      expect(entry.fieldMeta?.[field]?.status).toBe("explicit");
      expect(entry.inferredFields).not.toContain(field);
    }
  });

  it("2. scales k / million / M suffixes", () => {
    expect(parseScaledNumber("300k")).toBe(300_000);
    expect(parseScaledNumber("2.5 million")).toBe(2_500_000);
    expect(parseScaledNumber("10M")).toBe(10_000_000);
    expect(
      parseWorkloadDescription("2.5 million API calls per month").monthlyRequests,
    ).toMatchObject({
      value: 2_500_000,
      status: "explicit",
    });
    expect(
      parseWorkloadDescription("We send about 10M monthly requests to GPT-6.2 Sol.")
        .monthlyRequests,
    ).toMatchObject({ value: 10_000_000, status: "explicit" });
  });

  it("3. parses prompt and completion token labels without swapping them", () => {
    const draft = parseWorkloadDescription(
      "We summarise support tickets with Gemini 4 Carbon. 120k requests per month; prompt tokens are 1,500 and completion tokens are 350 each.",
    );
    expect(draft.inputTokensPerRequest).toMatchObject({ value: 1_500, status: "explicit" });
    expect(draft.outputTokensPerRequest).toMatchObject({ value: 350, status: "explicit" });
    expect(draft.taskType.value).toBe("summarisation");
  });

  it("4. parses input and output token labels without swapping them", () => {
    const draft = parseWorkloadDescription(
      "We run a classification pipeline on Claude Sonnet 5.6 with 80k requests per month, 1,200 input tokens and 300 output tokens per request.",
    );
    expect(draft.inputTokensPerRequest).toMatchObject({ value: 1_200, status: "explicit" });
    expect(draft.outputTokensPerRequest).toMatchObject({ value: 300, status: "explicit" });
    expect(draft.provider.value).toBe("anthropic");
    expect(draft.taskType.value).toBe("classification_extraction");
  });

  it("5. extracts percentage shares with contextual clauses", () => {
    const draft = parseWorkloadDescription(
      "45% of input is a repeated system prompt and knowledge-base prefix, and 25% of requests are batch-eligible.",
    );
    expect(draft.repeatedPrefixShare).toMatchObject({ value: 0.45, status: "explicit" });
    expect(draft.batchShare).toMatchObject({ value: 0.25, status: "explicit" });
  });

  it("6. extracts fraction shares including a quarter of requests for batch", () => {
    const batch = parseWorkloadDescription(
      "About a quarter of requests could wait for batch processing.",
    );
    expect(batch.batchShare).toMatchObject({ value: 0.25, status: "explicit" });

    const repeated = parseWorkloadDescription(
      "A quarter of input is a repeated system prompt prefix.",
    );
    expect(repeated.repeatedPrefixShare).toMatchObject({ value: 0.25, status: "explicit" });
  });

  it("7. recognises quality requirement phrases and negations", () => {
    expect(parseWorkloadDescription("Quality must stay frontier.").quality).toMatchObject({
      value: "must_stay_frontier",
      status: "explicit",
    });
    expect(
      parseWorkloadDescription("Quality needs to be good enough, not frontier.").quality,
    ).toMatchObject({ value: "good_enough", status: "explicit" });
    expect(
      parseWorkloadDescription("Use the cheapest that works for this task.").quality,
    ).toMatchObject({ value: "cheapest_that_works", status: "explicit" });
    expect(parseWorkloadDescription("No need for frontier quality.").quality).toMatchObject({
      value: null,
      status: "unknown",
    });
  });

  it("8. flags inferred quality but leaves directly stated fields explicit", () => {
    const draft = parseWorkloadDescription("We need high quality output for support summaries.");
    expect(draft.quality).toMatchObject({ value: "must_stay_frontier", status: "inferred" });
    expect(draft.provider.status).toBe("unknown");
    expect(draft.monthlyRequests.status).toBe("unknown");
  });

  it("9. keeps unknown and non-catalogue model names reviewable instead of rejecting the draft", () => {
    const draft = parseWorkloadDescription(
      "We run an internal assistant on my-model-v2 with 100k requests per month, 900 input tokens and 200 output tokens per request, cheapest that works.",
    );
    expect(draft.model).toMatchObject({ value: "my-model-v2", status: "explicit" });
    expect(draft.modelId).toMatchObject({ value: "my-model-v2", status: "needs_review" });
    expect(draft.monthlyRequests.value).toBe(100_000);
    expect(draft.quality.value).toBe("cheapest_that_works");
  });

  it("10. leaves unsupported or ambiguous values empty for review", () => {
    const conflicting = parseWorkloadDescription(
      "30% repeated prefix and 60% repeated prefix for this workload.",
    );
    expect(conflicting.repeatedPrefixShare).toMatchObject({
      value: null,
      status: "needs_review",
    });

    const tooLarge = parseWorkloadDescription(
      "We use GPT-6.3 Astra for support RAG with 500 million requests a month, 1200 input tokens and 250 output tokens.",
    );
    expect(tooLarge.monthlyRequests).toMatchObject({ value: null, status: "needs_review" });
    expect(tooLarge.inputTokensPerRequest.value).toBe(1_200);
    expect(tooLarge.outputTokensPerRequest.value).toBe(250);
  });

  it("11. never invents missing fields on a vague description", () => {
    const draft = parseWorkloadDescription("We run a support assistant for our customers.");
    expect(draft.provider.value).toBeNull();
    expect(draft.model.value).toBeNull();
    expect(draft.modelId.value).toBeNull();
    expect(draft.monthlyRequests.value).toBeNull();
    expect(draft.inputTokensPerRequest.value).toBeNull();
    expect(draft.outputTokensPerRequest.value).toBeNull();
    expect(draft.repeatedPrefixShare.value).toBeNull();
    expect(draft.batchShare.value).toBeNull();
    expect(draft.quality.value).toBeNull();
    expect(draft.monthlyRequests.status).toBe("unknown");
    expect(draft.repeatedPrefixShare.status).toBe("unknown");
    expect(draft.batchShare.status).toBe("unknown");
  });

  it("12. returns an editable partial draft for empty and malformed descriptions", () => {
    const empty = parseWorkloadDescription("   ");
    expect(empty.provider.status).toBe("unknown");
    expect(empty.monthlyRequests.value).toBeNull();
    expect(empty.warnings.join(" ")).toMatch(/empty/i);

    const garbage = parseWorkloadDescription("asdf qwer ??? 123");
    expect(garbage.provider.status).toBe("unknown");
    expect(garbage.monthlyRequests.value).toBeNull();
    expect(garbage.inputTokensPerRequest.value).toBeNull();
    expect(garbage.outputTokensPerRequest.value).toBeNull();

    const result = extractLocalIntakeDraft("We use an assistant.", () => "line-partial-1");
    expect(result.lines[0]?.line.id).toBe("line-partial-1");
    expect(result.lines[0]?.line.requestsPerMonth).toBeNull();
    expect(result.lines[0]?.fieldMeta?.requestsPerMonth?.status).toBe("unknown");
  });

  it("13. handles task keywords across supported task types", () => {
    expect(
      parseWorkloadDescription("We run a RAG question answering service.").taskType.value,
    ).toBe("rag_qa");
    expect(
      parseWorkloadDescription("We use document classification and extraction.").taskType.value,
    ).toBe("classification_extraction");
    expect(parseWorkloadDescription("We generate summaries of tickets.").taskType.value).toBe(
      "summarisation",
    );
    expect(
      parseWorkloadDescription("We generate TypeScript code for developers.").taskType.value,
    ).toBe("code_generation");
    expect(parseWorkloadDescription("We run an agentic multi-step workflow.").taskType.value).toBe(
      "agentic_multistep",
    );
    expect(parseWorkloadDescription("We run a customer chat assistant.").taskType.value).toBe(
      "chat",
    );
  });

  it("14. avoids misclassifying unrelated percentages as workload shares", () => {
    const draft = parseWorkloadDescription(
      "We run a support assistant on GPT-6.3 Astra with 120k requests per month, 900 input tokens and 250 output tokens. About 15% of customers are on the enterprise plan.",
    );
    expect(draft.repeatedPrefixShare).toMatchObject({ value: null, status: "unknown" });
    expect(draft.batchShare).toMatchObject({ value: null, status: "unknown" });
  });

  it("15. parses provider/model aliases and keeps inferred provider flagged for review", () => {
    const fromModelOnly = parseWorkloadDescription(
      "Support RAG on Claude Sonnet 5.6 with 300k requests a month, 1800 input tokens and 450 output tokens.",
    );
    expect(fromModelOnly.modelId).toMatchObject({
      value: "anthropic:claude-sonnet-5.6",
      status: "explicit",
    });
    expect(fromModelOnly.provider).toMatchObject({ value: "anthropic", status: "inferred" });

    const explicitProvider = parseWorkloadDescription(
      "We run a chat assistant on Together AI with 10M monthly requests, 1000 prompt tokens and 300 completion tokens.",
    );
    expect(explicitProvider.provider).toMatchObject({ value: "together", status: "explicit" });
  });

  it("marks editing metadata shape consistently across all intake fields", () => {
    const { result } = extractWorkloadIntelligence(
      "Support RAG on GPT-6.3 Astra with 300k requests per month, 1800 input tokens and 450 output tokens per request.",
    );
    const entry = result.lines[0]!;
    expect(Object.keys(entry.fieldStatuses ?? {})).toHaveLength(9);
    expect(Object.keys(entry.fieldMeta ?? {})).toHaveLength(9);
    expect(entry.fieldStatuses?.repeatedPrefixShare).toBe("unknown");
    expect(entry.fieldMeta?.taskType?.status).toBe("explicit");
  });
});
