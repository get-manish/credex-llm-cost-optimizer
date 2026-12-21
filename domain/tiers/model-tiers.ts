import type { ModelTier, QualityRequirement, TaskType } from "@/domain/pricing/types";

export const TASK_TIER_ORDER: readonly TaskType[] = [
  "chat",
  "classification_extraction",
  "summarisation",
  "code_generation",
  "rag_qa",
  "agentic_multistep",
];

export const MODEL_TIER_LABELS: Record<ModelTier, string> = {
  flagship: "Flagship",
  mid: "Mid-tier",
  small: "Small",
};

export const TIER_RANK: Record<ModelTier, number> = {
  small: 0,
  mid: 1,
  flagship: 2,
};

/**
 * Allowed task tiers per quality requirement.
 * - must_stay_frontier: only flagship-tier models for that task.
 * - good_enough: flagship or mid-tier models for that task.
 * - cheapest_that_works: any tier, including small models.
 */
export const ALLOWED_TIERS_BY_REQUIREMENT: Record<QualityRequirement, readonly ModelTier[]> = {
  must_stay_frontier: ["flagship"],
  good_enough: ["flagship", "mid"],
  cheapest_that_works: ["flagship", "mid", "small"],
};

/**
 * Tasks where a mid-tier model with explicit coding/agentic positioning is
 * treated as flagship-capable for "must stay frontier" selection.
 *
 * This is a transparent analyst judgment, not a benchmark score. The
 * justification per model is recorded in MODEL_TIERS.md and tierEvidence.
 */
const FRONTIER_ELIGIBLE_TASKS: readonly TaskType[] = ["code_generation", "agentic_multistep"];

export type TaskTierOptions = {
  /** Model is explicitly positioned by its provider for coding/agentic work. */
  strongForCodeAndAgents?: boolean;
};

/**
 * Build a task-specific tier matrix from a model's base tier.
 * Flagship models stay flagship; small models stay small; coding-strong mid
 * models are promoted to flagship only for the two demanding engineering tasks.
 */
export function buildTaskTiers(
  baseTier: ModelTier,
  options: TaskTierOptions = {},
): Record<TaskType, ModelTier> {
  const tiers = {} as Record<TaskType, ModelTier>;
  for (const task of TASK_TIER_ORDER) {
    let tier: ModelTier = baseTier;
    if (
      baseTier === "mid" &&
      options.strongForCodeAndAgents === true &&
      FRONTIER_ELIGIBLE_TASKS.includes(task)
    ) {
      tier = "flagship";
    }
    tiers[task] = tier;
  }
  return tiers;
}

export function tierAllowedForQuality(tier: ModelTier, requirement: QualityRequirement): boolean {
  return ALLOWED_TIERS_BY_REQUIREMENT[requirement].includes(tier);
}
