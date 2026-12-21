import { microsFromString, type PublicReport } from "@/domain/reports/public-report";
import type {
  GlobalLeverStage,
  LeverKey,
  LeverSavingsMicros,
  LineScenario,
  OptimizationResult,
} from "@/domain/pricing/types";

/**
 * Convert a persisted/privacy-safe public report back into the display shape
 * used by ResultsDashboard. Pure and lossless for all allowlisted fields.
 */
export function publicReportToOptimizationResult(report: PublicReport): OptimizationResult {
  const lines: LineScenario[] = report.lines.map((line) => ({
    lineId: line.lineId,
    taskType: line.taskType,
    qualityRequirement: line.qualityRequirement,
    currentModelId: line.currentModelId,
    currentModelName: line.currentModelName,
    recommendedModelId: line.recommendedModelId,
    recommendedModelName: line.recommendedModelName,
    recommendedModelTier: line.recommendedModelTier,
    routingModelId: line.routingModelId,
    routingModelName: line.routingModelName,
    baselineMonthlyMicros: microsFromString(line.baselineMonthlyMicros),
    afterDowngradeMicros: microsFromString(line.afterDowngradeMicros),
    afterCachingMicros: microsFromString(line.afterCachingMicros),
    afterBatchMicros: microsFromString(line.afterBatchMicros),
    afterRoutingMicros: microsFromString(line.afterRoutingMicros),
    afterCommittedMicros: microsFromString(line.afterCommittedMicros),
    optimizedMonthlyMicros: microsFromString(line.optimizedMonthlyMicros),
    monthlySavingsMicros: microsFromString(line.monthlySavingsMicros),
    annualSavingsMicros: microsFromString(line.annualSavingsMicros),
    savingsShareBps: microsFromString(line.savingsShareBps),
    leverSavingsMicros: {
      downgrade: microsFromString(line.leverSavings.downgrade),
      caching: microsFromString(line.leverSavings.caching),
      batch: microsFromString(line.leverSavings.batch),
      routing: microsFromString(line.leverSavings.routing),
      committedCapacity: microsFromString(line.leverSavings.committedCapacity),
    },
    explanations: { ...line.explanations },
    alternatives: line.alternatives.map((alt) => ({ ...alt })),
    pricingSources: line.pricingSources.map((source) => ({ ...source })),
    assumptions: [...line.assumptions],
    warnings: [...line.warnings],
  }));

  const leverSavingsMicros: LeverSavingsMicros = {
    downgrade: 0n,
    caching: 0n,
    batch: 0n,
    routing: 0n,
    committedCapacity: 0n,
  };
  for (const line of lines) {
    leverSavingsMicros.downgrade += line.leverSavingsMicros.downgrade;
    leverSavingsMicros.caching += line.leverSavingsMicros.caching;
    leverSavingsMicros.batch += line.leverSavingsMicros.batch;
    leverSavingsMicros.routing += line.leverSavingsMicros.routing;
    leverSavingsMicros.committedCapacity += line.leverSavingsMicros.committedCapacity;
  }

  const leverStages: GlobalLeverStage[] = report.leverStages.map((stage) => ({
    key: stage.key as LeverKey,
    label: stage.label,
    shortLabel: stage.shortLabel,
    incrementalSavingsMicros: microsFromString(stage.incrementalSavingsMicros),
    afterMonthlyMicros: microsFromString(stage.afterMonthlyMicros),
  }));

  return {
    pricingVersion: report.pricingVersion,
    pricingCheckedDate: report.pricingCheckedDate,
    lines,
    baselineMonthlyMicros: microsFromString(report.baselineMonthlyMicros),
    optimizedMonthlyMicros: microsFromString(report.optimizedMonthlyMicros),
    monthlySavingsMicros: microsFromString(report.monthlySavingsMicros),
    annualSavingsMicros: microsFromString(report.annualSavingsMicros),
    savingsPercent: report.savingsPercent,
    leverStages,
    leverSavingsMicros,
    assumptions: [...report.assumptions],
    warnings: [...report.warnings],
    savingsState: report.savingsState,
    sources: report.sources.map((source) => ({ ...source })),
  };
}
