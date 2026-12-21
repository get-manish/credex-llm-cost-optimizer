import { buildTaskTiers } from "@/domain/tiers/model-tiers";
import type {
  CatalogueModel,
  PricingCatalogue,
  PricingSource,
  ProviderId,
  TaskType,
} from "@/domain/pricing/types";

export const PRICING_CHECKED_DATE = "2026-12-22";
export const PRICING_VERSION = "2026-12-22.1";

const OPENAI_PRICING = "https://developers.openai.com/api/docs/pricing";
const OPENAI_MODELS = "https://developers.openai.com/api/docs/models";
const ANTHROPIC_PRICING = "https://platform.claude.com/docs/en/about-claude/pricing";
const ANTHROPIC_MODELS = "https://platform.claude.com/docs/en/about-claude/models/overview";
const GOOGLE_PRICING = "https://ai.google.dev/gemini-api/docs/pricing";
const GOOGLE_MODELS = "https://ai.google.dev/gemini-api/docs/models";
const MISTRAL_PRICING = "https://docs.mistral.ai/inference/pricing";
const MISTRAL_MODELS = "https://docs.mistral.ai/models";
const MISTRAL_CACHING = "https://docs.mistral.ai/inference/conversations/advanced/prompt-caching";
const MISTRAL_BATCH = "https://docs.mistral.ai/inference/batch-processing";
const DEEPSEEK_PRICING = "https://api-docs.deepseek.com/quick_start/pricing";
const DEEPSEEK_DOCS = "https://api-docs.deepseek.com/";
const TOGETHER_PRICING = "https://www.together.ai/pricing";
const TOGETHER_MODELS = "https://docs.together.ai/docs/serverless-models";
const AA_LEADERBOARD = "https://artificialanalysis.ai/leaderboards/models";

const OPENAI_MODEL_URL = OPENAI_MODELS;
const ANTHROPIC_MODEL_URL = ANTHROPIC_MODELS;
const GOOGLE_MODEL_BASE = "https://ai.google.dev/gemini-api/docs/models/";

function model(
  input: Omit<CatalogueModel, "checkedDate" | "status"> & { status?: CatalogueModel["status"] },
): CatalogueModel {
  return {
    checkedDate: PRICING_CHECKED_DATE,
    status: input.status ?? "verified",
    ...input,
  };
}

const MODELS: CatalogueModel[] = [
  // ---------------------------------------------------------------------------
  // OpenAI — short-context standard rates (<= 272k input tokens)
  // ---------------------------------------------------------------------------
  model({
    id: "openai:gpt-6.3-astra",
    providerId: "openai",
    providerName: "OpenAI",
    apiModelId: "gpt-6.3-astra",
    displayName: "GPT-6.3 Astra",
    family: "GPT-6.3",
    baseTier: "flagship",
    taskTiers: buildTaskTiers("flagship"),
    effectiveContextTokens: 272_000,
    contextWindowTokens: 272_000,
    pricing: {
      inputUsdPerMillion: "8.00",
      outputUsdPerMillion: "40.00",
      cache: {
        readUsdPerMillion: "0.40",
        writeUsdPerMillion: "10.00",
        mode: "explicit",
        noDocumentedWriteSurcharge: false,
      },
      batch: {
        inputUsdPerMillion: "4.00",
        outputUsdPerMillion: "20.00",
        cachedInputReadUsdPerMillion: "0.20",
        notes: "Published Batch API rate (50% of standard).",
      },
    },
    pricingUrl: OPENAI_PRICING,
    modelUrl: OPENAI_MODEL_URL,
    pricingNotes: [
      "Standard short-context rates apply up to 272k input tokens; long-context rates are higher and are not modelled here.",
      "30-minute cache write rate is $10.00 / 1M tokens and cached read is $0.40 / 1M tokens.",
      "Batch rates are shown separately on the official pricing page.",
    ],
    tierEvidence: [
      `OpenAI pricing/docs: ${OPENAI_PRICING}`,
      `Artificial Analysis leaderboard places GPT-6.3 Astra among the highest-intelligence models: ${AA_LEADERBOARD}`,
    ],
  }),
  model({
    id: "openai:gpt-6.2-sol",
    providerId: "openai",
    providerName: "OpenAI",
    apiModelId: "gpt-6.2-sol",
    displayName: "GPT-6.2 Sol",
    family: "GPT-6.2",
    baseTier: "mid",
    taskTiers: buildTaskTiers("mid", { strongForCodeAndAgents: true }),
    effectiveContextTokens: 272_000,
    contextWindowTokens: 272_000,
    pricing: {
      inputUsdPerMillion: "2.00",
      outputUsdPerMillion: "10.00",
      cache: {
        readUsdPerMillion: "0.10",
        writeUsdPerMillion: "2.50",
        mode: "explicit",
        noDocumentedWriteSurcharge: false,
      },
      batch: {
        inputUsdPerMillion: "1.00",
        outputUsdPerMillion: "5.00",
        cachedInputReadUsdPerMillion: "0.05",
        notes: "Published Batch API rate (50% of standard).",
      },
    },
    pricingUrl: OPENAI_PRICING,
    modelUrl: OPENAI_MODEL_URL,
    pricingNotes: [
      "Standard short-context rates apply up to 272k input tokens; long-context rates are higher and are not modelled here.",
      "30-minute cache write rate is $2.50 / 1M tokens and cached read is $0.10 / 1M tokens.",
    ],
    tierEvidence: [
      `OpenAI pricing/docs: ${OPENAI_PRICING}`,
      `Mid-tier placement is based on list price position between Astra and Luna; coding/agentic promotion is analyst judgment. Public leaderboard: ${AA_LEADERBOARD}`,
    ],
  }),
  model({
    id: "openai:gpt-6-luna",
    providerId: "openai",
    providerName: "OpenAI",
    apiModelId: "gpt-6-luna",
    displayName: "GPT-6 Luna",
    family: "GPT-6",
    baseTier: "small",
    taskTiers: buildTaskTiers("small"),
    effectiveContextTokens: 272_000,
    contextWindowTokens: 272_000,
    pricing: {
      inputUsdPerMillion: "0.10",
      outputUsdPerMillion: "0.50",
      cache: {
        readUsdPerMillion: "0.01",
        writeUsdPerMillion: "0.125",
        mode: "explicit",
        noDocumentedWriteSurcharge: false,
      },
      batch: {
        inputUsdPerMillion: "0.05",
        outputUsdPerMillion: "0.25",
        cachedInputReadUsdPerMillion: "0.005",
        notes: "Published Batch API rate (50% of standard).",
      },
    },
    pricingUrl: OPENAI_PRICING,
    modelUrl: OPENAI_MODEL_URL,
    pricingNotes: [
      "Standard short-context rates apply up to 272k input tokens; long-context rates are higher and are not modelled here.",
      "30-minute cache write rate is $0.125 / 1M tokens and cached read is $0.01 / 1M tokens.",
    ],
    tierEvidence: [
      `OpenAI pricing/docs: ${OPENAI_PRICING}`,
      `Lowest-priced OpenAI model listed on the pricing page; labeled small for cost-sensitive tasks. Public leaderboard: ${AA_LEADERBOARD}`,
    ],
  }),

  // ---------------------------------------------------------------------------
  // Anthropic
  // ---------------------------------------------------------------------------
  model({
    id: "anthropic:claude-opus-5.6",
    providerId: "anthropic",
    providerName: "Anthropic",
    apiModelId: "claude-opus-5.6",
    displayName: "Claude Opus 5.6",
    family: "Claude 5",
    baseTier: "flagship",
    taskTiers: buildTaskTiers("flagship"),
    effectiveContextTokens: 1_000_000,
    contextWindowTokens: 1_000_000,
    pricing: {
      inputUsdPerMillion: "4.00",
      outputUsdPerMillion: "20.00",
      cache: {
        readUsdPerMillion: "0.20",
        writeUsdPerMillion: "5.00",
        mode: "explicit",
        noDocumentedWriteSurcharge: false,
      },
      batch: {
        inputUsdPerMillion: "2.00",
        outputUsdPerMillion: "10.00",
        notes:
          "Published Batch API rate (50% of standard). Batch cached-input rate not listed; not assumed.",
      },
    },
    pricingUrl: ANTHROPIC_PRICING,
    modelUrl: ANTHROPIC_MODEL_URL,
    pricingNotes: [
      "5-minute cache write is priced at $5.00 / 1M tokens; cache read at $0.20 / 1M tokens.",
      "1M-token context per the official pricing/model page.",
    ],
    tierEvidence: [
      `Anthropic pricing: ${ANTHROPIC_PRICING}`,
      `Artificial Analysis leaderboard lists Claude Opus 5.6 (max/xhigh) as highest intelligence: ${AA_LEADERBOARD}`,
    ],
  }),
  model({
    id: "anthropic:claude-sonnet-5.6",
    providerId: "anthropic",
    providerName: "Anthropic",
    apiModelId: "claude-sonnet-5.6",
    displayName: "Claude Sonnet 5.6",
    family: "Claude 5",
    baseTier: "mid",
    taskTiers: buildTaskTiers("mid", { strongForCodeAndAgents: true }),
    effectiveContextTokens: 1_000_000,
    contextWindowTokens: 1_000_000,
    pricing: {
      inputUsdPerMillion: "2.00",
      outputUsdPerMillion: "10.00",
      cache: {
        readUsdPerMillion: "0.10",
        writeUsdPerMillion: "2.50",
        mode: "explicit",
        noDocumentedWriteSurcharge: false,
      },
      batch: {
        inputUsdPerMillion: "1.00",
        outputUsdPerMillion: "5.00",
        notes:
          "Published Batch API rate (50% of standard). Batch cached-input rate not listed; not assumed.",
      },
    },
    pricingUrl: ANTHROPIC_PRICING,
    modelUrl: ANTHROPIC_MODEL_URL,
    pricingNotes: [
      "5-minute cache write is priced at $2.50 / 1M tokens; cache read at $0.10 / 1M tokens.",
      "1M-token context per the official pricing/model page.",
    ],
    tierEvidence: [
      `Anthropic pricing: ${ANTHROPIC_PRICING}`,
      `Mid-tier placement reflects list price/position below Opus; coding/agentic promotion is analyst judgment. Public leaderboard: ${AA_LEADERBOARD}`,
    ],
  }),
  model({
    id: "anthropic:claude-haiku-5.5",
    providerId: "anthropic",
    providerName: "Anthropic",
    apiModelId: "claude-haiku-5.5",
    displayName: "Claude Haiku 5.5",
    family: "Claude 5",
    baseTier: "small",
    taskTiers: buildTaskTiers("small"),
    effectiveContextTokens: 100_000,
    contextWindowTokens: 100_000,
    pricing: {
      inputUsdPerMillion: "0.10",
      outputUsdPerMillion: "0.50",
      cache: {
        readUsdPerMillion: "0.01",
        writeUsdPerMillion: "0.125",
        mode: "explicit",
        noDocumentedWriteSurcharge: false,
      },
      batch: {
        inputUsdPerMillion: "0.05",
        outputUsdPerMillion: "0.25",
        notes:
          "Published Batch API rate (50% of standard). Batch cached-input rate not listed; not assumed.",
      },
    },
    pricingUrl: ANTHROPIC_PRICING,
    modelUrl: ANTHROPIC_MODEL_URL,
    pricingNotes: [
      "Rates apply to prompts of up to 100k input tokens on the official pricing page; 100k is used as the effective pricing context limit.",
      "5-minute cache write is priced at $0.125 / 1M tokens; cache read at $0.01 / 1M tokens.",
    ],
    tierEvidence: [
      `Anthropic pricing: ${ANTHROPIC_PRICING}`,
      `Lowest-priced Anthropic model listed on the pricing page; small-tier placement. Public leaderboard: ${AA_LEADERBOARD}`,
    ],
  }),

  // ---------------------------------------------------------------------------
  // Google Gemini — implicit caching only for Gemini 4; no write price shown
  // ---------------------------------------------------------------------------
  model({
    id: "google:gemini-4-carbon",
    providerId: "google",
    providerName: "Google Gemini",
    apiModelId: "gemini-4-carbon",
    displayName: "Gemini 4 Carbon",
    family: "Gemini 4",
    baseTier: "flagship",
    taskTiers: buildTaskTiers("flagship"),
    effectiveContextTokens: 1_048_576,
    contextWindowTokens: 1_048_576,
    pricing: {
      inputUsdPerMillion: "4.00",
      outputUsdPerMillion: "20.00",
      cache: {
        readUsdPerMillion: "0.20",
        mode: "implicit",
        noDocumentedWriteSurcharge: true,
      },
      batch: {
        inputUsdPerMillion: "2.00",
        outputUsdPerMillion: "10.00",
        cachedInputReadUsdPerMillion: "0.10",
        notes: "Published Batch rate (50% of standard).",
      },
    },
    pricingUrl: GOOGLE_PRICING,
    modelUrl: `${GOOGLE_MODEL_BASE}gemini-4-carbon`,
    pricingNotes: [
      "Context caching price is $0.20 / 1M tokens, implicit caching only; explicit caching is not supported.",
      "Google states upcoming caching/pricing changes for Jan 12, 2027; re-check before that date.",
      "1M context window.",
    ],
    tierEvidence: [
      `Google model docs describe Carbon as the strongest reasoning model: ${GOOGLE_MODELS}`,
      `Google pricing: ${GOOGLE_PRICING}; public leaderboard: ${AA_LEADERBOARD}`,
    ],
  }),
  model({
    id: "google:gemini-4-neon",
    providerId: "google",
    providerName: "Google Gemini",
    apiModelId: "gemini-4-neon",
    displayName: "Gemini 4 Neon",
    family: "Gemini 4",
    baseTier: "mid",
    taskTiers: buildTaskTiers("mid", { strongForCodeAndAgents: true }),
    effectiveContextTokens: 1_048_576,
    contextWindowTokens: 1_048_576,
    pricing: {
      inputUsdPerMillion: "3.00",
      outputUsdPerMillion: "15.00",
      cache: {
        readUsdPerMillion: "0.15",
        mode: "implicit",
        noDocumentedWriteSurcharge: true,
      },
      batch: {
        inputUsdPerMillion: "1.50",
        outputUsdPerMillion: "7.50",
        cachedInputReadUsdPerMillion: "0.075",
        notes: "Published Batch rate (50% of standard).",
      },
    },
    pricingUrl: GOOGLE_PRICING,
    modelUrl: `${GOOGLE_MODEL_BASE}gemini-4-neon`,
    pricingNotes: [
      "Context caching price is $0.15 / 1M tokens, implicit caching only.",
      "Google states upcoming caching/pricing changes for Jan 12, 2027; re-check before that date.",
      "1M context window.",
    ],
    tierEvidence: [
      `Google model docs describe Neon as frontier-level, fast: ${GOOGLE_MODELS}`,
      `Placed mid-tier because Carbon is positioned as the strongest reasoning tier; coding/agentic promotion is analyst judgment. Pricing: ${GOOGLE_PRICING}`,
    ],
  }),
  model({
    id: "google:gemini-helium",
    providerId: "google",
    providerName: "Google Gemini",
    apiModelId: "gemini-helium",
    displayName: "Gemini Helium",
    family: "Gemini 4",
    baseTier: "mid",
    taskTiers: buildTaskTiers("mid"),
    effectiveContextTokens: 1_048_576,
    contextWindowTokens: 1_048_576,
    pricing: {
      inputUsdPerMillion: "1.50",
      outputUsdPerMillion: "7.50",
      cache: {
        readUsdPerMillion: "0.075",
        mode: "implicit",
        noDocumentedWriteSurcharge: true,
      },
      batch: {
        inputUsdPerMillion: "0.75",
        outputUsdPerMillion: "3.75",
        cachedInputReadUsdPerMillion: "0.0375",
        notes: "Published Batch rate (50% of standard).",
      },
    },
    pricingUrl: GOOGLE_PRICING,
    modelUrl: `${GOOGLE_MODEL_BASE}gemini-helium`,
    pricingNotes: [
      "Context caching price is $0.075 / 1M tokens, implicit caching only.",
      "Google states upcoming caching/pricing changes for Jan 12, 2027; re-check before that date.",
      "1M context window. Free tier available for Gemini Helium on the checked pricing page.",
    ],
    tierEvidence: [
      `Google pricing places Helium below Neon and Carbon: ${GOOGLE_PRICING}`,
      `Mid-tier placement is an analyst judgment from provider positioning and price; public leaderboard: ${AA_LEADERBOARD}`,
    ],
  }),
  model({
    id: "google:gemini-3.5-flash-lite",
    providerId: "google",
    providerName: "Google Gemini",
    apiModelId: "gemini-3.5-flash-lite",
    displayName: "Gemini 3.5 Flash-Lite",
    family: "Gemini 3.5",
    baseTier: "small",
    taskTiers: buildTaskTiers("small"),
    effectiveContextTokens: 1_048_576,
    contextWindowTokens: 1_048_576,
    pricing: {
      inputUsdPerMillion: "0.30",
      outputUsdPerMillion: "2.50",
      // Explicit cache has a $1.00 / 1M tokens-hour storage fee. Duration is
      // unknown, so the engine does not claim caching savings for this model.
      batch: {
        inputUsdPerMillion: "0.15",
        outputUsdPerMillion: "1.25",
        notes:
          "Published Batch rate (50% of standard). Cached batch rate exists but includes storage fee not modelled.",
      },
    },
    pricingUrl: GOOGLE_PRICING,
    modelUrl: `${GOOGLE_MODEL_BASE}gemini-3.5-flash-lite`,
    pricingNotes: [
      "Context caching is $0.03 / 1M tokens plus $1.00 / 1M tokens per hour storage. Storage duration is unknown, so caching is treated as unavailable in the engine.",
      "1,048,576 input and 65,536 output tokens per official model page.",
    ],
    tierEvidence: [
      `Google model docs describe Flash-Lite as low-latency and cost-effective for high-volume tasks: ${GOOGLE_MODEL_BASE}gemini-3.5-flash-lite`,
      `Pricing: ${GOOGLE_PRICING}`,
    ],
  }),

  // ---------------------------------------------------------------------------
  // Mistral
  // ---------------------------------------------------------------------------
  model({
    id: "mistral:mistral-large-4-0",
    providerId: "mistral",
    providerName: "Mistral",
    apiModelId: "mistral-large-4-0",
    displayName: "Mistral Large 4",
    family: "Mistral Large",
    baseTier: "flagship",
    taskTiers: buildTaskTiers("flagship"),
    effectiveContextTokens: 1_000_000,
    contextWindowTokens: 1_000_000,
    pricing: {
      inputUsdPerMillion: "0.70",
      outputUsdPerMillion: "2.10",
      cache: {
        readUsdPerMillion: "0.07",
        mode: "explicit",
        noDocumentedWriteSurcharge: true,
      },
      batch: {
        inputUsdPerMillion: "0.35",
        outputUsdPerMillion: "1.05",
        notes:
          "Batch Processing page documents a 50% discount; no separate batch cache rate documented.",
      },
    },
    pricingUrl: MISTRAL_PRICING,
    modelUrl: "https://docs.mistral.ai/models/mistral-large-4-0",
    pricingNotes: [
      "Cached input is $0.07 / 1M tokens; documentation describes 10% input price with no documented write surcharge.",
      "Batch discount is 50% per Batch Processing docs.",
      "1M-token context; model page marks it GA.",
    ],
    tierEvidence: [
      `Mistral model page positions Mistral Large 4 as its open-weight flagship: https://docs.mistral.ai/models/mistral-large-4-0`,
      `Pricing: ${MISTRAL_PRICING}; caching: ${MISTRAL_CACHING}; public leaderboard: ${AA_LEADERBOARD}`,
    ],
  }),
  model({
    id: "mistral:mistral-small-4-0-26-03",
    providerId: "mistral",
    providerName: "Mistral",
    apiModelId: "mistral-small-4-0-26-03",
    displayName: "Mistral Small 4",
    family: "Mistral Small",
    baseTier: "mid",
    taskTiers: buildTaskTiers("mid"),
    effectiveContextTokens: 262_144,
    contextWindowTokens: 262_144,
    pricing: {
      inputUsdPerMillion: "0.15",
      outputUsdPerMillion: "0.60",
      // No cached-input price is listed for this model on the pricing page.
      batch: {
        inputUsdPerMillion: "0.075",
        outputUsdPerMillion: "0.30",
        notes: "Batch Processing page documents a 50% discount.",
      },
    },
    pricingUrl: MISTRAL_PRICING,
    modelUrl: "https://docs.mistral.ai/models/mistral-small-4-0-26-03",
    pricingNotes: [
      "No cached-input price is listed for this model, so prompt caching is treated as unavailable.",
      "Batch discount is 50% per Batch Processing docs.",
      "256K-token context; model page marks it GA under Apache 2.0.",
    ],
    tierEvidence: [
      `Mistral model docs position Small 4 as a hybrid instruct/reasoning MoE: https://docs.mistral.ai/models/mistral-small-4-0-26-03`,
      `Mid-tier placement follows provider family positioning and pricing: ${MISTRAL_PRICING}`,
    ],
  }),
  model({
    id: "mistral:mistral-5-nano",
    providerId: "mistral",
    providerName: "Mistral",
    apiModelId: "mistral-5-nano",
    displayName: "Mistral 5 Nano",
    family: "Mistral 5",
    baseTier: "small",
    taskTiers: buildTaskTiers("small"),
    effectiveContextTokens: 1_000_000,
    contextWindowTokens: 1_000_000,
    availabilityNote: "Public Preview per the official Mistral model page.",
    pricing: {
      inputUsdPerMillion: "0.105",
      outputUsdPerMillion: "0.30",
      cache: {
        readUsdPerMillion: "0.0125",
        mode: "explicit",
        noDocumentedWriteSurcharge: true,
      },
      batch: {
        inputUsdPerMillion: "0.0525",
        outputUsdPerMillion: "0.15",
        notes:
          "Batch Processing page documents a 50% discount; no separate batch cache rate documented.",
      },
    },
    pricingUrl: MISTRAL_PRICING,
    modelUrl: "https://docs.mistral.ai/models/mistral-5-nano",
    pricingNotes: [
      "Model page labels Mistral 5 Nano as Public Preview; availability can change.",
      "Cached input is $0.0125 / 1M tokens; batch is 50% off; 1M context.",
    ],
    tierEvidence: [
      `Mistral model docs describe Nano as built for high-volume, latency- and cost-sensitive workloads: https://docs.mistral.ai/models/mistral-5-nano`,
      `Pricing: ${MISTRAL_PRICING}; preview availability is called out in the UI and report.`,
    ],
  }),

  // ---------------------------------------------------------------------------
  // DeepSeek — peak rates used conservatively (off-peak is 50% lower)
  // ---------------------------------------------------------------------------
  model({
    id: "deepseek:deepseek-v4-pro",
    providerId: "deepseek",
    providerName: "DeepSeek",
    apiModelId: "deepseek-v4-pro",
    displayName: "DeepSeek V4 Pro",
    family: "DeepSeek V4",
    baseTier: "flagship",
    taskTiers: buildTaskTiers("flagship"),
    effectiveContextTokens: 1_000_000,
    contextWindowTokens: 1_000_000,
    pricing: {
      inputUsdPerMillion: "1.32",
      outputUsdPerMillion: "3.96",
      cache: {
        readUsdPerMillion: "0.044",
        mode: "automatic",
        noDocumentedWriteSurcharge: true,
      },
    },
    pricingUrl: DEEPSEEK_PRICING,
    modelUrl: DEEPSEEK_PRICING,
    pricingNotes: [
      "Peak rates used: $1.32 input, $0.044 cache hit, $3.96 output per 1M tokens. Off-peak rates are 50% lower and not assumed.",
      "No batch discount identified on the official pricing page.",
      "1M-token context; max output 384K.",
    ],
    tierEvidence: [
      `DeepSeek pricing page lists V4 Pro above Flash: ${DEEPSEEK_PRICING}`,
      `Flagship placement is based on provider model lineup; public leaderboard: ${AA_LEADERBOARD}`,
    ],
  }),
  model({
    id: "deepseek:deepseek-flash",
    providerId: "deepseek",
    providerName: "DeepSeek",
    apiModelId: "deepseek-flash",
    displayName: "DeepSeek V4.1 Flash",
    family: "DeepSeek V4",
    baseTier: "small",
    taskTiers: buildTaskTiers("small"),
    effectiveContextTokens: 1_000_000,
    contextWindowTokens: 1_000_000,
    pricing: {
      inputUsdPerMillion: "0.30",
      outputUsdPerMillion: "1.20",
      cache: {
        readUsdPerMillion: "0.006",
        mode: "automatic",
        noDocumentedWriteSurcharge: true,
      },
    },
    pricingUrl: DEEPSEEK_PRICING,
    modelUrl: DEEPSEEK_PRICING,
    pricingNotes: [
      "Peak rates used: $0.30 input, $0.006 cache hit, $1.20 output per 1M tokens. Off-peak rates are 50% lower and not assumed.",
      "Official page identifies the model as DeepSeek-V4.1-Flash-1214; no batch discount identified.",
      "1M-token context; max output 384K.",
    ],
    tierEvidence: [
      `DeepSeek pricing page lists Flash as the value tier: ${DEEPSEEK_PRICING}`,
      `Together serverless catalogue also lists this open-weight family: ${TOGETHER_MODELS}`,
    ],
  }),

  // ---------------------------------------------------------------------------
  // Together AI — hosted open-weight models, standard (not US-only) rates
  // ---------------------------------------------------------------------------
  model({
    id: "together:zai-org/GLM-5.3",
    providerId: "together",
    providerName: "Together AI",
    apiModelId: "zai-org/GLM-5.3",
    displayName: "GLM-5.3 (Together)",
    family: "GLM-5",
    baseTier: "flagship",
    taskTiers: buildTaskTiers("flagship"),
    effectiveContextTokens: 1_048_575,
    contextWindowTokens: 1_048_575,
    pricing: {
      inputUsdPerMillion: "1.26",
      outputUsdPerMillion: "3.96",
      cache: {
        readUsdPerMillion: "0.234",
        mode: "automatic",
        noDocumentedWriteSurcharge: true,
      },
    },
    pricingUrl: TOGETHER_PRICING,
    modelUrl: TOGETHER_MODELS,
    pricingNotes: [
      "Standard serverless rate from Together's model catalogue: $1.26 input, $0.234 cached input, $3.96 output per 1M tokens.",
      "US-only geo-pinned inference costs 25% more and is not assumed. No Together batch discount verified, so batch is unavailable.",
      "Context length 1,048,575 tokens.",
    ],
    tierEvidence: [
      `Together serverless catalogue lists GLM-5.3 as a frontier open-weight model: ${TOGETHER_MODELS}`,
      `Artificial Analysis model page notes GLM-5.3 is deprecated in favor of GLM-5.4; price/availability should be re-checked: https://artificialanalysis.ai/models/glm-5-3`,
    ],
  }),
  model({
    id: "together:MiniMaxAI/MiniMax-M3.1-Flash",
    providerId: "together",
    providerName: "Together AI",
    apiModelId: "MiniMaxAI/MiniMax-M3.1-Flash",
    displayName: "MiniMax M3.1 Flash (Together)",
    family: "MiniMax M3.1",
    baseTier: "mid",
    taskTiers: buildTaskTiers("mid"),
    effectiveContextTokens: 1_048_576,
    contextWindowTokens: 1_048_576,
    pricing: {
      inputUsdPerMillion: "0.15",
      outputUsdPerMillion: "0.60",
      cache: {
        readUsdPerMillion: "0.015",
        mode: "automatic",
        noDocumentedWriteSurcharge: true,
      },
    },
    pricingUrl: TOGETHER_PRICING,
    modelUrl: TOGETHER_MODELS,
    pricingNotes: [
      "Standard serverless rate: $0.15 input, $0.015 cached input, $0.60 output per 1M tokens.",
      "US-only geo-pinned rate is 25% more and is not assumed. No Together batch discount verified.",
      "Context length 1,048,576 tokens.",
    ],
    tierEvidence: [
      `Together serverless catalogue: ${TOGETHER_MODELS}`,
      `Mid-tier placement reflects capability/price position in Together's open-weight catalogue; public model analysis: https://artificialanalysis.ai/models/minimax-m3-1-flash`,
    ],
  }),
  model({
    id: "together:zai-org/GLM-5.3-Flash",
    providerId: "together",
    providerName: "Together AI",
    apiModelId: "zai-org/GLM-5.3-Flash",
    displayName: "GLM-5.3 Flash (Together)",
    family: "GLM-5",
    baseTier: "small",
    taskTiers: buildTaskTiers("small"),
    effectiveContextTokens: 1_048_575,
    contextWindowTokens: 1_048_575,
    pricing: {
      inputUsdPerMillion: "0.15",
      outputUsdPerMillion: "0.50",
      cache: {
        readUsdPerMillion: "0.03",
        mode: "automatic",
        noDocumentedWriteSurcharge: true,
      },
    },
    pricingUrl: TOGETHER_PRICING,
    modelUrl: TOGETHER_MODELS,
    pricingNotes: [
      "Standard serverless rate: $0.15 input, $0.03 cached input, $0.50 output per 1M tokens.",
      "US-only geo-pinned rate is 25% more and is not assumed. No Together batch discount verified.",
      "Context length 1,048,575 tokens.",
    ],
    tierEvidence: [
      `Together serverless catalogue lists GLM-5.3 Flash as the low-cost variant: ${TOGETHER_MODELS}`,
      `Small-tier placement reflects price and 'Flash' positioning; public leaderboard: ${AA_LEADERBOARD}`,
    ],
  }),
];

export const SOURCES: readonly PricingSource[] = [
  {
    providerId: "openai",
    providerName: "OpenAI",
    pricingUrl: OPENAI_PRICING,
    modelsUrl: OPENAI_MODELS,
    checkedDate: PRICING_CHECKED_DATE,
  },
  {
    providerId: "anthropic",
    providerName: "Anthropic",
    pricingUrl: ANTHROPIC_PRICING,
    modelsUrl: ANTHROPIC_MODELS,
    checkedDate: PRICING_CHECKED_DATE,
  },
  {
    providerId: "google",
    providerName: "Google Gemini",
    pricingUrl: GOOGLE_PRICING,
    modelsUrl: GOOGLE_MODELS,
    checkedDate: PRICING_CHECKED_DATE,
  },
  {
    providerId: "mistral",
    providerName: "Mistral",
    pricingUrl: MISTRAL_PRICING,
    modelsUrl: MISTRAL_MODELS,
    docsUrl: MISTRAL_BATCH,
    checkedDate: PRICING_CHECKED_DATE,
  },
  {
    providerId: "deepseek",
    providerName: "DeepSeek",
    pricingUrl: DEEPSEEK_PRICING,
    modelsUrl: DEEPSEEK_DOCS,
    checkedDate: PRICING_CHECKED_DATE,
  },
  {
    providerId: "together",
    providerName: "Together AI",
    pricingUrl: TOGETHER_PRICING,
    modelsUrl: TOGETHER_MODELS,
    checkedDate: PRICING_CHECKED_DATE,
  },
];

export const PRICING_CATALOGUE: PricingCatalogue = {
  version: PRICING_VERSION,
  checkedDate: PRICING_CHECKED_DATE,
  models: MODELS,
  sources: SOURCES,
};

export const CATALOGUE_BY_ID: ReadonlyMap<string, CatalogueModel> = new Map(
  MODELS.map((entry) => [entry.id, entry]),
);

export function getModel(modelId: string): CatalogueModel | undefined {
  return CATALOGUE_BY_ID.get(modelId);
}

export function getProviderModels(providerId: ProviderId): CatalogueModel[] {
  return MODELS.filter((entry) => entry.providerId === providerId);
}

export function getModelOrThrow(modelId: string): CatalogueModel {
  const found = CATALOGUE_BY_ID.get(modelId);
  if (!found) throw new Error(`Unknown model: ${modelId}`);
  return found;
}

/** Display tier for a model on a specific task. */
export function getTaskTier(modelId: string, task: TaskType) {
  const entry = getModelOrThrow(modelId);
  return entry.taskTiers[task];
}

/** Cheap lookup used by forms and tests. */
export function getModelsGroupedByProvider(): Array<{
  providerId: ProviderId;
  providerName: string;
  models: CatalogueModel[];
}> {
  const order: ProviderId[] = ["openai", "anthropic", "google", "mistral", "deepseek", "together"];
  return order.map((providerId) => {
    const models = getProviderModels(providerId);
    return {
      providerId,
      providerName: models[0]?.providerName ?? providerId,
      models,
    };
  });
}

export function validateModelForLine(modelId: string, providerId: ProviderId): string | null {
  const entry = getModel(modelId);
  if (!entry) return "Choose a model from the official-price catalogue.";
  if (entry.providerId !== providerId) return "Provider and model do not match.";
  return null;
}
