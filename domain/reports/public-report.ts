import { z } from "zod";
import { PRICING_CATALOGUE } from "@/domain/pricing/catalogue";
import type {
  LeverExplanations,
  LeverKey,
  OptimizationResult,
  PricingCatalogue,
  TaskType,
  QualityRequirement,
} from "@/domain/pricing/types";
import { PROVIDER_IDS, QUALITY_REQUIREMENTS, TASK_TYPES } from "@/domain/pricing/types";
import type { WorkloadLine } from "@/domain/workload/schema";

export const PUBLIC_REPORT_SCHEMA_VERSION = 1;

const microsString = z
  .string()
  .regex(/^\d+$/, "Expected a non-negative integer micro-dollar string.");
const bpsString = z.string().regex(/^\d+$/, "Expected basis points as a string.");

const publicAlternativeSchema = z.object({
  modelId: z.string(),
  displayName: z.string(),
  providerName: z.string(),
  tier: z.enum(["flagship", "mid", "small"]),
  estimatedMonthlyMicros: microsString,
  inputUsdPerMillion: z.string(),
  outputUsdPerMillion: z.string(),
  tradeoff: z.string(),
  pricingUrl: z.string().url(),
  checkedDate: z.string(),
});

const publicPricingSourceSchema = z.object({
  label: z.string(),
  pricingUrl: z.string().url(),
  checkedDate: z.string(),
});

const leverExplanationsSchema = z.object({
  downgrade: z.string(),
  caching: z.string(),
  batch: z.string(),
  routing: z.string(),
  committedCapacity: z.string(),
});

export const publicLineSchema = z.object({
  lineId: z.string(),
  taskType: z.enum(TASK_TYPES),
  qualityRequirement: z.enum(QUALITY_REQUIREMENTS),
  workload: z.object({
    requestsPerMonth: z.number().int().positive(),
    inputTokensPerRequest: z.number().int().positive(),
    outputTokensPerRequest: z.number().int().positive(),
    repeatedPrefixShare: z.number().min(0).max(1),
    batchEligibleShare: z.number().min(0).max(1),
  }),
  currentModelId: z.string(),
  currentModelName: z.string(),
  recommendedModelId: z.string(),
  recommendedModelName: z.string(),
  recommendedModelTier: z.enum(["flagship", "mid", "small"]),
  routingModelId: z.string().nullable(),
  routingModelName: z.string().nullable(),
  baselineMonthlyMicros: microsString,
  afterDowngradeMicros: microsString,
  afterCachingMicros: microsString,
  afterBatchMicros: microsString,
  afterRoutingMicros: microsString,
  afterCommittedMicros: microsString,
  optimizedMonthlyMicros: microsString,
  monthlySavingsMicros: microsString,
  annualSavingsMicros: microsString,
  savingsShareBps: bpsString,
  leverSavings: z.object({
    downgrade: microsString,
    caching: microsString,
    batch: microsString,
    routing: microsString,
    committedCapacity: microsString,
  }),
  explanations: leverExplanationsSchema,
  alternatives: z.array(publicAlternativeSchema).max(3),
  pricingSources: z.array(publicPricingSourceSchema),
  assumptions: z.array(z.string()),
  warnings: z.array(z.string()),
});

export const leverStageSchema = z.object({
  key: z.enum(["downgrade", "caching", "batch", "routing", "committedCapacity"]),
  label: z.string(),
  shortLabel: z.string(),
  incrementalSavingsMicros: microsString,
  afterMonthlyMicros: microsString,
});

export const pricingSourceSchema = z.object({
  providerId: z.enum(PROVIDER_IDS),
  providerName: z.string(),
  pricingUrl: z.string().url(),
  modelsUrl: z.string().url(),
  docsUrl: z.string().url().optional(),
  checkedDate: z.string(),
});

/**
 * Privacy-safe public report DTO. It intentionally contains no fields for
 * email, company, role, raw plain-English description, or lead identifiers.
 * Zod object parsing strips unknown keys if a larger object is passed in.
 */
export const publicReportSchema = z.object({
  schemaVersion: z.literal(PUBLIC_REPORT_SCHEMA_VERSION),
  pricingVersion: z.string(),
  pricingCheckedDate: z.string(),
  createdAt: z.string(),
  baselineMonthlyMicros: microsString,
  optimizedMonthlyMicros: microsString,
  monthlySavingsMicros: microsString,
  annualSavingsMicros: microsString,
  savingsPercent: z.number().min(0).max(100),
  savingsState: z.enum(["high", "low", "moderate"]),
  lines: z.array(publicLineSchema).min(1).max(8),
  leverStages: z.array(leverStageSchema).length(5),
  assumptions: z.array(z.string()),
  warnings: z.array(z.string()),
  sources: z.array(pricingSourceSchema),
});

export type PublicReport = z.infer<typeof publicReportSchema>;
export type PublicReportLine = z.infer<typeof publicLineSchema>;
export type PublicLeverStage = z.infer<typeof leverStageSchema>;

function pricingSourceForModel(
  catalogue: PricingCatalogue,
  modelId: string,
  label: string,
): { label: string; pricingUrl: string; checkedDate: string } | null {
  const model = catalogue.models.find((entry) => entry.id === modelId);
  if (!model) return null;
  return {
    label: `${label}: ${model.displayName}`,
    pricingUrl: model.pricingUrl,
    checkedDate: model.checkedDate,
  };
}

/**
 * Whitelist-build the public report payload from deterministic results and
 * validated workload lines. Never accepts or copies lead/PII fields.
 */
export function buildPublicReport(params: {
  result: OptimizationResult;
  lines: readonly WorkloadLine[];
  createdAt: string;
  catalogue?: PricingCatalogue;
}): PublicReport {
  const { result, lines, createdAt } = params;
  const catalogue = params.catalogue ?? PRICING_CATALOGUE;
  const lineById = new Map(lines.map((line) => [line.id, line]));

  const publicLines: PublicReportLine[] = result.lines.map((scenario) => {
    const line = lineById.get(scenario.lineId);
    if (!line) throw new Error(`Missing workload line for scenario ${scenario.lineId}`);

    const sources = [
      pricingSourceForModel(catalogue, scenario.currentModelId, "Current model"),
      pricingSourceForModel(catalogue, scenario.recommendedModelId, "Recommended model"),
      scenario.routingModelId
        ? pricingSourceForModel(catalogue, scenario.routingModelId, "Routing model")
        : null,
    ].filter(
      (value): value is { label: string; pricingUrl: string; checkedDate: string } =>
        value !== null,
    );

    const seenSourceKeys = new Set<string>();
    const pricingSources = sources.filter((source) => {
      const key = `${source.pricingUrl}|${source.label}`;
      if (seenSourceKeys.has(key)) return false;
      seenSourceKeys.add(key);
      return true;
    });

    const leverSavings = {
      downgrade: scenario.leverSavingsMicros.downgrade.toString(),
      caching: scenario.leverSavingsMicros.caching.toString(),
      batch: scenario.leverSavingsMicros.batch.toString(),
      routing: scenario.leverSavingsMicros.routing.toString(),
      committedCapacity: scenario.leverSavingsMicros.committedCapacity.toString(),
    };

    const explanations: LeverExplanations = {
      downgrade: scenario.explanations.downgrade,
      caching: scenario.explanations.caching,
      batch: scenario.explanations.batch,
      routing: scenario.explanations.routing,
      committedCapacity: scenario.explanations.committedCapacity,
    };

    return {
      lineId: scenario.lineId,
      taskType: scenario.taskType as TaskType,
      qualityRequirement: scenario.qualityRequirement as QualityRequirement,
      workload: {
        requestsPerMonth: line.requestsPerMonth,
        inputTokensPerRequest: line.inputTokensPerRequest,
        outputTokensPerRequest: line.outputTokensPerRequest,
        repeatedPrefixShare: line.repeatedPrefixShare,
        batchEligibleShare: line.batchEligibleShare,
      },
      currentModelId: scenario.currentModelId,
      currentModelName: scenario.currentModelName,
      recommendedModelId: scenario.recommendedModelId,
      recommendedModelName: scenario.recommendedModelName,
      recommendedModelTier: scenario.recommendedModelTier,
      routingModelId: scenario.routingModelId,
      routingModelName: scenario.routingModelName,
      baselineMonthlyMicros: scenario.baselineMonthlyMicros.toString(),
      afterDowngradeMicros: scenario.afterDowngradeMicros.toString(),
      afterCachingMicros: scenario.afterCachingMicros.toString(),
      afterBatchMicros: scenario.afterBatchMicros.toString(),
      afterRoutingMicros: scenario.afterRoutingMicros.toString(),
      afterCommittedMicros: scenario.afterCommittedMicros.toString(),
      optimizedMonthlyMicros: scenario.optimizedMonthlyMicros.toString(),
      monthlySavingsMicros: scenario.monthlySavingsMicros.toString(),
      annualSavingsMicros: scenario.annualSavingsMicros.toString(),
      savingsShareBps: scenario.savingsShareBps.toString(),
      leverSavings,
      explanations,
      alternatives: scenario.alternatives.map((alt) => ({
        modelId: alt.modelId,
        displayName: alt.displayName,
        providerName: alt.providerName,
        tier: alt.tier,
        estimatedMonthlyMicros: alt.estimatedMonthlyMicros,
        inputUsdPerMillion: alt.inputUsdPerMillion,
        outputUsdPerMillion: alt.outputUsdPerMillion,
        tradeoff: alt.tradeoff,
        pricingUrl: alt.pricingUrl,
        checkedDate: alt.checkedDate,
      })),
      pricingSources,
      assumptions: [...scenario.assumptions],
      warnings: [...scenario.warnings],
    };
  });

  const report: PublicReport = {
    schemaVersion: PUBLIC_REPORT_SCHEMA_VERSION,
    pricingVersion: result.pricingVersion,
    pricingCheckedDate: result.pricingCheckedDate,
    createdAt,
    baselineMonthlyMicros: result.baselineMonthlyMicros.toString(),
    optimizedMonthlyMicros: result.optimizedMonthlyMicros.toString(),
    monthlySavingsMicros: result.monthlySavingsMicros.toString(),
    annualSavingsMicros: result.annualSavingsMicros.toString(),
    savingsPercent: result.savingsPercent,
    savingsState: result.savingsState,
    lines: publicLines,
    leverStages: result.leverStages.map((stage) => ({
      key: stage.key as LeverKey,
      label: stage.label,
      shortLabel: stage.shortLabel,
      incrementalSavingsMicros: stage.incrementalSavingsMicros.toString(),
      afterMonthlyMicros: stage.afterMonthlyMicros.toString(),
    })),
    assumptions: [...result.assumptions],
    warnings: [...result.warnings],
    sources: result.sources.map((source) => ({
      providerId: source.providerId,
      providerName: source.providerName,
      pricingUrl: source.pricingUrl,
      modelsUrl: source.modelsUrl,
      ...(source.docsUrl ? { docsUrl: source.docsUrl } : {}),
      checkedDate: source.checkedDate,
    })),
  };

  return report;
}

/**
 * Parse any persisted/API value into the allowlisted public report shape.
 * Unknown keys (for example email, companyName, or raw description) are
 * stripped by Zod and are never returned.
 */
export function sanitizePublicReport(candidate: unknown): PublicReport | null {
  const parsed = publicReportSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

// Re-export a tiny helper for UI/interop so callers do not need to duplicate
// bigint parsing when converting a public report into display models.
export function microsFromString(value: string): bigint {
  if (!/^\d+$/.test(value)) throw new Error("Invalid micro-dollar string");
  return BigInt(value);
}
