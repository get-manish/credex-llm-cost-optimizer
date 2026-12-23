import { PRICING_CATALOGUE } from "@/domain/pricing/catalogue";
import type { TaskType } from "@/domain/pricing/types";
import { INTAKE_FIELDS, type IntakeField, type LlmIntakeOutput } from "@/domain/intake/schema";
import { WORKLOAD_LIMITS } from "@/domain/workload/schema";
import { findModelMentions } from "@/server/ai/model-aliases";
import {
  type AIProvider,
  type AIProviderResponse,
  type AIRequest,
  type AISourceReference,
  type AIStreamChunk,
} from "@/server/ai/types";

const STOPWORDS = new Set([
  "a",
  "about",
  "above",
  "after",
  "again",
  "against",
  "all",
  "am",
  "an",
  "and",
  "any",
  "are",
  "as",
  "at",
  "be",
  "because",
  "been",
  "before",
  "being",
  "below",
  "between",
  "both",
  "but",
  "by",
  "can",
  "could",
  "did",
  "do",
  "does",
  "doing",
  "down",
  "during",
  "each",
  "few",
  "for",
  "from",
  "further",
  "had",
  "has",
  "have",
  "having",
  "he",
  "her",
  "here",
  "hers",
  "herself",
  "him",
  "himself",
  "his",
  "how",
  "i",
  "if",
  "in",
  "into",
  "is",
  "it",
  "its",
  "itself",
  "just",
  "me",
  "more",
  "most",
  "my",
  "myself",
  "no",
  "nor",
  "not",
  "now",
  "of",
  "off",
  "on",
  "once",
  "only",
  "or",
  "other",
  "our",
  "ours",
  "ourselves",
  "out",
  "over",
  "own",
  "same",
  "she",
  "should",
  "so",
  "some",
  "such",
  "than",
  "that",
  "the",
  "their",
  "theirs",
  "them",
  "themselves",
  "then",
  "there",
  "these",
  "they",
  "this",
  "those",
  "through",
  "to",
  "too",
  "under",
  "until",
  "up",
  "very",
  "was",
  "we",
  "were",
  "what",
  "when",
  "where",
  "which",
  "while",
  "who",
  "whom",
  "why",
  "will",
  "with",
  "would",
  "you",
  "your",
  "yours",
  "yourself",
  "yourselves",
]);

export function tokenize(text: string): string[] {
  const matches = text.toLowerCase().match(/[\p{L}\p{N}]+(?:[.'-][\p{L}\p{N}]+)*/gu) ?? [];
  const tokens: string[] = [];
  for (const raw of matches) {
    const token = raw.replace(/^['.-]+|['.-]+$/g, "");
    if (token.length < 2 || STOPWORDS.has(token)) continue;
    tokens.push(token);
  }
  return tokens;
}

export function splitSentences(text: string): string[] {
  const raw = text
    .replace(/\r\n/g, "\n")
    .split(/\n+/)
    .flatMap((part) => part.split(/(?<=[.!?])\s+/))
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return raw;
}

export function extractEntities(text: string): string[] {
  const entities = new Map<string, string>();
  const add = (value: string) => {
    const clean = value.trim().replace(/^["'“”(]+|["'””.,;:!?)]+$/g, "");
    if (clean.length < 2) return;
    const key = clean.toLowerCase();
    if (STOPWORDS.has(key)) return;
    if (!entities.has(key)) entities.set(key, clean);
  };

  // Capitalised words/phrases (names, products, models) and model-like ids.
  for (const match of text.matchAll(
    /\b(?:[A-Z][A-Za-z0-9.+#-]*)(?:\s+[A-Z][A-Za-z0-9.+#-]*)*\b/g,
  )) {
    add(match[0]);
  }
  // Numeric facts with units/percentages and identifiers with digits.
  for (const match of text.matchAll(
    /\b\d[\d,.]*(?:\s*(?:%|k|m|b|million|billion|thousand|requests?|tokens?|users?|months?|days?|hours?|years?))?\b/gi,
  )) {
    add(match[0]);
  }
  for (const match of text.matchAll(/["“]([^"”]{2,120})["”]/g)) {
    add(match[1] ?? "");
  }
  for (const match of text.matchAll(/\b[A-Za-z]+[-_/][A-Za-z0-9._/-]+\b/g)) {
    add(match[0]);
  }
  return [...entities.values()];
}

type Passage = {
  id: string;
  role: string;
  label: string;
  text: string;
  tokens: string[];
  order: number;
};

type ScoredPassage = Passage & { score: number };

function isQuestionSentence(sentence: string): boolean {
  const trimmed = sentence.trim();
  if (trimmed.endsWith("?")) return true;
  return /^(what|who|when|where|why|how|which|can|could|do|does|did|is|are|should|would)\b/i.test(
    trimmed,
  );
}

function buildPassages(input: AIRequest): Passage[] {
  const passages: Passage[] = [];
  let order = 0;
  const add = (role: string, label: string, text: string) => {
    for (const sentence of splitSentences(text)) {
      if (isQuestionSentence(sentence)) continue;
      passages.push({
        id: `p-${order}`,
        role,
        label,
        text: sentence.slice(0, 600),
        tokens: tokenize(sentence),
        order,
      });
      order += 1;
    }
  };
  (input.conversationHistory ?? []).forEach((message, index) => {
    if (!message.content?.trim()) return;
    add(message.role, `conversation history #${index + 1} (${message.role})`, message.content);
  });
  add("current", "current message", input.message);
  return passages;
}

function bm25Rank(params: {
  queryTerms: string[];
  entities: string[];
  passages: Passage[];
}): ScoredPassage[] {
  const { queryTerms, entities, passages } = params;
  if (queryTerms.length === 0 || passages.length === 0) return [];
  const averageLength =
    passages.reduce((sum, passage) => sum + passage.tokens.length, 0) / passages.length;
  const k1 = 1.2;
  const b = 0.75;
  const documentFrequency = new Map<string, number>();
  for (const passage of passages) {
    const unique = new Set(passage.tokens);
    for (const token of unique) {
      documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
    }
  }
  const totalDocs = passages.length;
  const querySet = [...new Set(queryTerms)];
  const entitySet = entities.map((entity) => entity.toLowerCase());

  return passages
    .map((passage) => {
      const counts = new Map<string, number>();
      for (const token of passage.tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
      let score = 0;
      for (const term of querySet) {
        const tf = counts.get(term) ?? 0;
        if (tf === 0) continue;
        const df = documentFrequency.get(term) ?? 0;
        const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
        const denominator = tf + k1 * (1 - b + (b * passage.tokens.length) / averageLength);
        score += idf * ((tf * (k1 + 1)) / denominator);
      }
      if (score > 0) {
        const textLower = passage.text.toLowerCase();
        const entityHits = entitySet.filter(
          (entity) => entity.length > 1 && textLower.includes(entity),
        ).length;
        score += entityHits * 0.6;
        const matchedTerms = querySet.filter((term) => counts.has(term)).length;
        if (matchedTerms === querySet.length && querySet.length > 1) score *= 1.15;
      }
      return { ...passage, score };
    })
    .filter((passage) => passage.score > 0.15)
    .sort((a, b) => b.score - a.score || a.order - b.order);
}

export function rankPassagesForRequest(input: AIRequest): {
  passages: Array<ScoredPassage & { citation: AISourceReference }>;
  insufficient: boolean;
} {
  const queryTerms = tokenize(input.message);
  const entities = extractEntities(input.message);
  const passages = buildPassages(input);
  const ranked = bm25Rank({ queryTerms, entities, passages });
  if (ranked.length === 0) return { passages: [], insufficient: true };
  const topScore = ranked[0]?.score ?? 0;
  const threshold = Math.max(0.2, topScore * 0.35);
  const selected = ranked
    .filter((passage) => passage.score >= threshold)
    .slice(0, 4)
    .map((passage) => ({
      ...passage,
      citation: {
        id: passage.id,
        role: passage.role,
        label: passage.label,
        excerpt: passage.text,
        score: Number(passage.score.toFixed(4)),
      } satisfies AISourceReference,
    }));
  return { passages: selected, insufficient: selected.length === 0 };
}

/**
 * Deterministic, grounded extractive response. It only quotes and ranks
 * passages from the current message and supplied conversation history; it
 * never generates conclusions or invents facts.
 */
export function buildExtractiveResponse(input: AIRequest): AIProviderResponse {
  const { passages, insufficient } = rankPassagesForRequest(input);
  if (insufficient) {
    return {
      content:
        "I can't confidently answer from the information provided. The extractive fallback only returns text found in your current message or conversation history, and it found no passage relevant enough to your question. No conclusion has been generated.",
      provider: "extractive",
      providerLabel: "Extractive fallback",
      citations: [],
      extractionOnly: true,
      insufficientContext: true,
      usage: { inputTokens: 0, outputTokens: 0 },
    };
  }
  const quoted = passages
    .map((passage) => `- "${passage.text}" — source: ${passage.label}`)
    .join("\n");
  const content = `Extracted information (quoted from supplied context; no generated conclusions):\n${quoted}\n\nNote: This extractive fallback only ranks and quotes passages from the current message and conversation history. It does not infer, verify, or add facts beyond these excerpts.`;

  return {
    content,
    provider: "extractive",
    providerLabel: "Extractive fallback",
    citations: passages.map((passage) => passage.citation),
    extractionOnly: true,
    insufficientContext: false,
    usage: { inputTokens: 0, outputTokens: 0 },
  };
}

function sliceForStream(content: string, size = 180): string[] {
  const chunks: string[] = [];
  let offset = 0;
  while (offset < content.length) {
    let end = Math.min(content.length, offset + size);
    if (end < content.length) {
      const nextSpace = content.lastIndexOf(" ", end);
      if (nextSpace > offset + size / 2) end = nextSpace + 1;
    }
    chunks.push(content.slice(offset, end));
    offset = end;
  }
  return chunks.length > 0 ? chunks : [content];
}

export class ExtractiveProvider implements AIProvider {
  readonly id = "extractive" as const;
  readonly label = "Extractive fallback";

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async generateResponse(input: AIRequest): Promise<AIProviderResponse> {
    return buildExtractiveResponse(input);
  }

  async *streamResponse(input: AIRequest): AsyncGenerator<AIStreamChunk, void, unknown> {
    const response = buildExtractiveResponse(input);
    for (const piece of sliceForStream(response.content)) {
      yield { type: "delta", content: piece };
    }
    yield { type: "done", response };
  }
}

// ---------------------------------------------------------------------------
// Deterministic structured intake fallback (explicit facts only)
// ---------------------------------------------------------------------------

type ParsedScaled = { value: number; raw: string };

function parseScaledNumber(numberRaw: string, unitRaw?: string): number | null {
  const base = Number(numberRaw.replace(/,/g, ""));
  if (!Number.isFinite(base)) return null;
  const unit = (unitRaw ?? "").toLowerCase();
  const multiplier =
    unit === "k" || unit === "thousand"
      ? 1_000
      : unit === "m" || unit === "million"
        ? 1_000_000
        : unit === "b" || unit === "billion"
          ? 1_000_000_000
          : 1;
  const value = base * multiplier;
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value);
}

const NUMBER_PATTERN = String.raw`(\d[\d,]*(?:\.\d+)?)\s*(k|m|b|thousand|million|billion)?`;

function matchNumber(patterns: RegExp[], text: string): ParsedScaled | null {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const value = parseScaledNumber(match[1] ?? "", match[2] ?? "");
    if (value !== null) return { value, raw: match[0] };
  }
  return null;
}

function matchShare(patterns: RegExp[], text: string): number | null {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const value = Number(match[1]);
    if (Number.isFinite(value) && value >= 0 && value <= 100) return value / 100;
  }
  return null;
}

function detectTaskType(text: string): TaskType {
  const lower = text.toLowerCase();
  if (/\brag\b|retrieval[- ]augmented|document q&a|knowledge[- ]base|knowledge base/.test(lower)) {
    return "rag_qa";
  }
  if (/\bclassif|extract(?:ion|ing)?\b|tagging|sentiment|moderation/.test(lower)) {
    return "classification_extraction";
  }
  if (/\bsummari[sz]|tl;?dr|digest\b/.test(lower)) return "summarisation";
  if (/\bcode\b|programming|software|typescript|python|javascript|sql\b/.test(lower)) {
    return "code_generation";
  }
  if (/\bagent|multi[- ]step|tool[- ]use|workflow|autonomous/.test(lower)) {
    return "agentic_multistep";
  }
  return "chat";
}

function detectQualityRequirement(
  text: string,
): "must_stay_frontier" | "good_enough" | "cheapest_that_works" {
  const lower = text.toLowerCase();
  if (
    /\bcheapest|lowest[- ]cost|low[- ]cost|as cheap as possible|cost[- ]sensitive\b/.test(lower)
  ) {
    return "cheapest_that_works";
  }
  if (/\bgood enough\b|\badequate\b|\bacceptable quality\b/.test(lower)) {
    return "good_enough";
  }
  if (
    /\bfrontier\b|\bmust stay\b|\bnon[- ]negotiable\b|\bhighest quality\b|\bbest quality\b/.test(
      lower,
    )
  ) {
    return "must_stay_frontier";
  }
  return "good_enough";
}

type ParsedSegment = {
  output: LlmIntakeOutput;
};

function parseSegment(text: string): ParsedSegment | { missingFundamentals: string[] } {
  const modelMentions = findModelMentions(text);
  const model = modelMentions
    .map((mention) => PRICING_CATALOGUE.models.find((entry) => entry.id === mention.id))
    .find(Boolean);
  const missingFundamentals: string[] = [];
  if (!model) missingFundamentals.push("provider/model");

  const requests = matchNumber(
    [
      new RegExp(
        `${NUMBER_PATTERN}\\s*(?:requests|reqs|queries|calls|api calls)\\b[^.\\n]{0,40}?\\b(?:per|a|each|\\/)\\s*month\\b`,
        "i",
      ),
      new RegExp(
        String.raw`\b(?:requests|reqs|queries|calls)\b[^.\n]{0,20}?(?:of|:|=|is|are)?\s*` +
          NUMBER_PATTERN,
        "i",
      ),
      new RegExp(`${NUMBER_PATTERN}\\s*(?:requests|reqs|queries|calls)\\b`, "i"),
    ],
    text,
  );
  const inputTokens = matchNumber(
    [
      new RegExp(`${NUMBER_PATTERN}\\s*(?:input|prompt)(?:\\s+tokens?)?\\b`, "i"),
      new RegExp(String.raw`(?:input|prompt)\s+tokens?[^.\n]{0,18}?` + NUMBER_PATTERN, "i"),
    ],
    text,
  );
  const outputTokens = matchNumber(
    [
      new RegExp(`${NUMBER_PATTERN}\\s*(?:output|completion)(?:\\s+tokens?)?\\b`, "i"),
      new RegExp(String.raw`(?:output|completion)\s+tokens?[^.\n]{0,18}?` + NUMBER_PATTERN, "i"),
    ],
    text,
  );

  if (!requests || requests.value < 1 || requests.value > WORKLOAD_LIMITS.maxRequestsPerMonth) {
    missingFundamentals.push("monthly requests");
  }
  if (
    !inputTokens ||
    inputTokens.value < 1 ||
    inputTokens.value > WORKLOAD_LIMITS.maxInputTokensPerRequest
  ) {
    missingFundamentals.push("input tokens per request");
  }
  if (
    !outputTokens ||
    outputTokens.value < 1 ||
    outputTokens.value > WORKLOAD_LIMITS.maxOutputTokensPerRequest
  ) {
    missingFundamentals.push("output tokens per request");
  }
  if (!model || missingFundamentals.length > 0) return { missingFundamentals };

  const repeated = matchShare(
    [
      /(\d+(?:\.\d+)?)\s*%[^.%\n]{0,45}?\b(?:repeated|repeat|prefix|cached|cache)\b/i,
      /\b(?:repeated[- ]prefix|prefix|prompt cache|cached)[^.%\n]{0,45}?(\d+(?:\.\d+)?)\s*%/i,
    ],
    text,
  );
  const batch = matchShare(
    [
      /(\d+(?:\.\d+)?)\s*%[^.%\n]{0,45}?\b(?:batch|batched|batching)\b/i,
      /\b(?:batch(?:ed|ing)?|batch[- ]eligible)[^.%\n]{0,45}?(\d+(?:\.\d+)?)\s*%/i,
    ],
    text,
  );
  const taskType = detectTaskType(text);
  const qualityRequirement = detectQualityRequirement(text);

  const taskExplicit = /\btask(?: type)?\s*(?:is|:|=)\b/i.test(text);
  const qualityExplicit =
    /\bquality(?: requirement)?\s*(?:is|:|=)\b/i.test(text) || /\bmust stay frontier\b/i.test(text);
  const repeatedExplicit = repeated !== null;
  const batchExplicit = batch !== null;

  const inferred: IntakeField[] = [];
  if (!taskExplicit) inferred.push("taskType");
  if (!qualityExplicit) inferred.push("qualityRequirement");
  if (!repeatedExplicit) inferred.push("repeatedPrefixShare");
  if (!batchExplicit) inferred.push("batchEligibleShare");

  const repeatedShare = repeated ?? 0.3;
  const batchShare = batch ?? 0;

  const validFields = new Set<string>(INTAKE_FIELDS);
  const inferredFields = inferred.filter((field) => validFields.has(field));
  const noteParts = [
    "Deterministic extractive fallback (no LLM generation).",
    `Explicit values parsed from the description: model ${model.apiModelId}, ${requests!.value} requests/month, ${inputTokens!.value} input tokens, ${outputTokens!.value} output tokens.`,
    repeatedExplicit || batchExplicit
      ? `Shares parsed where stated${repeatedExplicit ? ` (repeated prefix ${Math.round(repeated! * 100)}%)` : ""}${batchExplicit ? ` (batch ${Math.round(batch! * 100)}%)` : ""}.`
      : "No share percentages were stated.",
    inferredFields.length > 0
      ? `Inferred/defaulted for review: ${inferredFields.join(", ")}.`
      : "All share fields were stated explicitly.",
  ];
  const notes = noteParts.join(" ").slice(0, 400);
  if (inputTokens!.value + outputTokens!.value > model.effectiveContextTokens) {
    return { missingFundamentals: ["input + output tokens within model context"] };
  }

  const output: LlmIntakeOutput = {
    lines: [
      {
        segment: `${model.providerName} ${model.displayName} workload (extractive draft)`.slice(
          0,
          240,
        ),
        providerId: model.providerId,
        modelId: model.id,
        requestsPerMonth: requests!.value,
        inputTokensPerRequest: inputTokens!.value,
        outputTokensPerRequest: outputTokens!.value,
        taskType,
        qualityRequirement,
        repeatedPrefixShare: repeatedShare,
        batchEligibleShare: batchShare,
        inferredFields,
        notes,
      },
    ],
    warnings: [
      "Extractive fallback used deterministic parsing; no LLM text was generated or called for this draft.",
      "Only explicitly stated values were parsed; every inferred field is flagged for review.",
      "No cost calculation or provider recommendation was generated.",
    ],
  };
  return { output };
}

export type ExtractiveIntakeResult =
  { ok: true; output: LlmIntakeOutput } | { ok: false; missing: string[]; message: string };

function normaliseFieldName(field: string): string {
  return field.trim();
}

/**
 * Deterministically parse an explicit workload description into the same
 * strict intake output shape. Fails with an explicit insufficient-context
 * message when essential facts (model, requests, input/output tokens) are
 * not present; it never guesses those fundamentals.
 */
export function extractIntakeFromDescription(description: string): ExtractiveIntakeResult {
  const trimmed = description.trim();
  if (!trimmed) {
    return {
      ok: false,
      missing: ["description"],
      message:
        "I can't confidently extract a workload because the description is empty. Add the provider/model, monthly requests, and input/output tokens per request, or use the manual form.",
    };
  }
  const chunks = trimmed
    .split(/\n+/)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length >= 20);
  const lines: LlmIntakeOutput["lines"] = [];
  let anyMissingFundamentals: string[] = [];
  const segments = chunks.length > 1 ? chunks : [trimmed];
  for (const segment of segments) {
    const parsed = parseSegment(segment);
    if ("missingFundamentals" in parsed) {
      if (segments.length === 1) anyMissingFundamentals = parsed.missingFundamentals;
      continue;
    }
    lines.push(...parsed.output.lines);
    if (lines.length >= 8) break;
  }
  if (lines.length === 0 && segments.length > 1) {
    const parsed = parseSegment(trimmed);
    if ("missingFundamentals" in parsed) {
      anyMissingFundamentals = parsed.missingFundamentals;
    } else {
      lines.push(...parsed.output.lines);
    }
  }
  if (lines.length === 0) {
    const missing = [...new Set(anyMissingFundamentals.map(normaliseFieldName))];
    const missingText = missing.length > 0 ? missing.join(", ") : "specific workload details";
    return {
      ok: false,
      missing,
      message: `I can't confidently extract a workload draft because the description does not explicitly include: ${missingText}. Add those details or switch to the manual form. No values were invented.`,
    };
  }
  const output: LlmIntakeOutput = {
    lines,
    warnings: [
      "Extractive fallback used deterministic parsing; no LLM text was generated or called for this draft.",
      "Only explicitly stated values were parsed; inferred fields are flagged for review.",
      "No cost calculation or provider recommendation was generated.",
    ],
  };
  return { ok: true, output };
}

// Re-export limits for callers building tests around the fallback.
export const EXTRACTIVE_INTAKE_LIMITS = WORKLOAD_LIMITS;
