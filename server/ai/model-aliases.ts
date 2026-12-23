import { PRICING_CATALOGUE } from "@/domain/pricing/catalogue";

const normaliseAliasKey = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, "");

const ALIAS_TO_ID = new Map<string, string>();
const ALIAS_VARIANTS = new Map<string, { alias: string; id: string }>();

function registerAlias(alias: string, id: string): void {
  const key = normaliseAliasKey(alias);
  if (!key) return;
  if (!ALIAS_TO_ID.has(key)) ALIAS_TO_ID.set(key, id);
  const clean = alias.trim().toLowerCase();
  if (clean.length >= 3 && !ALIAS_VARIANTS.has(clean)) {
    ALIAS_VARIANTS.set(clean, { alias: clean, id });
  }
}

for (const model of PRICING_CATALOGUE.models) {
  registerAlias(model.id, model.id);
  registerAlias(model.apiModelId, model.id);
  registerAlias(model.displayName, model.id);
  registerAlias(model.displayName.replace(/\s*\([^)]*\)\s*/g, ""), model.id);
}

// Common human-readable aliases. These only point at existing catalogue ids.
const COMMON_ALIASES: Array<[string, string]> = [
  ["gpt 6.3 astra", "openai:gpt-6.3-astra"],
  ["gpt-6.3-astra", "openai:gpt-6.3-astra"],
  ["astra", "openai:gpt-6.3-astra"],
  ["gpt 6.2 sol", "openai:gpt-6.2-sol"],
  ["sol", "openai:gpt-6.2-sol"],
  ["gpt 6 luna", "openai:gpt-6-luna"],
  ["gpt-6-luna", "openai:gpt-6-luna"],
  ["luna", "openai:gpt-6-luna"],
  ["claude opus 5.6", "anthropic:claude-opus-5.6"],
  ["opus 5.6", "anthropic:claude-opus-5.6"],
  ["opus", "anthropic:claude-opus-5.6"],
  ["claude sonnet 5.6", "anthropic:claude-sonnet-5.6"],
  ["sonnet 5.6", "anthropic:claude-sonnet-5.6"],
  ["sonnet", "anthropic:claude-sonnet-5.6"],
  ["claude haiku 5.5", "anthropic:claude-haiku-5.5"],
  ["haiku 5.5", "anthropic:claude-haiku-5.5"],
  ["haiku", "anthropic:claude-haiku-5.5"],
  ["gemini 4 carbon", "google:gemini-4-carbon"],
  ["gemini carbon", "google:gemini-4-carbon"],
  ["gemini 4 neon", "google:gemini-4-neon"],
  ["gemini neon", "google:gemini-4-neon"],
  ["gemini 4 helium", "google:gemini-helium"],
  ["gemini-4-helium", "google:gemini-helium"],
  ["gemini helium", "google:gemini-helium"],
  ["helium", "google:gemini-helium"],
  ["gemini 3.5 flash lite", "google:gemini-3.5-flash-lite"],
  ["gemini flash lite", "google:gemini-3.5-flash-lite"],
  ["flash-lite", "google:gemini-3.5-flash-lite"],
  ["mistral large 4", "mistral:mistral-large-4-0"],
  ["mistral large", "mistral:mistral-large-4-0"],
  ["mistral small 4", "mistral:mistral-small-4-0-26-03"],
  ["mistral small", "mistral:mistral-small-4-0-26-03"],
  ["mistral 5 nano", "mistral:mistral-5-nano"],
  ["mistral nano", "mistral:mistral-5-nano"],
  ["deepseek v4 pro", "deepseek:deepseek-v4-pro"],
  ["deepseek pro", "deepseek:deepseek-v4-pro"],
  ["deepseek v4.1 flash", "deepseek:deepseek-flash"],
  ["deepseek flash", "deepseek:deepseek-flash"],
  ["glm 5.3", "together:zai-org/GLM-5.3"],
  ["glm-5.3", "together:zai-org/GLM-5.3"],
  ["minimax m3.1 flash", "together:MiniMaxAI/MiniMax-M3.1-Flash"],
  ["minimax m3 1 flash", "together:MiniMaxAI/MiniMax-M3.1-Flash"],
  ["glm 5.3 flash", "together:zai-org/GLM-5.3-Flash"],
  ["glm-5.3-flash", "together:zai-org/GLM-5.3-Flash"],
];
for (const [alias, id] of COMMON_ALIASES) registerAlias(alias, id);

/** Resolve a model alias to a supported catalogue id, or null. */
export function normalizeModelAlias(alias: string): string | null {
  const exact = ALIAS_TO_ID.get(normaliseAliasKey(alias));
  if (exact) return exact;
  // Last attempt: provider-prefixed api id forms such as "openai/gpt-6.2-sol".
  const withoutProvider = alias.includes("/") ? alias.split("/").slice(1).join("/") : alias;
  return ALIAS_TO_ID.get(normaliseAliasKey(withoutProvider)) ?? null;
}

export type ModelMention = {
  id: string;
  alias: string;
  index: number;
  length: number;
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function aliasToPattern(alias: string): string {
  return alias
    .split(/[\s-]+/)
    .filter(Boolean)
    .map(escapeRegex)
    .join("[\\s-]+");
}

const MENTION_PATTERNS = [...ALIAS_VARIANTS.values()]
  .sort((a, b) => b.alias.length - a.alias.length)
  .map((entry) => ({
    ...entry,
    regex: new RegExp(`(?:^|[^a-z0-9])(${aliasToPattern(entry.alias)})(?=$|[^a-z0-9])`, "gi"),
  }));

/** Find supported model mentions in free text, ordered by position. */
export function findModelMentions(text: string): ModelMention[] {
  const mentions: ModelMention[] = [];
  for (const entry of MENTION_PATTERNS) {
    entry.regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = entry.regex.exec(text)) !== null) {
      const matched = match[1] ?? "";
      const startOffset = match[0].length - match[0].trimStart().length;
      const index = match.index + startOffset;
      const end = index + matched.length;
      const overlaps = mentions.some(
        (existing) => index < existing.index + existing.length && end > existing.index,
      );
      if (!overlaps) {
        mentions.push({ id: entry.id, alias: matched, index, length: matched.length });
      }
      if (matched.length === 0) entry.regex.lastIndex += 1;
    }
  }
  return mentions.sort((a, b) => a.index - b.index || b.length - a.length);
}
