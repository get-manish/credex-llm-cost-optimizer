import {
  BPS_DENOMINATOR,
  applyBps,
  formatUsd,
  picosToMicros,
  shareToBps,
  usdPerMillionToPicoPerToken,
  type Picos,
} from "@/domain/money";
import { DEFAULT_POLICY, type OptimizationPolicy } from "@/domain/engine/policy";
import { PRICING_CATALOGUE } from "@/domain/pricing/catalogue";
import {
  ALLOWED_TIERS_BY_REQUIREMENT,
  TIER_RANK,
  tierAllowedForQuality,
} from "@/domain/tiers/model-tiers";
import type {
  CatalogueModel,
  GlobalLeverStage,
  LeverExplanations,
  LeverKey,
  LeverSavingsMicros,
  LinePricingSource,
  LineScenario,
  ModelAlternative,
  ModelTier,
  OptimizationResult,
  PricingCatalogue,
  ProviderId,
} from "@/domain/pricing/types";
import type { WorkloadLine } from "@/domain/workload/schema";

const BPS = BPS_DENOMINATOR;

type RateSet = {
  input: Picos;
  output: Picos;
  cacheRead?: Picos;
};

function picoRate(price: string): Picos {
  return usdPerMillionToPicoPerToken(price);
}

function standardRates(model: CatalogueModel): RateSet {
  return {
    input: picoRate(model.pricing.inputUsdPerMillion),
    output: picoRate(model.pricing.outputUsdPerMillion),
    cacheRead: model.pricing.cache ? picoRate(model.pricing.cache.readUsdPerMillion) : undefined,
  };
}

function cacheWriteRate(model: CatalogueModel): Picos | undefined {
  const write = model.pricing.cache?.writeUsdPerMillion;
  return write ? picoRate(write) : undefined;
}

function batchRates(model: CatalogueModel): RateSet | undefined {
  const batch = model.pricing.batch;
  if (!batch) return undefined;
  return {
    input: picoRate(batch.inputUsdPerMillion),
    output: picoRate(batch.outputUsdPerMillion),
    cacheRead: batch.cachedInputReadUsdPerMillion
      ? picoRate(batch.cachedInputReadUsdPerMillion)
      : undefined,
  };
}

type LineTokens = {
  requests: bigint;
  inputPerRequest: bigint;
  outputPerRequest: bigint;
  inputTotal: bigint;
  outputTotal: bigint;
};

function lineTokens(line: WorkloadLine): LineTokens {
  const requests = BigInt(line.requestsPerMonth);
  const inputPerRequest = BigInt(line.inputTokensPerRequest);
  const outputPerRequest = BigInt(line.outputTokensPerRequest);
  return {
    requests,
    inputPerRequest,
    outputPerRequest,
    inputTotal: requests * inputPerRequest,
    outputTotal: requests * outputPerRequest,
  };
}

/**
 * Cost for the full workload under one rate set.
 *
 * Caching applies only to the repeated-prefix share of input tokens. If a
 * write rate is published, `cacheWriteBps` of prefix tokens pay the write rate
 * and the remaining prefix tokens pay the read rate. If no write surcharge is
 * documented, every cached prefix token pays the read rate. Caching is only
 * used when it lowers cost for the whole workload.
 */
function computeCostPico(
  tokens: LineTokens,
  prefixBps: bigint,
  rates: RateSet,
  options: { useCache: boolean; cacheWriteBps: bigint; writeRate?: Picos },
): Picos {
  const prefixTokens = (tokens.inputTotal * prefixBps) / BPS;
  const uncachedTokens = tokens.inputTotal - prefixTokens;
  const baseInputCost = tokens.inputTotal * rates.input;
  const baseCost = baseInputCost + tokens.outputTotal * rates.output;
  if (!options.useCache || !rates.cacheRead || prefixTokens === 0n) {
    return baseCost;
  }

  const cachedCostPerToken = rates.cacheRead;
  let prefixCost: Picos;
  if (options.writeRate && options.cacheWriteBps > 0n) {
    const writeTokens = (prefixTokens * options.cacheWriteBps) / BPS;
    const readTokens = prefixTokens - writeTokens;
    prefixCost = writeTokens * options.writeRate + readTokens * cachedCostPerToken;
  } else {
    prefixCost = prefixTokens * cachedCostPerToken;
  }

  // Never claim a caching saving unless cache economics are positive.
  if (prefixCost >= prefixTokens * rates.input) {
    return baseCost;
  }

  // uncachedTokens * input + prefixCost + output == baseCost - prefix*input + prefixCost
  return uncachedTokens * rates.input + prefixCost + tokens.outputTotal * rates.output;
}

/** Cost after model selection, before any caching/batch/routing/commitment. */
function listCostPico(model: CatalogueModel, tokens: LineTokens): Picos {
  const rates = standardRates(model);
  return computeCostPico(tokens, 0n, rates, {
    useCache: false,
    cacheWriteBps: 0n,
  });
}

/**
 * Cost with caching (where positive) and provider batch pricing applied only to
 * the eligible fraction. Used for the downgrade, caching and batch steps.
 */
function cachedAndBatchedCostPico(
  model: CatalogueModel,
  tokens: LineTokens,
  prefixBps: bigint,
  batchBps: bigint,
  cacheWriteBps: bigint,
): { cost: Picos; cachingApplied: boolean } {
  const standard = standardRates(model);
  const listCost = computeCostPico(tokens, prefixBps, standard, {
    useCache: false,
    cacheWriteBps,
  });
  const cachedStandard = computeCostPico(tokens, prefixBps, standard, {
    useCache: true,
    cacheWriteBps,
    writeRate: cacheWriteRate(model),
  });
  const cachingApplied = cachedStandard < listCost;
  const afterCaching = cachingApplied ? cachedStandard : listCost;

  const batch = batchRates(model);
  if (!batch || batchBps === 0n || tokens.requests === 0n) {
    return { cost: afterCaching, cachingApplied };
  }

  const batchCacheRead = batch.cacheRead;
  const batchCost = computeCostPico(
    tokens,
    prefixBps,
    { input: batch.input, output: batch.output, cacheRead: batchCacheRead },
    {
      useCache: cachingApplied,
      cacheWriteBps,
      writeRate: cacheWriteRate(model),
    },
  );

  const blended = applyBps(afterCaching, BPS - batchBps) + applyBps(batchCost, batchBps);
  return { cost: blended < afterCaching ? blended : afterCaching, cachingApplied };
}

function isModelEligible(model: CatalogueModel, line: WorkloadLine): boolean {
  const totalTokens = line.inputTokensPerRequest + line.outputTokensPerRequest;
  if (totalTokens > model.effectiveContextTokens) return false;
  const tier = model.taskTiers[line.taskType];
  return tierAllowedForQuality(tier, line.qualityRequirement);
}

function cheapestEligibleModel(
  models: readonly CatalogueModel[],
  line: WorkloadLine,
  tokens: LineTokens,
  requirement = line.qualityRequirement,
): { model: CatalogueModel; cost: Picos } | null {
  const candidates = models
    .filter((model) => {
      const totalTokens = line.inputTokensPerRequest + line.outputTokensPerRequest;
      if (totalTokens > model.effectiveContextTokens) return false;
      return tierAllowedForQuality(model.taskTiers[line.taskType], requirement);
    })
    .map((model) => ({ model, cost: listCostPico(model, tokens) }));

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (a.cost !== b.cost) return a.cost < b.cost ? -1 : 1;
    // Tie: prefer the current model so an equal-price switch is not spurious.
    const aCurrent = a.model.id === line.modelId;
    const bCurrent = b.model.id === line.modelId;
    if (aCurrent !== bCurrent) return aCurrent ? -1 : 1;
    return a.model.id.localeCompare(b.model.id);
  });
  return candidates[0];
}

function describeTier(tier: ModelTier): string {
  if (tier === "flagship") return "flagship";
  if (tier === "mid") return "mid-tier";
  return "small";
}

function buildAlternatives(params: {
  models: readonly CatalogueModel[];
  line: WorkloadLine;
  tokens: LineTokens;
  recommended: CatalogueModel;
  prefixBps: bigint;
  batchBps: bigint;
  cacheWriteBps: bigint;
  recommendedCostAfterCacheBatch: Picos;
}): ModelAlternative[] {
  const { models, line, tokens, recommended, prefixBps, batchBps, cacheWriteBps } = params;
  const recommendedTier = recommended.taskTiers[line.taskType];
  const pool = new Map<string, CatalogueModel>();
  for (const model of models) {
    if (isModelEligible(model, line) || model.id === line.modelId) {
      if (model.id !== recommended.id) pool.set(model.id, model);
    }
  }
  const scored = Array.from(pool.values()).map((model) => ({
    model,
    cost: cachedAndBatchedCostPico(model, tokens, prefixBps, batchBps, cacheWriteBps).cost,
  }));
  scored.sort((a, b) => {
    if (a.cost !== b.cost) return a.cost < b.cost ? -1 : 1;
    return a.model.id.localeCompare(b.model.id);
  });

  return scored.slice(0, 3).map(({ model, cost }) => {
    const tier = model.taskTiers[line.taskType];
    let tradeoff: string;
    if (TIER_RANK[tier] < TIER_RANK[recommendedTier]) {
      tradeoff = `Lower task tier (${describeTier(tier)} vs ${describeTier(recommendedTier)}); validate quality before switching.`;
    } else if (TIER_RANK[tier] > TIER_RANK[recommendedTier]) {
      tradeoff = `Higher task tier (${describeTier(tier)} vs ${describeTier(recommendedTier)}); costs more in this scenario.`;
    } else if (cost > params.recommendedCostAfterCacheBatch) {
      tradeoff = `Same task tier; higher estimated monthly spend after caching and batch.`;
    } else {
      tradeoff = `Same task tier; comparable or lower estimated spend after caching and batch.`;
    }
    return {
      modelId: model.id,
      displayName: model.displayName,
      providerName: model.providerName,
      tier,
      estimatedMonthlyMicros: picosToMicros(cost).toString(),
      inputUsdPerMillion: model.pricing.inputUsdPerMillion,
      outputUsdPerMillion: model.pricing.outputUsdPerMillion,
      tradeoff,
      pricingUrl: model.pricingUrl,
      checkedDate: model.checkedDate,
    };
  });
}

function emptyLeverSavings(): LeverSavingsMicros {
  return {
    downgrade: 0n,
    caching: 0n,
    batch: 0n,
    routing: 0n,
    committedCapacity: 0n,
  };
}

function sameOrPositive(value: bigint): bigint {
  return value > 0n ? value : 0n;
}

export function calculateLineScenario(
  line: WorkloadLine,
  catalogue: PricingCatalogue = PRICING_CATALOGUE,
  policy: OptimizationPolicy = DEFAULT_POLICY,
): LineScenario {
  const models = catalogue.models;
  const modelMap = new Map(models.map((m) => [m.id, m]));
  const current = modelMap.get(line.modelId);
  if (!current) throw new Error(`Unknown model: ${line.modelId}`);
  if (current.providerId !== line.providerId) {
    throw new Error(`Model ${line.modelId} does not belong to provider ${line.providerId}.`);
  }
  const totalTokens = line.inputTokensPerRequest + line.outputTokensPerRequest;
  if (totalTokens > current.effectiveContextTokens) {
    throw new Error(
      `${current.displayName} supports up to ${current.effectiveContextTokens.toLocaleString("en-US")} priced tokens per request; reduce input/output tokens or choose another model.`,
    );
  }

  const tokens = lineTokens(line);
  const prefixBps = shareToBps(line.repeatedPrefixShare);
  const batchBps = shareToBps(line.batchEligibleShare);
  const writeShareBps = shareToBps(policy.cacheWriteShare);
  const routingShareBps = shareToBps(policy.routingEasyShare);
  const committedDiscountBps = shareToBps(policy.committedCapacityDiscount);
  const committedEligibleBps = shareToBps(policy.committedCapacityEligibleShare);

  const warnings: string[] = [];
  const assumptions: string[] = [];

  // 1. Baseline on the user's current model.
  const baselinePico = listCostPico(current, tokens);

  // 2. Eligible model downgrade. Never recommend a more expensive model.
  const cheapest = cheapestEligibleModel(models, line, tokens);
  let recommended: CatalogueModel = current;
  let downgradePico = baselinePico;
  let downgradeReason: string;
  const currentTier = current.taskTiers[line.taskType];

  if (!cheapest) {
    downgradeReason = `No catalogue model meets the ${describeTier(currentTier)}-tier eligibility and context limits for this task; retained ${current.displayName}.`;
    warnings.push(downgradeReason);
  } else if (cheapest.cost >= baselinePico) {
    recommended = current;
    downgradePico = baselinePico;
    if (!tierAllowedForQuality(currentTier, line.qualityRequirement)) {
      downgradeReason = `Retained ${current.displayName} because it is already cheaper than models meeting the "${line.qualityRequirement}" tier requirement; no cost-increasing swap is recommended.`;
      warnings.push(
        `${current.displayName} is ${describeTier(currentTier)} for ${line.taskType}, below the selected "${line.qualityRequirement}" requirement. We kept it to avoid recommending a price increase.`,
      );
    } else {
      downgradeReason = `${current.displayName} is already the cheapest eligible model for ${line.taskType} at the "${line.qualityRequirement}" requirement.`;
    }
  } else {
    recommended = cheapest.model;
    downgradePico = cheapest.cost;
    const recTier = recommended.taskTiers[line.taskType];
    downgradeReason =
      recommended.id === current.id
        ? `${current.displayName} is already the cheapest eligible model for ${line.taskType}.`
        : `Selected ${recommended.displayName} (${describeTier(recTier)} for ${line.taskType}) instead of ${current.displayName}; this is the lowest list-price model eligible for "${line.qualityRequirement}".`;
  }

  if (recommended.availabilityNote) {
    warnings.push(`${recommended.displayName}: ${recommended.availabilityNote}`);
  }

  // 3. Caching on the selected model only, using provider rates.
  const selected = recommended;
  const selectedStandard = standardRates(selected);
  const cachedStandardPico = computeCostPico(tokens, prefixBps, selectedStandard, {
    useCache: true,
    cacheWriteBps: writeShareBps,
    writeRate: cacheWriteRate(selected),
  });
  const cachingApplied = prefixBps > 0n && cachedStandardPico < downgradePico;
  const afterCachingPico = cachingApplied ? cachedStandardPico : downgradePico;
  let cachingReason: string;
  if (prefixBps === 0n) {
    cachingReason = "No repeated-prefix share entered, so no caching saving is claimed.";
  } else if (!selected.pricing.cache) {
    cachingReason =
      selected.id === "google:gemini-3.5-flash-lite"
        ? "Gemini 3.5 Flash-Lite caching includes an hourly storage fee that is not modelled; no caching saving is claimed."
        : "No official cached-input price is listed for the selected model; no caching saving is claimed.";
  } else if (!cachingApplied) {
    cachingReason =
      "Published cache write/read rates do not lower cost at the assumed hit rate; no caching saving is claimed.";
  } else if (selected.pricing.cache.writeUsdPerMillion) {
    cachingReason = `Applied ${Math.round((1 - policy.cacheWriteShare) * 100)}% cache reads and ${Math.round(policy.cacheWriteShare * 100)}% cache writes to the ${Math.round(line.repeatedPrefixShare * 100)}% repeated prefix using ${selected.displayName}'s published rates.`;
  } else {
    cachingReason = `Applied ${selected.displayName}'s published cached-input rate to the ${Math.round(line.repeatedPrefixShare * 100)}% repeated prefix; no cache-write surcharge is documented.`;
  }

  // 4. Batch on the eligible fraction, with provider-specific batch prices.
  const afterCachingModel = cachedAndBatchedCostPico(
    selected,
    tokens,
    prefixBps,
    batchBps,
    writeShareBps,
  );
  const afterBatchPico = afterCachingModel.cost;
  let batchReason: string;
  if (batchBps === 0n) {
    batchReason = "No batch-eligible share entered, so no batch saving is claimed.";
  } else if (!selected.pricing.batch) {
    batchReason = `No official batch rate is modelled for ${selected.displayName}; no batch saving is claimed.`;
  } else if (afterBatchPico >= afterCachingPico) {
    batchReason =
      "The published batch rate does not lower cost for the eligible share; no batch saving is claimed.";
  } else {
    batchReason = `Applied ${selected.displayName}'s published batch rates to the ${Math.round(line.batchEligibleShare * 100)}% of requests marked eligible (results may take up to the provider's batch turnaround).`;
  }

  // 5. Routing split. Disabled for must_stay_frontier and when no cheaper
  // easy-request model exists after the previous levers.
  let routingModel: CatalogueModel | null = null;
  let afterRoutingPico = afterBatchPico;
  let routingReason: string;
  if (line.qualityRequirement === "must_stay_frontier") {
    routingReason =
      "Routing is disabled because this line must stay frontier; all traffic remains on the flagship model.";
  } else if (routingShareBps === 0n) {
    routingReason = "Routing share is set to 0%, so no routing saving is claimed.";
  } else {
    const easy = cheapestEligibleModel(models, line, tokens, "cheapest_that_works");
    if (!easy || easy.model.id === selected.id) {
      routingReason = `${selected.displayName} is already the cheapest capable model, so splitting easy traffic would not lower cost.`;
    } else {
      const easyScenario = cachedAndBatchedCostPico(
        easy.model,
        tokens,
        prefixBps,
        batchBps,
        writeShareBps,
      );
      if (easyScenario.cost >= afterBatchPico) {
        routingReason = `Routing ${Math.round(policy.routingEasyShare * 100)}% of requests to ${easy.model.displayName} would not lower cost after caching and batch; no routing saving is claimed.`;
      } else {
        // Incremental routing saving: only the easy segment's model delta.
        const segmentDelta = afterBatchPico - easyScenario.cost;
        const routingSavingPico = applyBps(segmentDelta, routingShareBps);
        afterRoutingPico = afterBatchPico - routingSavingPico;
        routingModel = easy.model;
        routingReason = `Assumed ${Math.round(policy.routingEasyShare * 100)}% of requests are simple enough for ${easy.model.displayName} (small-tier routing) and ${Math.round((1 - policy.routingEasyShare) * 100)}% stay on ${selected.displayName}; the easy share is only counted once.`;
      }
    }
  }

  // 6. Committed-capacity assumption, applied to remaining eligible spend.
  const committedSavingPico = applyBps(
    applyBps(afterRoutingPico, committedDiscountBps),
    committedEligibleBps,
  );
  const afterCommittedPico = afterRoutingPico - committedSavingPico;
  const committedReason = `Applied the assignment's ${Math.round(policy.committedCapacityDiscount * 100)}% Meterline committed-capacity assumption to ${Math.round(policy.committedCapacityEligibleShare * 100)}% of remaining spend. This is an assignment assumption, not a publicly verified Meterline offer.`;

  // Convert scenarios once to micros and derive incremental lever savings by
  // difference, so the lever sum always telescopes to total savings.
  const baselineMicros = picosToMicros(baselinePico);
  const afterDowngradeMicros = picosToMicros(downgradePico);
  const afterCachingMicros = picosToMicros(afterCachingPico);
  const afterBatchMicros = picosToMicros(afterBatchPico);
  const afterRoutingMicros = picosToMicros(afterRoutingPico);
  const afterCommittedMicros = picosToMicros(afterCommittedPico);

  const leverSavings: LeverSavingsMicros = {
    downgrade: sameOrPositive(baselineMicros - afterDowngradeMicros),
    caching: sameOrPositive(afterDowngradeMicros - afterCachingMicros),
    batch: sameOrPositive(afterCachingMicros - afterBatchMicros),
    routing: sameOrPositive(afterBatchMicros - afterRoutingMicros),
    committedCapacity: sameOrPositive(afterRoutingMicros - afterCommittedMicros),
  };

  const optimized = afterCommittedMicros;
  const monthlySavings = sameOrPositive(baselineMicros - optimized);
  const savingsShareBps = baselineMicros > 0n ? (monthlySavings * BPS) / baselineMicros : 0n;

  // Alternatives are ranked after cache/batch for this line's workload. The
  // selected model's after-cache-batch cost is used as the trade-off baseline.
  const recAfterCacheBatch = cachedAndBatchedCostPico(
    selected,
    tokens,
    prefixBps,
    batchBps,
    writeShareBps,
  ).cost;

  const alternatives = buildAlternatives({
    models,
    line,
    tokens,
    recommended: selected,
    prefixBps,
    batchBps,
    cacheWriteBps: writeShareBps,
    recommendedCostAfterCacheBatch: recAfterCacheBatch,
  });

  assumptions.push(
    `List prices from official provider pages checked ${catalogue.checkedDate}; excludes taxes, negotiated enterprise rates, and unmodelled fees.`,
  );
  if (batchBps > 0n) {
    assumptions.push(
      "Batch pricing is applied only to the user-entered batch-eligible share of requests.",
    );
  }
  if (prefixBps > 0n) {
    assumptions.push(
      `Caching assumes repeated-prefix tokens are cacheable; when a write rate is published, ${Math.round(policy.cacheWriteShare * 100)}% of prefix tokens pay writes and ${Math.round((1 - policy.cacheWriteShare) * 100)}% pay reads.`,
    );
  }
  if (afterBatchPico < afterCachingPico && afterRoutingPico < afterBatchPico) {
    assumptions.push(
      "Routing is applied after caching and batch; the routed easy-request share uses its own provider cache/batch eligibility and is not double-counted.",
    );
  }

  const explanations: LeverExplanations = {
    downgrade: downgradeReason,
    caching: cachingReason,
    batch: batchReason,
    routing: routingReason,
    committedCapacity: committedReason,
  };

  const pricingSources: LinePricingSource[] = [];
  if (current.id === selected.id) {
    pricingSources.push({
      label: `Current & recommended model: ${current.displayName}`,
      pricingUrl: current.pricingUrl,
      checkedDate: current.checkedDate,
    });
  } else {
    pricingSources.push(
      {
        label: `Current model: ${current.displayName}`,
        pricingUrl: current.pricingUrl,
        checkedDate: current.checkedDate,
      },
      {
        label: `Recommended model: ${selected.displayName}`,
        pricingUrl: selected.pricingUrl,
        checkedDate: selected.checkedDate,
      },
    );
  }
  if (routingModel && routingModel.id !== selected.id && routingModel.id !== current.id) {
    pricingSources.push({
      label: `Routing model: ${routingModel.displayName}`,
      pricingUrl: routingModel.pricingUrl,
      checkedDate: routingModel.checkedDate,
    });
  }

  return {
    lineId: line.id,
    taskType: line.taskType,
    qualityRequirement: line.qualityRequirement,
    currentModelId: current.id,
    currentModelName: current.displayName,
    recommendedModelId: selected.id,
    recommendedModelName: selected.displayName,
    recommendedModelTier: selected.taskTiers[line.taskType],
    routingModelId: routingModel?.id ?? null,
    routingModelName: routingModel?.displayName ?? null,
    baselineMonthlyMicros: baselineMicros,
    afterDowngradeMicros,
    afterCachingMicros,
    afterBatchMicros,
    afterRoutingMicros,
    afterCommittedMicros,
    optimizedMonthlyMicros: optimized,
    monthlySavingsMicros: monthlySavings,
    annualSavingsMicros: monthlySavings * 12n,
    savingsShareBps,
    leverSavingsMicros: leverSavings,
    explanations,
    alternatives,
    pricingSources,
    assumptions,
    warnings,
  };
}

export function calculateWorkload(
  line: WorkloadLine,
  catalogue: PricingCatalogue = PRICING_CATALOGUE,
  policy: OptimizationPolicy = DEFAULT_POLICY,
): LineScenario {
  return calculateLineScenario(line, catalogue, policy);
}

const LEVER_META: Array<{ key: LeverKey; label: string; shortLabel: string }> = [
  { key: "downgrade", label: "Eligible model downgrade", shortLabel: "Downgrade" },
  { key: "caching", label: "Prompt caching", shortLabel: "Caching" },
  { key: "batch", label: "Batch pricing", shortLabel: "Batch" },
  { key: "routing", label: "Easy-request routing", shortLabel: "Routing" },
  { key: "committedCapacity", label: "Committed capacity (assumption)", shortLabel: "Committed" },
];

export function calculateOptimization(
  lines: readonly WorkloadLine[],
  catalogue: PricingCatalogue = PRICING_CATALOGUE,
  policy: OptimizationPolicy = DEFAULT_POLICY,
): OptimizationResult {
  if (lines.length === 0) {
    throw new Error("At least one workload line is required.");
  }

  const scenarios = lines.map((line) => calculateLineScenario(line, catalogue, policy));

  let baseline = 0n;
  let afterDowngrade = 0n;
  let afterCaching = 0n;
  let afterBatch = 0n;
  let afterRouting = 0n;
  let optimized = 0n;
  const leverSavings: LeverSavingsMicros = emptyLeverSavings();
  const warnings: string[] = [];

  for (const scenario of scenarios) {
    baseline += scenario.baselineMonthlyMicros;
    afterDowngrade += scenario.afterDowngradeMicros;
    afterCaching += scenario.afterCachingMicros;
    afterBatch += scenario.afterBatchMicros;
    afterRouting += scenario.afterRoutingMicros;
    optimized += scenario.optimizedMonthlyMicros;
    leverSavings.downgrade += scenario.leverSavingsMicros.downgrade;
    leverSavings.caching += scenario.leverSavingsMicros.caching;
    leverSavings.batch += scenario.leverSavingsMicros.batch;
    leverSavings.routing += scenario.leverSavingsMicros.routing;
    leverSavings.committedCapacity += scenario.leverSavingsMicros.committedCapacity;
    for (const warning of scenario.warnings) {
      if (!warnings.includes(warning)) warnings.push(warning);
    }
  }

  const monthlySavings = sameOrPositive(baseline - optimized);
  const annualSavings = monthlySavings * 12n;
  const savingsPercent = baseline > 0n ? Number((monthlySavings * 1000n) / baseline) / 10 : 0;

  const stageAfter: Record<LeverKey, bigint> = {
    downgrade: afterDowngrade,
    caching: afterCaching,
    batch: afterBatch,
    routing: afterRouting,
    committedCapacity: optimized,
  };

  const leverStages: GlobalLeverStage[] = LEVER_META.map((meta) => ({
    key: meta.key,
    label: meta.label,
    shortLabel: meta.shortLabel,
    incrementalSavingsMicros: leverSavings[meta.key],
    afterMonthlyMicros: stageAfter[meta.key],
  }));

  let savingsState: OptimizationResult["savingsState"] = "moderate";
  if (monthlySavings >= policy.highSavingsThresholdMicros) {
    savingsState = "high";
  } else if (monthlySavings < policy.lowSavingsThresholdMicros || savingsPercent < 5) {
    savingsState = "low";
  }

  const usedProviderIds = new Set<ProviderId>();
  for (const line of lines) {
    usedProviderIds.add(line.providerId);
  }
  for (const scenario of scenarios) {
    const rec = catalogue.models.find((m) => m.id === scenario.recommendedModelId);
    if (rec) usedProviderIds.add(rec.providerId);
    if (scenario.routingModelId) {
      const routing = catalogue.models.find((m) => m.id === scenario.routingModelId);
      if (routing) usedProviderIds.add(routing.providerId);
    }
  }
  const sources = catalogue.sources.filter((source) => usedProviderIds.has(source.providerId));

  const assumptions = [
    `Baseline and scenarios use official list prices checked ${catalogue.checkedDate} (catalogue ${catalogue.version}); no taxes, committed-use discounts, or enterprise negotiations beyond the labelled Meterline assumption.`,
    `Savings are incremental in this fixed order: eligible model downgrade → prompt caching → batch pricing → easy-request routing → committed capacity. Each lever is measured against the scenario immediately before it, so no request segment is discounted twice.`,
    `Routing assumes ${Math.round(policy.routingEasyShare * 100)}% of requests can move to the cheapest capable small-tier model when the quality requirement is not "must stay frontier"; it is disabled for frontier-only lines.`,
    `Where a cache write rate is published, caching assumes ${Math.round((1 - policy.cacheWriteShare) * 100)}% cache hits and ${Math.round(policy.cacheWriteShare * 100)}% writes on repeated-prefix tokens; no saving is claimed when cache economics are not positive.`,
    "Batch pricing applies only to the batch-eligible share entered by the user and assumes the provider's batch completion window is acceptable.",
    `The ${Math.round(policy.committedCapacityDiscount * 100)}% committed-capacity discount applied to remaining eligible spend is an assignment assumption for Meterline, not a publicly verified offer.`,
    "Each workload line is calculated independently; monthly totals are sums of line scenarios and are not rounded until display.",
  ];

  return {
    pricingVersion: catalogue.version,
    pricingCheckedDate: catalogue.checkedDate,
    lines: scenarios,
    baselineMonthlyMicros: baseline,
    optimizedMonthlyMicros: optimized,
    monthlySavingsMicros: monthlySavings,
    annualSavingsMicros: annualSavings,
    savingsPercent,
    leverStages,
    leverSavingsMicros: leverSavings,
    assumptions,
    warnings,
    savingsState,
    sources,
  };
}

/** Human-readable reason lines for a scenario, used by results and reports. */
export function describeScenarioSavings(scenario: LineScenario): string[] {
  const reasons: string[] = [];
  if (scenario.leverSavingsMicros.downgrade > 0n) {
    reasons.push(
      `Model choice: ${scenario.currentModelName} → ${scenario.recommendedModelName} saves ${formatUsd(scenario.leverSavingsMicros.downgrade)}/mo.`,
    );
  }
  if (scenario.leverSavingsMicros.caching > 0n) {
    reasons.push(
      `Prompt caching: ${formatUsd(scenario.leverSavingsMicros.caching)}/mo incremental.`,
    );
  }
  if (scenario.leverSavingsMicros.batch > 0n) {
    reasons.push(`Batch pricing: ${formatUsd(scenario.leverSavingsMicros.batch)}/mo incremental.`);
  }
  if (scenario.leverSavingsMicros.routing > 0n) {
    reasons.push(
      `Easy-request routing: ${formatUsd(scenario.leverSavingsMicros.routing)}/mo incremental.`,
    );
  }
  if (scenario.leverSavingsMicros.committedCapacity > 0n) {
    reasons.push(
      `Committed capacity (assumption): ${formatUsd(scenario.leverSavingsMicros.committedCapacity)}/mo incremental.`,
    );
  }
  return reasons;
}

export type ValidateLinesResult = {
  valid: boolean;
  errorsByLineId: Record<string, string[]>;
  warningsByLineId: Record<string, string[]>;
};

/** Validate workload lines against the current catalogue (identity, context). */
export function validateLinesAgainstCatalogue(
  lines: readonly WorkloadLine[],
  catalogue: PricingCatalogue = PRICING_CATALOGUE,
): ValidateLinesResult {
  const map = new Map(catalogue.models.map((m) => [m.id, m]));
  const errorsByLineId: Record<string, string[]> = {};
  const warningsByLineId: Record<string, string[]> = {};
  let valid = true;

  for (const line of lines) {
    const errors: string[] = [];
    const warnings: string[] = [];
    const model = map.get(line.modelId);
    if (!model) {
      errors.push("Choose a model from the pricing catalogue.");
    } else {
      if (model.providerId !== line.providerId) {
        errors.push("Provider and model do not match.");
      }
      const total = line.inputTokensPerRequest + line.outputTokensPerRequest;
      if (total > model.effectiveContextTokens) {
        errors.push(
          `${model.displayName} supports up to ${model.effectiveContextTokens.toLocaleString("en-US")} priced tokens per request (input + output). Reduce tokens or choose another model.`,
        );
      }
      if (model.availabilityNote) warnings.push(`${model.displayName}: ${model.availabilityNote}`);
    }
    if (errors.length > 0) {
      valid = false;
      errorsByLineId[line.id] = errors;
    }
    if (warnings.length > 0) warningsByLineId[line.id] = warnings;
  }

  return { valid, errorsByLineId, warningsByLineId };
}

export { ALLOWED_TIERS_BY_REQUIREMENT };
