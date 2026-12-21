export type OptimizationPolicy = {
  /** Share of traffic assumed simple enough to route to the cheapest capable model. */
  routingEasyShare: number;
  /**
   * Share of cached-prefix tokens assumed to pay a cache-write rate; the rest
   * are assumed cache reads. 0.10 = 90% assumed cache-hit rate.
   */
  cacheWriteShare: number;
  /** Assignment assumption: Meterline committed-capacity discount. */
  committedCapacityDiscount: number;
  /** Share of post-lever spend eligible for the committed-capacity assumption. */
  committedCapacityEligibleShare: number;
  lowSavingsThresholdMicros: bigint;
  highSavingsThresholdMicros: bigint;
};

export const DEFAULT_POLICY: OptimizationPolicy = {
  routingEasyShare: 0.2,
  cacheWriteShare: 0.1,
  committedCapacityDiscount: 0.2,
  committedCapacityEligibleShare: 1,
  lowSavingsThresholdMicros: 50_000_000n,
  highSavingsThresholdMicros: 1_000_000_000n,
};

export const DEFAULT_ASSUMPTIONS = {
  cacheHitRate: 0.9,
  routingEasyShare: 0.2,
  committedCapacityDiscount: 0.2,
} as const;
