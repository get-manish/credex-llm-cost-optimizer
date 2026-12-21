import { describe, expect, it } from "vitest";
import { calculateLineScenario, calculateOptimization } from "@/domain/engine/calculate";
import { formatUsd, parseUsdToMicros, picosToMicros, shareToBps } from "@/domain/money";
import { PRICING_CATALOGUE } from "@/domain/pricing/catalogue";
import { createSampleLines } from "@/domain/workload/schema";
import {
  FULL_POLICY,
  ZERO_LEVER_POLICY,
  assertLeverSumTelescopes,
  fixtureCatalogue,
  fixtureLine,
  fixtureModel,
  standardFixtureModels,
} from "./fixtures";

describe("deterministic cost engine", () => {
  const catalogue = fixtureCatalogue(standardFixtureModels());

  it("calculates baseline input and output token cost exactly", () => {
    // 100,000 * (1,000 * $10/1M + 200 * $30/1M) = $1,600.00
    const line = fixtureLine({
      qualityRequirement: "must_stay_frontier",
    });
    const scenario = calculateLineScenario(line, catalogue, ZERO_LEVER_POLICY);
    expect(scenario.baselineMonthlyMicros).toBe(1_600_000_000n);
    expect(formatUsd(scenario.baselineMonthlyMicros)).toBe("$1,600.00");
    expect(scenario.recommendedModelId).toBe("openai:flagship");
    expect(scenario.leverSavingsMicros.downgrade).toBe(0n);
  });

  it("selects the cheapest eligible model for the requested quality tier", () => {
    const goodEnough = calculateLineScenario(
      fixtureLine({ qualityRequirement: "good_enough" }),
      catalogue,
      ZERO_LEVER_POLICY,
    );
    // Mid list cost: 100,000 * (1,000*$2 + 200*$6)/1M = $320
    expect(goodEnough.recommendedModelId).toBe("openai:mid");
    expect(goodEnough.afterDowngradeMicros).toBe(320_000_000n);
    expect(goodEnough.leverSavingsMicros.downgrade).toBe(1_280_000_000n);

    const cheapest = calculateLineScenario(
      fixtureLine({ qualityRequirement: "cheapest_that_works" }),
      catalogue,
      ZERO_LEVER_POLICY,
    );
    // Small list cost: 100,000 * (1,000*$0.50 + 200*$1.50)/1M = $80
    expect(cheapest.recommendedModelId).toBe("openai:small");
    expect(cheapest.afterDowngradeMicros).toBe(80_000_000n);
  });

  it("includes provider cache write and read pricing for the repeated prefix", () => {
    const line = fixtureLine({
      qualityRequirement: "good_enough",
      repeatedPrefixShare: 0.5,
    });
    const scenario = calculateLineScenario(line, catalogue, ZERO_LEVER_POLICY);

    // Downgrade cost = $320. Repeated prefix = 50M tokens.
    // With 10% writes at $2.50/1M and 90% reads at $0.20/1M:
    // prefix cost = 5M*$2.50 + 45M*$0.20 = $12.50 + $9.00 = $21.50
    // vs uncached $100. Prefix saving = $78.50; plus uncached input $100 + output $120 = $241.50
    expect(scenario.afterCachingMicros).toBe(241_500_000n);
    expect(scenario.leverSavingsMicros.caching).toBe(78_500_000n);
    expect(scenario.leverSavingsMicros.caching).toBe(
      scenario.afterDowngradeMicros - scenario.afterCachingMicros,
    );
  });

  it("claims no caching saving when cache economics are not positive", () => {
    const expensiveCache = fixtureCatalogue([
      fixtureModel({
        id: "openai:flagship",
        tier: "mid",
        input: "1.00",
        output: "1.00",
        cacheRead: "5.00",
        cacheWrite: "5.00",
      }),
    ]);
    const scenario = calculateLineScenario(
      fixtureLine({
        modelId: "openai:flagship",
        providerId: "openai",
        repeatedPrefixShare: 1,
        qualityRequirement: "good_enough",
      }),
      expensiveCache,
      { ...ZERO_LEVER_POLICY, routingEasyShare: 0 },
    );
    expect(scenario.leverSavingsMicros.caching).toBe(0n);
    expect(scenario.afterCachingMicros).toBe(scenario.afterDowngradeMicros);
    expect(scenario.explanations.caching).toContain("do not lower cost");
  });

  it("applies batch pricing only to the eligible traffic fraction", () => {
    const noBatch = calculateLineScenario(
      fixtureLine({ batchEligibleShare: 0, qualityRequirement: "good_enough" }),
      catalogue,
      ZERO_LEVER_POLICY,
    );
    const quarterBatch = calculateLineScenario(
      fixtureLine({ batchEligibleShare: 0.25, qualityRequirement: "good_enough" }),
      catalogue,
      ZERO_LEVER_POLICY,
    );
    const fullBatch = calculateLineScenario(
      fixtureLine({ batchEligibleShare: 1, qualityRequirement: "good_enough" }),
      catalogue,
      ZERO_LEVER_POLICY,
    );

    // No caching: quarter batch saves exactly 25% of the full-batch saving.
    expect(quarterBatch.leverSavingsMicros.batch).toBe(fullBatch.leverSavingsMicros.batch / 4n);
    expect(quarterBatch.leverSavingsMicros.batch).toBeGreaterThan(0n);
    expect(noBatch.leverSavingsMicros.batch).toBe(0n);
    expect(fullBatch.afterBatchMicros).toBe(160_000_000n); // 50% off $320
  });

  it("weights the routing split against the remaining primary traffic", () => {
    const scenario = calculateLineScenario(
      fixtureLine({ qualityRequirement: "good_enough" }),
      catalogue,
      { ...FULL_POLICY, routingEasyShare: 0.2, committedCapacityDiscount: 0 },
    );
    // Primary = mid at $320; easiest = small at $80. Routing 20% saves 20% of $240 = $48.
    expect(scenario.routingModelId).toBe("openai:small");
    expect(scenario.leverSavingsMicros.routing).toBe(48_000_000n);
    expect(scenario.afterRoutingMicros).toBe(272_000_000n);
  });

  it("does not claim routing for frontier-only workloads", () => {
    const scenario = calculateLineScenario(
      fixtureLine({ qualityRequirement: "must_stay_frontier" }),
      catalogue,
      FULL_POLICY,
    );
    expect(scenario.routingModelId).toBeNull();
    expect(scenario.leverSavingsMicros.routing).toBe(0n);
    expect(scenario.explanations.routing).toContain("disabled");
  });

  it("prevents double-counting: lever savings telescope to total savings", () => {
    const line = fixtureLine({
      qualityRequirement: "good_enough",
      repeatedPrefixShare: 0.5,
      batchEligibleShare: 0.3,
    });
    const scenario = calculateLineScenario(line, catalogue, FULL_POLICY);
    assertLeverSumTelescopes(scenario);
    expect(scenario.leverSavingsMicros.downgrade).toBeGreaterThan(0n);
    expect(scenario.leverSavingsMicros.caching).toBeGreaterThan(0n);
    expect(scenario.leverSavingsMicros.batch).toBeGreaterThan(0n);
    expect(scenario.leverSavingsMicros.routing).toBeGreaterThan(0n);
    expect(scenario.leverSavingsMicros.committedCapacity).toBeGreaterThan(0n);

    // Each scenario is monotone and each lever is exactly the step difference.
    expect(scenario.afterDowngradeMicros).toBeLessThanOrEqual(scenario.baselineMonthlyMicros);
    expect(scenario.afterCachingMicros).toBeLessThanOrEqual(scenario.afterDowngradeMicros);
    expect(scenario.afterBatchMicros).toBeLessThanOrEqual(scenario.afterCachingMicros);
    expect(scenario.afterRoutingMicros).toBeLessThanOrEqual(scenario.afterBatchMicros);
    expect(scenario.afterCommittedMicros).toBeLessThanOrEqual(scenario.afterRoutingMicros);
    expect(scenario.optimizedMonthlyMicros).toBe(scenario.afterCommittedMicros);

    // Sequential recomputation: committed capacity is 20% off the routing result.
    expect(scenario.leverSavingsMicros.committedCapacity).toBe(
      scenario.afterRoutingMicros - scenario.afterCommittedMicros,
    );

    // Routing must be incremental: the same line computed with
    // "cheapest_that_works" (routing disabled because primary is already the
    // cheapest) cannot produce a lower post-routing cost than routing only 20%
    // of good-enough traffic to that same small model.
    const allSmall = calculateLineScenario(
      fixtureLine({
        qualityRequirement: "cheapest_that_works",
        repeatedPrefixShare: 0.5,
        batchEligibleShare: 0.3,
      }),
      catalogue,
      { ...FULL_POLICY, committedCapacityDiscount: 0 },
    );
    expect(allSmall.routingModelId).toBeNull();
    expect(scenario.afterRoutingMicros).toBeGreaterThan(allSmall.afterBatchMicros);
    expect(scenario.afterRoutingMicros).toBeLessThan(scenario.afterBatchMicros);
    // Global result mirrors the single line.
    const aggregate = calculateOptimization([line], catalogue, FULL_POLICY);
    expect(aggregate.monthlySavingsMicros).toBe(scenario.monthlySavingsMicros);
    assertLeverSumTelescopes(aggregate);
  });

  it("retains the current model when no cheaper eligible model exists", () => {
    const onlyFlagship = fixtureCatalogue([
      fixtureModel({ id: "openai:flagship", tier: "flagship", input: "1.00", output: "2.00" }),
    ]);
    const scenario = calculateLineScenario(
      fixtureLine({ qualityRequirement: "must_stay_frontier" }),
      onlyFlagship,
      { ...FULL_POLICY, routingEasyShare: 0, committedCapacityDiscount: 0 },
    );
    expect(scenario.recommendedModelId).toBe("openai:flagship");
    expect(scenario.leverSavingsMicros.downgrade).toBe(0n);
    expect(scenario.monthlySavingsMicros).toBe(0n);
    expect(scenario.routingModelId).toBeNull();
  });

  it("aggregates multiple workload lines and labels high vs low savings states", () => {
    const lines = createSampleLines();
    const result = calculateOptimization(lines);
    expect(result.lines).toHaveLength(2);
    const baseline = result.lines.reduce((sum, line) => sum + line.baselineMonthlyMicros, 0n);
    const optimized = result.lines.reduce((sum, line) => sum + line.optimizedMonthlyMicros, 0n);
    expect(result.baselineMonthlyMicros).toBe(baseline);
    expect(result.optimizedMonthlyMicros).toBe(optimized);
    expect(result.monthlySavingsMicros).toBe(baseline - optimized);
    expect(result.annualSavingsMicros).toBe(result.monthlySavingsMicros * 12n);
    expect(result.savingsState).toBe("high"); // sample workload is designed to exceed $1,000/mo
    assertLeverSumTelescopes(result);

    const efficient = calculateOptimization(
      [
        fixtureLine({
          requestsPerMonth: 10,
          inputTokensPerRequest: 100,
          outputTokensPerRequest: 20,
          qualityRequirement: "must_stay_frontier",
        }),
      ],
      catalogue,
      FullPolicyNoRouting(),
    );
    expect(efficient.savingsState).toBe("low");
  });

  it("supports real catalogue models across all six providers", () => {
    const providers = new Set(PRICING_CATALOGUE.models.map((m) => m.providerId));
    expect(providers).toEqual(
      new Set(["openai", "anthropic", "google", "mistral", "deepseek", "together"]),
    );
    for (const model of PRICING_CATALOGUE.models) {
      const line = fixtureLine({
        providerId: model.providerId,
        modelId: model.id,
        requestsPerMonth: 10_000,
        inputTokensPerRequest: 1_000,
        outputTokensPerRequest: 300,
        qualityRequirement: "good_enough",
        repeatedPrefixShare: 0.3,
        batchEligibleShare: 0.2,
      });
      const scenario = calculateLineScenario(line);
      expect(scenario.baselineMonthlyMicros).toBeGreaterThan(0n);
      expect(scenario.optimizedMonthlyMicros).toBeLessThanOrEqual(scenario.baselineMonthlyMicros);
      expect(scenario.alternatives.length).toBeLessThanOrEqual(3);
      assertLeverSumTelescopes(scenario);
    }
  });

  it("formats exact micro-dollar money and parses prices without floats", () => {
    expect(parseUsdToMicros("0.0375")).toBe(37_500n);
    expect(parseUsdToMicros("8.00")).toBe(8_000_000n);
    expect(formatUsd(1_234_567_890n)).toBe("$1,234.57");
    expect(shareToBps(0.125)).toBe(1_250n);
    expect(picosToMicros(1_500_000n)).toBe(2n);
    // 100M tokens * 37,500 pico/token = 3.75e12 pico = $3.75
    expect(picosToMicros(100_000_000n * 37_500n)).toBe(3_750_000n);
  });
});

function FullPolicyNoRouting() {
  return {
    ...FULL_POLICY,
    routingEasyShare: 0,
    cacheWriteShare: 0.1,
    committedCapacityDiscount: 0,
  };
}
