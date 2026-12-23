import { getModel, PRICING_CATALOGUE } from "@/domain/pricing/catalogue";
import type { ProviderId, QualityRequirement, TaskType } from "@/domain/pricing/types";
import {
  INTAKE_FIELDS,
  type FieldStatus,
  type IntakeDraftLine,
  type IntakeField,
  type IntakeFieldMeta,
  type IntakeResult,
} from "@/domain/intake/schema";
import { WORKLOAD_LIMITS } from "@/domain/workload/schema";
import { findModelMentions } from "@/server/ai/model-aliases";

/**
 * Deterministic, local workload intelligence engine.
 *
 * It reads a plain-English workload description and extracts only facts that
 * can be supported by the text. No external model, network request, abuse
 * service, or pricing calculation is involved. Every field carries:
 *   - explicit: stated directly by the user
 *   - inferred: derived from context / a known mapping
 *   - unknown: not stated (value stays null)
 *   - needs_review: ambiguous, conflicting, or outside supported limits
 */

export type ExtractedField<T> = {
  value: T | null;
  status: FieldStatus;
  confidence: number;
  evidence?: string;
};

export type ParsedWorkloadDraft = {
  provider: ExtractedField<ProviderId>;
  model: ExtractedField<string>;
  modelId: ExtractedField<string>;
  task: ExtractedField<string>;
  taskType: ExtractedField<TaskType>;
  monthlyRequests: ExtractedField<number>;
  inputTokensPerRequest: ExtractedField<number>;
  outputTokensPerRequest: ExtractedField<number>;
  repeatedPrefixShare: ExtractedField<number>;
  batchShare: ExtractedField<number>;
  quality: ExtractedField<QualityRequirement>;
  warnings: string[];
};

export type ParsedDraftWithMeta = {
  draft: ParsedWorkloadDraft;
};

const EXPECTED_REFUSAL = /^(?:ignore|disregard|forget)\b/i;

function unknownField<T>(): ExtractedField<T> {
  return { value: null, status: "unknown", confidence: 0 };
}

function extractedField<T>(
  value: T,
  status: FieldStatus,
  confidence: number,
  evidence?: string,
): ExtractedField<T> {
  return {
    value,
    status,
    confidence: Math.max(0, Math.min(1, confidence)),
    ...(evidence ? { evidence: evidence.slice(0, 180) } : {}),
  };
}

function normalizeText(input: string): string {
  return input
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\u00A0/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

const MULTIPLIERS: Record<string, number> = {
  k: 1_000,
  thousand: 1_000,
  m: 1_000_000,
  million: 1_000_000,
  b: 1_000_000_000,
  billion: 1_000_000_000,
};

/** Parse a number with optional magnitude suffix (e.g. "2.5 million", "300k"). */
export function parseScaledNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, "");
  const match = cleaned.match(/^(\d+(?:\.\d+)?)\s*(k|m|b|thousand|million|billion)?$/i);
  if (!match) return null;
  const base = Number(match[1]);
  if (!Number.isFinite(base) || base < 0) return null;
  const multiplier = MULTIPLIERS[(match[2] ?? "").toLowerCase()] ?? 1;
  const value = base * multiplier;
  if (!Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) return null;
  return Math.round(value);
}

const NUMBER_WITH_UNIT = String.raw`\d[\d,]*(?:\.\d+)?(?:\s*(?:k|m|b|thousand|million|billion))?`;

function toWhole(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.round(value);
}

type NumericMatch = {
  value: number;
  raw: string;
};

function firstNumericPattern(
  text: string,
  patterns: RegExp[],
  parse: (raw: string) => number | null = parseScaledNumber,
): NumericMatch | null {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const raw = match[1] ?? "";
    const parsed = parse(raw);
    const value = toWhole(parsed);
    if (value !== null) return { value, raw: match[0] };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Monthly request volume
// ---------------------------------------------------------------------------

function extractMonthlyRequests(text: string): ExtractedField<number> {
  const patterns = [
    // 300k requests a month / 2.5 million API calls every month / 10M calls/mo
    new RegExp(
      String.raw`(\d[\d,]*(?:\.\d+)?(?:\s*(?:k|m|b|thousand|million|billion))?)\s*(?:monthly\s+)?(?:api\s+)?(?:requests?|reqs?|calls?|queries|invocations?)\s*(?:per|a|each|every|\/)\s*(?:month|mo)\b`,
      "i",
    ),
    // 300k monthly requests / 300k monthly API calls
    new RegExp(
      String.raw`(\d[\d,]*(?:\.\d+)?(?:\s*(?:k|m|b|thousand|million|billion))?)\s+monthly\s+(?:api\s+)?(?:requests?|reqs?|calls?|queries|invocations?)\b`,
      "i",
    ),
    // 300k requests monthly
    new RegExp(
      String.raw`(\d[\d,]*(?:\.\d+)?(?:\s*(?:k|m|b|thousand|million|billion))?)\s+(?:api\s+)?(?:requests?|reqs?|calls?|queries|invocations?)\s+(?:monthly|a month|per month|each month|every month)\b`,
      "i",
    ),
    // monthly requests: 300k / monthly request volume of 300k / requests per month = 300k
    new RegExp(
      String.raw`(?:monthly|per[- ]month)\s+(?:api\s+)?(?:requests?|reqs?|calls?|queries)(?:\s+(?:volume|count|total|traffic))?\s*(?:is|are|of|:|=|about|around|roughly|approx\.?|~)?\s*(${NUMBER_WITH_UNIT})`,
      "i",
    ),
    new RegExp(
      String.raw`(?:requests?|reqs?|calls?|queries)\s*(?:per month|a month|monthly|every month)\s*(?:is|are|of|:|=|about|around|roughly|approx\.?|~)?\s*(${NUMBER_WITH_UNIT})`,
      "i",
    ),
    new RegExp(
      String.raw`(?:request volume|monthly volume|request count)\s*(?:is|are|of|:|=|about|around|roughly|approx\.?|~)?\s*(${NUMBER_WITH_UNIT})(?:\s*(?:requests?|calls?|queries))?(?:\s*(?:per|\/|a|each|every)\s*(?:month|mo))?`,
      "i",
    ),
  ];
  const found = firstNumericPattern(text, patterns);
  if (!found) {
    if (
      /\b(?:requests?|calls?|queries)\b/i.test(text) &&
      /\b(?:monthly|per month|a month)\b/i.test(text)
    ) {
      return {
        value: null,
        status: "needs_review",
        confidence: 0.3,
        evidence: "Monthly request volume wording found without a parseable number.",
      };
    }
    return unknownField<number>();
  }
  if (found.value < 1 || found.value > WORKLOAD_LIMITS.maxRequestsPerMonth) {
    return {
      value: null,
      status: "needs_review",
      confidence: 0.4,
      evidence: `Stated monthly volume (${found.raw.trim()}) is outside the supported range.`,
    };
  }
  return extractedField(found.value, "explicit", 1, found.raw.trim());
}

// ---------------------------------------------------------------------------
// Input and output tokens per request
// ---------------------------------------------------------------------------

function tokenField(text: string, kind: "input" | "output", max: number): ExtractedField<number> {
  const words =
    kind === "input"
      ? String.raw`(?:input|prompt|context)`
      : String.raw`(?:output|completion|generated|response)`;
  const patterns = [
    // "1800 input tokens", "2k prompt tokens", "450 output tokens"
    new RegExp(
      String.raw`(\d[\d,]*(?:\.\d+)?(?:\s*(?:k|m|b|thousand|million|billion))?)\s*${words}(?:[\s-]*(?:tokens?))?\b`,
      "i",
    ),
    // "input tokens are 1800", "prompt tokens: around 2k"
    new RegExp(
      String.raw`${words}[\s-]*(?:tokens?)?\s*(?:per request|per call|each)?\s*(?:are|is|was|of|:|=|about|around|roughly|approximately|approx\.?|~)?\s*(\d[\d,]*(?:\.\d+)?(?:\s*(?:k|m|b|thousand|million|billion))?)`,
      "i",
    ),
    // "tokens per request: 1800 input ..."
    new RegExp(
      String.raw`${words}\s+(?:token\s+)?(?:count|usage)\s*(?:is|of|:|=)?\s*(\d[\d,]*(?:\.\d+)?(?:\s*(?:k|m|b|thousand|million|billion))?)`,
      "i",
    ),
  ];
  const found = firstNumericPattern(text, patterns);
  if (!found) {
    if (new RegExp(String.raw`\b${words}\s+tokens?\b`, "i").test(text)) {
      return {
        value: null,
        status: "needs_review",
        confidence: 0.3,
        evidence: `${kind === "input" ? "Input" : "Output"} token wording found without a parseable number.`,
      };
    }
    return unknownField<number>();
  }
  if (found.value < 1 || found.value > max) {
    return {
      value: null,
      status: "needs_review",
      confidence: 0.4,
      evidence: `Stated token count (${found.raw.trim()}) is outside the supported range.`,
    };
  }
  return extractedField(found.value, "explicit", 1, found.raw.trim());
}

function extractTokens(text: string): {
  input: ExtractedField<number>;
  output: ExtractedField<number>;
} {
  // Handle "1,800 input and 450 output tokens" (shared word "tokens").
  const shared = text.match(
    new RegExp(
      String.raw`(\d[\d,]*(?:\.\d+)?(?:\s*(?:k|m|b|thousand|million|billion))?)\s*(?:input|prompt)\s*(?:and|&)\s*(\d[\d,]*(?:\.\d+)?(?:\s*(?:k|m|b|thousand|million|billion))?)\s*(?:output|completion)\s*tokens?\b`,
      "i",
    ),
  );
  if (shared) {
    const inputValue = toWhole(parseScaledNumber(shared[1] ?? ""));
    const outputValue = toWhole(parseScaledNumber(shared[2] ?? ""));
    const inputOk =
      inputValue !== null &&
      inputValue >= 1 &&
      inputValue <= WORKLOAD_LIMITS.maxInputTokensPerRequest;
    const outputOk =
      outputValue !== null &&
      outputValue >= 1 &&
      outputValue <= WORKLOAD_LIMITS.maxOutputTokensPerRequest;
    return {
      input: inputOk
        ? extractedField(inputValue, "explicit", 1, shared[0].trim())
        : tokenField(text, "input", WORKLOAD_LIMITS.maxInputTokensPerRequest),
      output: outputOk
        ? extractedField(outputValue, "explicit", 1, shared[0].trim())
        : tokenField(text, "output", WORKLOAD_LIMITS.maxOutputTokensPerRequest),
    };
  }
  return {
    input: tokenField(text, "input", WORKLOAD_LIMITS.maxInputTokensPerRequest),
    output: tokenField(text, "output", WORKLOAD_LIMITS.maxOutputTokensPerRequest),
  };
}

// ---------------------------------------------------------------------------
// Shares: repeated prefix and batch eligible
// ---------------------------------------------------------------------------

const REPEATED_PATTERN =
  /\b(?:repeated|repeat|repeating|shared|sharing|reused|reuse|prefix|cacheable|cached|cache|caching|system prompt|knowledge[- ]base prefix)\b/i;
const BATCH_PATTERN =
  /\b(?:batch(?:ed|ing)?|batch[- ]eligible|asynchronous|async|bulk processing)\b/i;

type PercentageCandidate = {
  index: number;
  end: number;
  value: number;
  raw: string;
};

function percentageCandidates(text: string): PercentageCandidate[] {
  const found: PercentageCandidate[] = [];
  for (const match of text.matchAll(/(\d+(?:\.\d+)?)\s*%/g)) {
    const value = Number(match[1]);
    if (!Number.isFinite(value) || value < 0 || value > 100) continue;
    const index = match.index ?? 0;
    found.push({
      index,
      end: index + match[0].length,
      value: value / 100,
      raw: match[0],
    });
  }
  return found;
}

function classifySharePercentages(text: string): {
  repeated: ExtractedField<number>;
  batch: ExtractedField<number>;
} {
  const candidates = percentageCandidates(text);
  const repeatedHits: Array<{ value: number; raw: string; distance: number }> = [];
  const batchHits: Array<{ value: number; raw: string; distance: number }> = [];

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i]!;
    const previousPercentEnd = i > 0 ? candidates[i - 1]!.end : -1;
    const nextPercentStart = i + 1 < candidates.length ? candidates[i + 1]!.index : text.length;

    const clauseBoundary = Math.max(
      previousPercentEnd,
      text.lastIndexOf(".", candidate.index - 1),
      text.lastIndexOf(";", candidate.index - 1),
      text.lastIndexOf("\n", candidate.index - 1),
    );
    const sentenceEndMatch = text.slice(candidate.end, nextPercentStart).search(/[.!?\n]/);
    const afterEnd =
      sentenceEndMatch >= 0
        ? candidate.end + sentenceEndMatch
        : Math.min(nextPercentStart, candidate.end + 140);
    const after = text.slice(candidate.end, afterEnd);
    const before = text.slice(Math.max(clauseBoundary + 1, candidate.index - 90), candidate.index);

    const repeatedAfter = after.search(REPEATED_PATTERN);
    const batchAfter = after.search(BATCH_PATTERN);
    const sentenceStart = Math.max(
      text.lastIndexOf(".", candidate.index - 1),
      text.lastIndexOf(";", candidate.index - 1),
      text.lastIndexOf("\n", candidate.index - 1),
    );
    // Text after a previous percentage belongs to that percentage's clause
    // ("45% ... and 25% ..."), so do not reuse it as context for this one.
    const allowBefore = i === 0 || previousPercentEnd <= sentenceStart;
    const repeatedBefore = allowBefore ? before.search(REPEATED_PATTERN) : -1;
    const batchBefore = allowBefore ? before.search(BATCH_PATTERN) : -1;

    const repeatedDistance =
      repeatedAfter >= 0 ? repeatedAfter + 1 : repeatedBefore >= 0 ? 90 - repeatedBefore : Infinity;
    const batchDistance =
      batchAfter >= 0 ? batchAfter + 1 : batchBefore >= 0 ? 90 - batchBefore : Infinity;

    if (!Number.isFinite(repeatedDistance) && !Number.isFinite(batchDistance)) continue;
    if (Number.isFinite(repeatedDistance) && repeatedDistance <= batchDistance) {
      repeatedHits.push({ value: candidate.value, raw: candidate.raw, distance: repeatedDistance });
    } else {
      batchHits.push({ value: candidate.value, raw: candidate.raw, distance: batchDistance });
    }
  }

  const collapse = (
    hits: Array<{ value: number; raw: string; distance: number }>,
    label: string,
  ): ExtractedField<number> => {
    if (hits.length === 0) return unknownField<number>();
    const distinct = new Set(hits.map((hit) => hit.value));
    if (distinct.size > 1) {
      return {
        value: null,
        status: "needs_review",
        confidence: 0.4,
        evidence: `Multiple conflicting ${label} percentages were stated.`,
      };
    }
    const sorted = [...hits].sort((a, b) => a.distance - b.distance || a.value - b.value);
    const best = sorted[0]!;
    return extractedField(best.value, "explicit", 1, `${best.raw} (${label})`);
  };

  return {
    repeated: collapse(repeatedHits, "repeated-prefix"),
    batch: collapse(batchHits, "batch-eligible"),
  };
}

const FRACTIONS: Array<[RegExp, number]> = [
  [/\b(?:one[- ]quarter|a quarter|quarter|1\s*\/\s*4|one in four)\b/i, 0.25],
  [/\b(?:one[- ]half|a half|half|1\s*\/\s*2)\b/i, 0.5],
  [/\b(?:three[- ]quarters?|3\s*\/\s*4)\b/i, 0.75],
  [/\b(?:one[- ]third|a third|1\s*\/\s*3)\b/i, 0.3333],
  [/\b(?:two[- ]thirds?|2\s*\/\s*3)\b/i, 0.6667],
  [/\b(?:one[- ]fifth|a fifth|1\s*\/\s*5)\b/i, 0.2],
];

function extractShareFractions(text: string): {
  repeated: ExtractedField<number>;
  batch: ExtractedField<number>;
} {
  const repeatedHits: Array<{ value: number; raw: string }> = [];
  const batchHits: Array<{ value: number; raw: string }> = [];
  for (const [pattern, value] of FRACTIONS) {
    const baseFlags = pattern.flags.replace("g", "");
    const global = new RegExp(
      pattern.source,
      baseFlags.includes("i") ? `${baseFlags}g` : `${baseFlags}gi`,
    );
    for (const match of text.matchAll(global)) {
      const index = match.index ?? 0;
      const end = index + match[0].length;
      const sentenceStart = Math.max(
        text.lastIndexOf(".", index - 1),
        text.lastIndexOf(";", index - 1),
        text.lastIndexOf("\n", index - 1),
      );
      const before = text.slice(Math.max(0, sentenceStart + 1, index - 100), index);
      const after = text.slice(end, end + 160);
      const sentenceEnd = after.search(/[.!?\n]/);
      const clause = sentenceEnd >= 0 ? after.slice(0, sentenceEnd) : after;
      const context = `${before} ${clause}`;
      if (
        !/\b(?:input|tokens?|requests?|calls?|queries|traffic|workload|processing)\b/i.test(context)
      ) {
        continue;
      }
      const batchClause =
        BATCH_PATTERN.test(clause) ||
        /\b(?:can|could|may|might|will)\s+wait\b/i.test(clause) ||
        /\bwaiting\b/i.test(clause);
      const repeatedClause = REPEATED_PATTERN.test(clause);
      const batchMention = batchClause || BATCH_PATTERN.test(before);
      const repeatedMention = repeatedClause || REPEATED_PATTERN.test(before);
      if (!batchMention && !repeatedMention) continue;
      if (batchMention && repeatedMention) {
        // Prefer the concept stated in the same clause as the fraction; if
        // both appear in the same clause the share is ambiguous.
        if (batchClause && !repeatedClause) {
          batchHits.push({ value, raw: `${match[0]} (batch-eligible fraction)` });
        } else if (repeatedClause && !batchClause) {
          repeatedHits.push({ value, raw: `${match[0]} (repeated-prefix fraction)` });
        }
        continue;
      }
      if (batchMention) {
        batchHits.push({ value, raw: `${match[0]} (batch-eligible fraction)` });
      } else {
        repeatedHits.push({ value, raw: `${match[0]} (repeated-prefix fraction)` });
      }
    }
  }
  const collapse = (
    hits: Array<{ value: number; raw: string }>,
    label: string,
  ): ExtractedField<number> => {
    if (hits.length === 0) return unknownField<number>();
    const distinct = new Set(hits.map((hit) => hit.value));
    if (distinct.size > 1) {
      return {
        value: null,
        status: "needs_review",
        confidence: 0.4,
        evidence: `Multiple conflicting ${label} fractions were stated.`,
      };
    }
    return extractedField(hits[0]!.value, "explicit", 0.98, hits[0]!.raw);
  };
  return {
    repeated: collapse(repeatedHits, "repeated-prefix"),
    batch: collapse(batchHits, "batch-eligible"),
  };
}

// ---------------------------------------------------------------------------
// Provider and model
// ---------------------------------------------------------------------------

const EXPLICIT_PROVIDER_ALIASES: Array<[ProviderId, RegExp]> = [
  ["openai", /\b(?:openai|open ai)\b/i],
  ["anthropic", /\banthropic\b/i],
  ["google", /\b(?:google(?:\s+ai|\s+cloud)?|vertex\s+ai)\b/i],
  ["mistral", /\b(?:mistral(?:\s+ai)?)\b/i],
  ["deepseek", /\bdeepseek\b/i],
  ["together", /\btogether(?:\s*ai|\.ai)?\b/i],
];

const MODEL_PROVIDER_HINTS: Array<[ProviderId, RegExp]> = [
  ["openai", /\b(?:gpt|chatgpt|o[1-4](?:[- ]|$))\b/i],
  ["anthropic", /\bclaude\b/i],
  ["google", /\bgemini\b/i],
  ["mistral", /\b(?:mixtral|codestral|pixtral|mistral)\b/i],
  ["deepseek", /\bdeepseek\b/i],
  ["together", /\b(?:llama|qwen|glm|zai|minimax|kimi|moonshot|open[- ]weight|hosted)\b/i],
];

function providerExplicitFromText(text: string): ProviderId | null {
  for (const [providerId, pattern] of EXPLICIT_PROVIDER_ALIASES) {
    if (pattern.test(text)) return providerId;
  }
  return null;
}

function providerInferredFromText(text: string): ProviderId | null {
  for (const [providerId, pattern] of MODEL_PROVIDER_HINTS) {
    if (pattern.test(text)) return providerId;
  }
  return null;
}

type CustomModelMatch = {
  name: string;
  index: number;
};

function findCustomModel(text: string): CustomModelMatch | null {
  const familyPatterns = [
    /\b((?:gpt|claude|gemini|llama|qwen|mistral|mixtral|codestral|command|phi|grok|deepseek|glm|minimax|kimi)[-\s]?(?:[a-z0-9]+(?:[.\-_][a-z0-9]+)*)(?:\s+(?:pro|max|ultra|plus|mini|flash|lite|nano|turbo|large|small|medium|instruct|chat|vision|v\d+(?:\.\d+)?|preview|beta|astra|sol|luna|opus|sonnet|haiku|carbon|neon|helium)){0,3})\b/i,
    // Custom identifiers such as "my-model-v2" or "internal-llm-2".
    /\b([a-z][a-z0-9]*(?:[-_./][a-z0-9]+){1,5})\b/i,
  ];
  const ignored = new Set([
    "gpt",
    "claude",
    "gemini",
    "input",
    "output",
    "per-request",
    "per-month",
    "zero-shot",
    "multi-step",
    "real-time",
    "open-weight",
    "open-source",
    "customer-support",
    "knowledge-base",
    "batch-processing",
    "batch-eligible",
    "asynchronous",
    "latency-sensitive",
    "latency-critical",
    "cost-optimized",
    "cost-sensitive",
    "low-cost",
    "high-quality",
    "good-enough",
    "prompt-tokens",
    "response-time",
    "fine-tuning",
    "fine-tuned",
    "end-to-end",
    "state-of-the-art",
    "on-premise",
    "in-house",
    "third-party",
    "multi-turn",
    "single-turn",
    "rate-limit",
    "timeout",
    "p95-latency",
    "retrieval-augmented",
  ]);
  for (const pattern of familyPatterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const rawName = (match[1] ?? "").trim();
    const key = rawName.toLowerCase();
    if (rawName.length < 3 || ignored.has(key)) continue;
    if (PRICING_CATALOGUE.models.some((model) => model.apiModelId.toLowerCase() === key)) {
      continue;
    }
    const looksLikeModel =
      /(?:gpt|claude|gemini|llama|qwen|mistral|mixtral|command|phi|grok|deepseek|glm|minimax|kimi)/i.test(
        rawName,
      ) || /[0-9]/.test(rawName);
    if (!looksLikeModel) continue;
    if (EXPLICIT_PROVIDER_ALIASES.some(([, providerPattern]) => providerPattern.test(rawName))) {
      // "OpenAI" alone is a provider, not a model identifier.
      if (rawName.trim().split(/\s+/).length === 1) continue;
    }
    const index = match.index ?? text.toLowerCase().indexOf(key);
    return { name: rawName.replace(/\s+/g, " ").trim(), index: Math.max(0, index) };
  }
  return null;
}

function extractProviderAndModel(text: string): {
  provider: ExtractedField<ProviderId>;
  model: ExtractedField<string>;
  modelId: ExtractedField<string>;
} {
  const explicitProvider = providerExplicitFromText(text);
  const catalogueMentions = findModelMentions(text);
  const catalogueModel = catalogueMentions
    .map((mention) => getModel(mention.id) ?? (mention.id.includes(":") ? null : null))
    .find(Boolean);

  let provider = unknownField<ProviderId>();
  let model = unknownField<string>();
  let modelId = unknownField<string>();

  if (catalogueModel) {
    model = extractedField(
      catalogueModel.displayName,
      "explicit",
      1,
      `Matched catalogue model ${catalogueModel.id}`,
    );
    modelId = extractedField(catalogueModel.id, "explicit", 1, `Matched catalogue model`);
    if (explicitProvider) {
      provider = extractedField(
        explicitProvider,
        "explicit",
        0.98,
        "Provider named in description",
      );
    } else {
      provider = extractedField(
        catalogueModel.providerId,
        "inferred",
        0.85,
        `Inferred from model ${catalogueModel.displayName}`,
      );
    }
    return { provider, model, modelId };
  }

  const customModel = findCustomModel(text);
  if (customModel) {
    const name = customModel.name.slice(0, 120);
    const inferredFromModel = providerInferredFromText(name);
    model = extractedField(name, "explicit", 0.9, "Named in description");
    // Preserve the custom identifier as a reviewable draft value instead of
    // rejecting an unknown model name. It is not verified catalogue support.
    modelId = extractedField(name, "needs_review", 0.65, "Not in the verified pricing catalogue");
    if (explicitProvider) {
      provider = extractedField(
        explicitProvider,
        "explicit",
        0.98,
        "Provider named in description",
      );
    } else if (inferredFromModel) {
      provider = extractedField(inferredFromModel, "inferred", 0.8, `Inferred from model ${name}`);
    }
    return { provider, model, modelId };
  }

  if (explicitProvider) {
    provider = extractedField(explicitProvider, "explicit", 0.98, "Provider named in description");
  } else {
    const inferred = providerInferredFromText(text);
    if (inferred) {
      provider = extractedField(inferred, "inferred", 0.8, "Inferred from provider/model wording");
    }
  }
  return { provider, model, modelId };
}

// ---------------------------------------------------------------------------
// Task / workload label
// ---------------------------------------------------------------------------

type TaskResult = {
  task: ExtractedField<string>;
  taskType: ExtractedField<TaskType>;
};

const TASK_VERB_PATTERN =
  /\b(?:we(?:'re| are)?\s+)?(?:run|running|operate|operating|build|building|have|deploy|deploying|use|using)\s+(?:a|an)\s+([^.,:;!?\n]{3,90}?)(?=\s+(?:on|using|with|for|that|which|at|via|from|to)\b|[.,:;!?\n]|$)/i;
const TASK_LEAD_PATTERN =
  /^\s*([A-Za-z][A-Za-z0-9/' -]{1,50}?(?:\s+(?:assistant|chatbot|bot|agent|pipeline|service|app|application|system|workflow|rag|qa|q&a|classification|extraction|summari[sz]ation|generation)))\b/i;
const TASK_NAMED_PATTERN =
  /\b(?:task|workload|use case|use-case)\s*(?:is|:|=)?\s*([^.,:;!?\n]{3,80})/i;

function cleanTaskLabel(raw: string): string {
  let label = raw
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  // Drop trailing explanatory phrases if the lazy capture overshot.
  label = label
    .replace(/\s+(?:that|which|where|who)\b.*$/i, "")
    .replace(/[.,;:!?]+$/g, "")
    .trim();
  if (label.length > 120) label = label.slice(0, 120).trim();
  if (!label) return "";
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function detectTaskTypeFromText(text: string): TaskType | null {
  const lower = text.toLowerCase();
  if (
    /\brag\b|retrieval[- ]augmented|retrieval|knowledge[- ]base|document (?:qa|q&a|question answering|search)|grounded (?:qa|answers?)\b/.test(
      lower,
    )
  ) {
    return "rag_qa";
  }
  if (
    /\bclassif(?:y|ication|ier)|extract(?:ion|ing)?|tagging|sentiment|moderation|entity recognition|ner\b|parsing\b/.test(
      lower,
    )
  ) {
    return "classification_extraction";
  }
  if (
    /\bsummari[sz](?:e|es|ed|ing|ation)?\b|\bsummar(?:y|ies|ize|ized|izing|ise|ised|ising)\b|\btl;?dr\b|\bdigest\b|\bsummary generation\b/i.test(
      lower,
    )
  ) {
    return "summarisation";
  }
  if (
    /\bcode\b|programming|software|typescript|javascript|python|sql\b|code generation|completion of code/.test(
      lower,
    )
  ) {
    return "code_generation";
  }
  if (
    /\bagentic\b|\bagents?\b|multi[- ]step|tool[- ]use|tool calling|autonomous|planning|workflow\b/.test(
      lower,
    )
  ) {
    return "agentic_multistep";
  }
  if (
    /\bchat\b|chatbot|assistant|conversation|support bot|(?:q&a|question answering)|helpdesk|virtual assistant\b/.test(
      lower,
    )
  ) {
    return "chat";
  }
  return null;
}

function taskFallbackLabel(taskType: TaskType): string {
  switch (taskType) {
    case "rag_qa":
      return "RAG question answering workload";
    case "classification_extraction":
      return "Classification or extraction workload";
    case "summarisation":
      return "Summarisation workload";
    case "code_generation":
      return "Code generation workload";
    case "agentic_multistep":
      return "Agentic or multi-step workload";
    default:
      return "Chat or assistant workload";
  }
}

function extractTask(text: string): TaskResult {
  let label: string | null = null;
  let labelEvidence: string | null = null;
  const verb = text.match(TASK_VERB_PATTERN);
  if (verb?.[1]) {
    const cleaned = cleanTaskLabel(verb[1]);
    if (cleaned) {
      label = cleaned;
      labelEvidence = verb[0].trim();
    }
  }
  if (!label) {
    const named = text.match(TASK_NAMED_PATTERN);
    if (named?.[1]) {
      const cleaned = cleanTaskLabel(named[1]);
      if (cleaned) {
        label = cleaned;
        labelEvidence = named[0].trim();
      }
    }
  }
  if (!label) {
    const lead = text.match(TASK_LEAD_PATTERN);
    if (lead?.[1]) {
      const cleaned = cleanTaskLabel(lead[1]);
      if (cleaned) {
        label = cleaned;
        labelEvidence = lead[0].trim();
      }
    }
  }

  const detectedFromLabel = label ? detectTaskTypeFromText(label) : null;
  const detectedFromText = label ? null : detectTaskTypeFromText(text);
  const taskType = detectedFromLabel ?? detectedFromText;

  if (!label && !taskType) {
    return {
      task: unknownField<string>(),
      taskType: unknownField<TaskType>(),
    };
  }

  if (taskType) {
    if (label) {
      return {
        task: extractedField(label, "explicit", 0.98, labelEvidence ?? undefined),
        taskType: extractedField(taskType, "explicit", 0.95, `Mapped from task wording: ${label}`),
      };
    }
    return {
      task: extractedField(
        taskFallbackLabel(taskType),
        "inferred",
        0.75,
        "Derived from task keywords in the description",
      ),
      taskType: extractedField(
        taskType,
        "inferred",
        0.8,
        "Derived from task keywords in the description",
      ),
    };
  }

  // Explicit task label but no reliable task-type keyword.
  return {
    task: extractedField(label!, "explicit", 0.95, labelEvidence ?? undefined),
    taskType: {
      value: null,
      status: "needs_review",
      confidence: 0.4,
      evidence: "Task named, but the task type could not be mapped confidently.",
    },
  };
}

// ---------------------------------------------------------------------------
// Quality requirement
// ---------------------------------------------------------------------------

function extractQuality(text: string): {
  quality: ExtractedField<QualityRequirement>;
  latencySensitive: boolean;
} {
  const lower = text.toLowerCase();
  const latencySensitive =
    !/\bnot\s+latency[- ](?:sensitive|critical|intolerant)\b/i.test(lower) &&
    /\blatency[- ](?:sensitive|critical|intolerant)\b/i.test(lower);

  // Negated frontier wording must not trigger a frontier requirement.
  const frontierRequired =
    /\b(?:must\s+stay\s+frontier|frontier\s+quality\s+(?:is\s+)?required|frontier\s+required|requires?\s+(?:a\s+)?frontier|(?:highest|best|maximum|top)[- ]quality)\b/i.test(
      text,
    );
  const frontierMention = /\bfrontier\b/i.test(text);
  const frontierNegated = /\bnot\s+(?:a\s+)?frontier\b|\bno\s+need\s+(?:for\s+)?frontier\b/i.test(
    text,
  );
  const goodEnoughExplicit =
    /\bgood[- ]enough\b|\bbalanced\s+quality\b|\bquality\s*(?:requirement)?\s*(?:is|:|=)?\s*balanced\b|\badequate\s+quality\b|\bacceptable\s+quality\b/i.test(
      text,
    );
  const cheapestExplicit =
    /\bcheapest(?:\s+that\s+works)?\b|\blowest[- ]cost\b|\blow[- ]cost\b|\bcost[- ]optimi[sz]ed\b|\bcost[- ]sensitive\b|\bas cheap as possible\b|\bminimi[sz]e cost\b|\bcost is (?:the )?(?:priority|key)\b/i.test(
      text,
    );

  if (cheapestExplicit) {
    return {
      quality: extractedField(
        "cheapest_that_works",
        "explicit",
        0.95,
        "Cost/cheapest wording stated in description",
      ),
      latencySensitive,
    };
  }
  if (goodEnoughExplicit) {
    return {
      quality: extractedField(
        "good_enough",
        "explicit",
        0.95,
        "Good-enough/balanced quality wording stated in description",
      ),
      latencySensitive,
    };
  }
  if (frontierRequired || (frontierMention && !frontierNegated)) {
    return {
      quality: extractedField(
        "must_stay_frontier",
        "explicit",
        0.95,
        "Frontier wording stated in description",
      ),
      latencySensitive,
    };
  }
  if (/\b(?:high|very high|strong)\s+quality\b/i.test(text)) {
    return {
      quality: extractedField(
        "must_stay_frontier",
        "inferred",
        0.82,
        "High-quality wording mapped to frontier tier",
      ),
      latencySensitive,
    };
  }
  if (
    /\baccuracy[- ](?:critical|sensitive)\b|\baccuracy\s+(?:is\s+)?(?:critical|essential|paramount)\b/i.test(
      text,
    )
  ) {
    return {
      quality: extractedField(
        "must_stay_frontier",
        "inferred",
        0.75,
        "Accuracy-critical wording mapped to frontier tier",
      ),
      latencySensitive,
    };
  }
  return { quality: unknownField<QualityRequirement>(), latencySensitive };
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

/**
 * Parse a plain-English description into a review-ready workload draft.
 * Never invents missing numbers, never treats a repeated prefix as a
 * guaranteed cache hit, never treats batch eligibility as guaranteed batch
 * usage, and never computes prices, savings, or provider rankings.
 */
export function parseWorkloadDescription(description: string): ParsedWorkloadDraft {
  const text = normalizeText(description);
  const warnings: string[] = [];

  if (!text) {
    return {
      provider: unknownField(),
      model: unknownField(),
      modelId: unknownField(),
      task: unknownField(),
      taskType: unknownField(),
      monthlyRequests: unknownField(),
      inputTokensPerRequest: unknownField(),
      outputTokensPerRequest: unknownField(),
      repeatedPrefixShare: unknownField(),
      batchShare: unknownField(),
      quality: unknownField(),
      warnings: ["The description was empty; no fields were extracted."],
    };
  }

  const { provider, model, modelId } = extractProviderAndModel(text);
  const task = extractTask(text);
  const monthlyRequests = extractMonthlyRequests(text);
  const tokens = extractTokens(text);
  const percentages = classifySharePercentages(text);
  const fractionShares = extractShareFractions(text);
  const repeatedPrefixShare =
    percentages.repeated.value !== null || percentages.repeated.status === "needs_review"
      ? percentages.repeated
      : fractionShares.repeated;
  const batchShare =
    percentages.batch.value !== null || percentages.batch.status === "needs_review"
      ? percentages.batch
      : fractionShares.batch;
  const { quality, latencySensitive } = extractQuality(text);

  if (provider.status === "inferred") {
    warnings.push(
      `Provider was inferred${provider.evidence ? ` (${provider.evidence})` : ""}; confirm it before calculating.`,
    );
  }
  if (modelId.status === "needs_review" && model.value) {
    warnings.push(
      `Model "${model.value}" is not in the verified pricing catalogue. It was kept in the draft; choose a supported model before calculating.`,
    );
  }
  if (provider.value && modelId.value && modelId.status === "explicit") {
    const catalogue = getModel(modelId.value);
    if (catalogue && catalogue.providerId !== provider.value) {
      warnings.push(
        `Provider (${provider.value}) and model (${catalogue.displayName}) do not match; confirm the intended model.`,
      );
    }
  }
  if (monthlyRequests.status === "needs_review" && monthlyRequests.evidence) {
    warnings.push(monthlyRequests.evidence);
  }
  if (tokens.input.evidence && tokens.input.status === "needs_review") {
    warnings.push(tokens.input.evidence);
  }
  if (tokens.output.evidence && tokens.output.status === "needs_review") {
    warnings.push(tokens.output.evidence);
  }
  if (percentages.repeated.status === "needs_review" && percentages.repeated.evidence) {
    warnings.push(percentages.repeated.evidence);
  }
  if (repeatedPrefixShare.status === "needs_review" && repeatedPrefixShare.evidence) {
    warnings.push(repeatedPrefixShare.evidence);
  }
  if (batchShare.status === "needs_review" && batchShare.evidence) {
    warnings.push(batchShare.evidence);
  }
  if (repeatedPrefixShare.value !== null) {
    warnings.push(
      "Repeated-prefix share is not a guaranteed cache-hit rate; the deterministic engine decides any caching savings.",
    );
  }
  if (batchShare.value !== null) {
    warnings.push(
      "Batch-eligible share is not guaranteed batch usage; the deterministic engine only applies eligible batch savings.",
    );
  }
  if (quality.status === "inferred") {
    warnings.push("Quality requirement was inferred from wording; review it before calculating.");
  }
  if (latencySensitive) {
    warnings.push(
      "Latency sensitivity was noted but does not map to a quality tier by itself; confirm the quality requirement.",
    );
  }
  const unknownFields = [
    monthlyRequests.value === null ? "monthly requests" : null,
    tokens.input.value === null ? "input tokens/request" : null,
    tokens.output.value === null ? "output tokens/request" : null,
    provider.value === null ? "provider" : null,
    modelId.value === null ? "model" : null,
  ].filter(Boolean);
  if (unknownFields.length > 0) {
    warnings.push(
      `Not stated and left empty: ${unknownFields.join(", ")}. No values were invented.`,
    );
  }
  warnings.push(
    "Deterministic local extraction only; no pricing, savings, or recommendations were generated.",
  );

  return {
    provider,
    model,
    modelId,
    task: task.task,
    taskType: task.taskType,
    monthlyRequests,
    inputTokensPerRequest: tokens.input,
    outputTokensPerRequest: tokens.output,
    repeatedPrefixShare,
    batchShare,
    quality,
    warnings: [...new Set(warnings)].slice(0, 8),
  };
}

const FIELD_STATUS_LOOKUP: Record<
  IntakeField,
  keyof Pick<
    ParsedWorkloadDraft,
    | "provider"
    | "modelId"
    | "taskType"
    | "monthlyRequests"
    | "inputTokensPerRequest"
    | "outputTokensPerRequest"
    | "quality"
    | "repeatedPrefixShare"
    | "batchShare"
  >
> = {
  providerId: "provider",
  modelId: "modelId",
  requestsPerMonth: "monthlyRequests",
  inputTokensPerRequest: "inputTokensPerRequest",
  outputTokensPerRequest: "outputTokensPerRequest",
  taskType: "taskType",
  qualityRequirement: "quality",
  repeatedPrefixShare: "repeatedPrefixShare",
  batchEligibleShare: "batchShare",
};

function noteSummary(draft: ParsedWorkloadDraft): string {
  const parts: string[] = ["Deterministic local extraction (no external AI call)."];
  const missing = INTAKE_FIELDS.filter((field) => {
    const meta = draft[FIELD_STATUS_LOOKUP[field]];
    return meta.value === null;
  });
  if (missing.length > 0) parts.push(`Left empty for review: ${missing.join(", ")}.`);
  const inferred = INTAKE_FIELDS.filter((field) => {
    const meta = draft[FIELD_STATUS_LOOKUP[field]];
    return meta.status === "inferred" || meta.status === "needs_review";
  });
  if (inferred.length > 0) parts.push(`Badged for review: ${inferred.join(", ")}.`);
  parts.push("Nothing was calculated; review and edit before pricing.");
  return parts.join(" ").slice(0, 400);
}

/** Convert parser output into the API's reviewable intake result shape. */
export function parsedDraftToIntakeResult(
  parsed: ParsedWorkloadDraft,
  idFactory: () => string,
): IntakeResult {
  let id = idFactory();
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) id = "line-extractive-1";
  const line: IntakeDraftLine = {
    id,
    providerId: parsed.provider.value,
    modelId: parsed.modelId.value,
    requestsPerMonth: parsed.monthlyRequests.value,
    inputTokensPerRequest: parsed.inputTokensPerRequest.value,
    outputTokensPerRequest: parsed.outputTokensPerRequest.value,
    taskType: parsed.taskType.value,
    qualityRequirement: parsed.quality.value,
    repeatedPrefixShare: parsed.repeatedPrefixShare.value,
    batchEligibleShare: parsed.batchShare.value,
  };

  const fieldStatuses: Partial<Record<IntakeField, FieldStatus>> = {};
  const fieldMeta: Partial<Record<IntakeField, IntakeFieldMeta>> = {};
  for (const field of INTAKE_FIELDS) {
    const value = parsed[FIELD_STATUS_LOOKUP[field]];
    fieldStatuses[field] = value.status;
    fieldMeta[field] = {
      value: value.value,
      status: value.status,
      confidence: value.confidence,
      ...(value.evidence ? { evidence: value.evidence } : {}),
    };
  }

  const inferredFields = INTAKE_FIELDS.filter((field) => fieldStatuses[field] === "inferred");
  // Preserve the task label and inferred provider from the model for review.
  const label = parsed.task.value ?? "Workload draft";

  return {
    lines: [
      {
        line,
        label,
        inferredFields,
        fieldStatuses,
        fieldMeta,
        notes: noteSummary(parsed),
      },
    ],
    warnings: parsed.warnings.slice(0, 8),
  };
}

/** Direct helper for callers that need both the draft and the raw fields. */
export function extractWorkloadIntelligence(
  description: string,
  idFactory: () => string = () => "line-extractive-1",
): { draft: ParsedWorkloadDraft; result: IntakeResult } {
  const draft = parseWorkloadDescription(description);
  return { draft, result: parsedDraftToIntakeResult(draft, idFactory) };
}

export function isExpectedRefusal(description: string): boolean {
  return EXPECTED_REFUSAL.test(description.trim());
}
