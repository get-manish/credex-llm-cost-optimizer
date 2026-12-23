import { WORKLOAD_LIMITS } from "@/domain/workload/schema";
import { parseWorkloadDescription, parsedDraftToIntakeResult } from "@/server/ai/workload-parser";
import type { IntakeResult } from "@/domain/intake/schema";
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

// Re-export limits for callers building tests around the fallback.
export const EXTRACTIVE_INTAKE_LIMITS = WORKLOAD_LIMITS;

/**
 * Local extractive intelligence entry point used by the intake route.
 * Always produces a reviewable draft for any non-empty description, leaving
 * unsupported fields empty instead of failing the whole request or inventing
 * values. Never calls an external API.
 */
export function extractLocalIntakeDraft(
  description: string,
  idFactory: () => string = () => "line-local-1",
): IntakeResult {
  const parsed = parseWorkloadDescription(description);
  return parsedDraftToIntakeResult(parsed, idFactory);
}
