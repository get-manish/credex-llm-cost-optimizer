import type { CatalogueModel, ModelTier, PricingCatalogue, TaskType } from "@/domain/pricing/types";
import { buildTaskTiers } from "@/domain/tiers/model-tiers";
import type { OptimizationPolicy } from "@/domain/engine/policy";
import type { WorkloadLine } from "@/domain/workload/schema";

export function fixtureModel(overrides: {
  id: string;
  tier: ModelTier;
  input: string;
  output: string;
  cacheRead?: string;
  cacheWrite?: string;
  batchInput?: string;
  batchOutput?: string;
  batchCachedRead?: string;
  context?: number;
  providerId?: string;
  taskTiers?: Record<TaskType, ModelTier>;
}): CatalogueModel {
  const tiers = overrides.taskTiers ?? buildTaskTiers(overrides.tier);
  return {
    id: overrides.id,
    providerId: (overrides.providerId ?? "openai") as CatalogueModel["providerId"],
    providerName: overrides.providerId ?? "openai",
    apiModelId: overrides.id.split(":")[1] ?? overrides.id,
    displayName: overrides.id,
    family: "fixture",
    baseTier: overrides.tier,
    taskTiers: tiers,
    effectiveContextTokens: overrides.context ?? 1_000_000,
    contextWindowTokens: overrides.context ?? 1_000_000,
    pricing: {
      inputUsdPerMillion: overrides.input,
      outputUsdPerMillion: overrides.output,
      ...(overrides.cacheRead
        ? {
            cache: {
              readUsdPerMillion: overrides.cacheRead,
              ...(overrides.cacheWrite ? { writeUsdPerMillion: overrides.cacheWrite } : {}),
              mode: overrides.cacheWrite ? "explicit" : "automatic",
              noDocumentedWriteSurcharge: !overrides.cacheWrite,
            },
          }
        : {}),
      ...(overrides.batchInput && overrides.batchOutput
        ? {
            batch: {
              inputUsdPerMillion: overrides.batchInput,
              outputUsdPerMillion: overrides.batchOutput,
              ...(overrides.batchCachedRead
                ? { cachedInputReadUsdPerMillion: overrides.batchCachedRead }
                : {}),
              notes: "fixture batch",
            },
          }
        : {}),
    },
    status: "verified",
    pricingUrl: "https://example.com/pricing",
    modelUrl: "https://example.com/models",
    checkedDate: "2026-12-22",
    pricingNotes: ["fixture"],
    tierEvidence: ["fixture"],
  };
}

export function fixtureCatalogue(models: CatalogueModel[]): PricingCatalogue {
  const providers = new Map<string, string>();
  for (const entry of models) providers.set(entry.providerId, entry.providerName);
  return {
    version: "fixture-1",
    checkedDate: "2026-12-22",
    models,
    sources: Array.from(providers.entries()).map(([providerId, providerName]) => ({
      providerId: providerId as CatalogueModel["providerId"],
      providerName,
      pricingUrl: "https://example.com/pricing",
      modelsUrl: "https://example.com/models",
      checkedDate: "2026-12-22",
    })),
  };
}

export const ZERO_LEVER_POLICY: OptimizationPolicy = {
  routingEasyShare: 0,
  cacheWriteShare: 0.1,
  committedCapacityDiscount: 0,
  committedCapacityEligibleShare: 1,
  lowSavingsThresholdMicros: 50_000_000n,
  highSavingsThresholdMicros: 1_000_000_000n,
};

export const FULL_POLICY: OptimizationPolicy = {
  routingEasyShare: 0.2,
  cacheWriteShare: 0.1,
  committedCapacityDiscount: 0.2,
  committedCapacityEligibleShare: 1,
  lowSavingsThresholdMicros: 50_000_000n,
  highSavingsThresholdMicros: 1_000_000_000n,
};

export function fixtureLine(overrides: Partial<WorkloadLine> = {}): WorkloadLine {
  return {
    id: "line-1",
    providerId: "openai",
    modelId: "openai:flagship",
    requestsPerMonth: 100_000,
    inputTokensPerRequest: 1_000,
    outputTokensPerRequest: 200,
    taskType: "chat",
    qualityRequirement: "good_enough",
    repeatedPrefixShare: 0,
    batchEligibleShare: 0,
    ...overrides,
  };
}

export function standardFixtureModels(): CatalogueModel[] {
  return [
    fixtureModel({
      id: "openai:flagship",
      tier: "flagship",
      input: "10.00",
      output: "30.00",
      cacheRead: "0.50",
      cacheWrite: "12.50",
      batchInput: "5.00",
      batchOutput: "15.00",
      batchCachedRead: "0.25",
    }),
    fixtureModel({
      id: "openai:mid",
      tier: "mid",
      input: "2.00",
      output: "6.00",
      cacheRead: "0.20",
      cacheWrite: "2.50",
      batchInput: "1.00",
      batchOutput: "3.00",
      batchCachedRead: "0.10",
    }),
    fixtureModel({
      id: "openai:small",
      tier: "small",
      input: "0.50",
      output: "1.50",
      cacheRead: "0.05",
      cacheWrite: "0.625",
      batchInput: "0.25",
      batchOutput: "0.75",
      batchCachedRead: "0.025",
    }),
  ];
}

export function assertLeverSumTelescopes(result: {
  baselineMonthlyMicros: bigint;
  optimizedMonthlyMicros: bigint;
  monthlySavingsMicros: bigint;
  leverSavingsMicros: {
    downgrade: bigint;
    caching: bigint;
    batch: bigint;
    routing: bigint;
    committedCapacity: bigint;
  };
}): void {
  let sum = 0n;
  for (const value of Object.values(result.leverSavingsMicros)) sum += value;
  if (sum !== result.monthlySavingsMicros) {
    throw new Error(`Lever sum ${sum} != monthly savings ${result.monthlySavingsMicros}`);
  }
  if (
    result.baselineMonthlyMicros - result.optimizedMonthlyMicros !==
    result.monthlySavingsMicros
  ) {
    throw new Error("Baseline - optimized != monthly savings");
  }
}
