export const PROVIDER_IDS = [
  "openai",
  "anthropic",
  "google",
  "mistral",
  "deepseek",
  "together",
] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

export const TASK_TYPES = [
  "chat",
  "classification_extraction",
  "summarisation",
  "code_generation",
  "rag_qa",
  "agentic_multistep",
] as const;

export type TaskType = (typeof TASK_TYPES)[number];

export const QUALITY_REQUIREMENTS = [
  "must_stay_frontier",
  "good_enough",
  "cheapest_that_works",
] as const;

export type QualityRequirement = (typeof QUALITY_REQUIREMENTS)[number];

export type ModelTier = "flagship" | "mid" | "small";

export type PricingStatus = "verified" | "needs_review" | "unavailable";

export type CachePricing = {
  /** USD per 1M cached input tokens on a cache hit. */
  readUsdPerMillion: string;
  /** USD per 1M tokens written to cache, where the provider publishes it. */
  writeUsdPerMillion?: string;
  /** Cache mode as documented by the provider. */
  mode: "automatic" | "explicit" | "implicit";
  /** True when no write surcharge is documented (automatic/read-only caching). */
  noDocumentedWriteSurcharge: boolean;
};

export type BatchPricing = {
  inputUsdPerMillion: string;
  outputUsdPerMillion: string;
  cachedInputReadUsdPerMillion?: string;
  notes: string;
};

export type ModelPricing = {
  inputUsdPerMillion: string;
  outputUsdPerMillion: string;
  cache?: CachePricing;
  batch?: BatchPricing;
};

export type PricingSource = {
  providerId: ProviderId;
  providerName: string;
  pricingUrl: string;
  modelsUrl: string;
  docsUrl?: string;
  checkedDate: string;
};

export type CatalogueModel = {
  /** Internal stable id: `${providerId}:${apiModelId}`. */
  id: string;
  providerId: ProviderId;
  providerName: string;
  apiModelId: string;
  displayName: string;
  family: string;
  /** Default tier before task-specific adjustments. */
  baseTier: ModelTier;
  /** Task-specific tier matrix. */
  taskTiers: Record<TaskType, ModelTier>;
  /**
   * Effective token limit used for price eligibility. This is the tighter of
   * the context window and the published tiered-pricing threshold.
   */
  effectiveContextTokens: number;
  contextWindowTokens: number;
  pricing: ModelPricing;
  status: PricingStatus;
  pricingUrl: string;
  modelUrl: string;
  checkedDate: string;
  availabilityNote?: string;
  pricingNotes: string[];
  /** Public evidence used for tier placement (provider docs / benchmarks). */
  tierEvidence: string[];
};

export type PricingCatalogue = {
  version: string;
  checkedDate: string;
  models: readonly CatalogueModel[];
  sources: readonly PricingSource[];
};

export type ModelAlternative = {
  modelId: string;
  displayName: string;
  providerName: string;
  tier: ModelTier;
  estimatedMonthlyMicros: string;
  inputUsdPerMillion: string;
  outputUsdPerMillion: string;
  tradeoff: string;
  pricingUrl: string;
  checkedDate: string;
};

export type LeverKey = "downgrade" | "caching" | "batch" | "routing" | "committedCapacity";

export type LinePricingSource = {
  label: string;
  pricingUrl: string;
  checkedDate: string;
};

export type LeverSavingsMicros = {
  downgrade: bigint;
  caching: bigint;
  batch: bigint;
  routing: bigint;
  committedCapacity: bigint;
};

export type LeverExplanations = Record<LeverKey, string>;

export type LineScenario = {
  lineId: string;
  taskType: TaskType;
  qualityRequirement: QualityRequirement;
  currentModelId: string;
  currentModelName: string;
  recommendedModelId: string;
  recommendedModelName: string;
  recommendedModelTier: ModelTier;
  routingModelId: string | null;
  routingModelName: string | null;
  baselineMonthlyMicros: bigint;
  afterDowngradeMicros: bigint;
  afterCachingMicros: bigint;
  afterBatchMicros: bigint;
  afterRoutingMicros: bigint;
  afterCommittedMicros: bigint;
  optimizedMonthlyMicros: bigint;
  monthlySavingsMicros: bigint;
  annualSavingsMicros: bigint;
  savingsShareBps: bigint;
  leverSavingsMicros: LeverSavingsMicros;
  explanations: LeverExplanations;
  alternatives: ModelAlternative[];
  pricingSources: LinePricingSource[];
  assumptions: string[];
  warnings: string[];
};

export type GlobalLeverStage = {
  key: LeverKey;
  label: string;
  shortLabel: string;
  incrementalSavingsMicros: bigint;
  afterMonthlyMicros: bigint;
};

export type OptimizationResult = {
  pricingVersion: string;
  pricingCheckedDate: string;
  lines: LineScenario[];
  baselineMonthlyMicros: bigint;
  optimizedMonthlyMicros: bigint;
  monthlySavingsMicros: bigint;
  annualSavingsMicros: bigint;
  savingsPercent: number;
  leverStages: GlobalLeverStage[];
  leverSavingsMicros: LeverSavingsMicros;
  assumptions: string[];
  warnings: string[];
  savingsState: "high" | "low" | "moderate";
  sources: PricingSource[];
};
