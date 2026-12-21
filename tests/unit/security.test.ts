import { describe, expect, it } from "vitest";
import { parseUsdToMicros } from "@/domain/money";
import {
  InMemoryRateLimiter,
  RateLimiterUnavailableError,
  SupabaseRateLimiter,
} from "@/server/security/rate-limit";
import { rateLimitKey, resolveClientIp } from "@/server/security/client-ip";
import {
  canReserveBudget,
  computeLlmCostMicros,
  computeReservationMicros,
} from "@/server/security/daily-budget";
import type { SupabaseClient } from "@supabase/supabase-js";
import { testConfig } from "./test-config";

describe("hard daily LLM budget cap", () => {
  it("allows a reservation only when spent + reserved + estimate stays within the cap", () => {
    const cap = parseUsdToMicros("5.00");
    expect(
      canReserveBudget({
        spentMicros: 0n,
        reservedMicros: 0n,
        estimateMicros: 1_000_000n,
        capMicros: cap,
      }),
    ).toBe(true);
    expect(
      canReserveBudget({
        spentMicros: 4_000_000n,
        reservedMicros: 0n,
        estimateMicros: 1_000_000n,
        capMicros: cap,
      }),
    ).toBe(true);
    expect(
      canReserveBudget({
        spentMicros: 4_000_001n,
        reservedMicros: 0n,
        estimateMicros: 1_000_000n,
        capMicros: cap,
      }),
    ).toBe(false);
    // In-flight reservations count against the cap before the provider is called.
    expect(
      canReserveBudget({
        spentMicros: 2_500_000n,
        reservedMicros: 2_000_000n,
        estimateMicros: 500_001n,
        capMicros: cap,
      }),
    ).toBe(false);
    expect(
      canReserveBudget({
        spentMicros: 0n,
        reservedMicros: 0n,
        estimateMicros: -1n,
        capMicros: cap,
      }),
    ).toBe(false);
    expect(
      canReserveBudget({
        spentMicros: 0n,
        reservedMicros: 0n,
        estimateMicros: 5_000_001n,
        capMicros: cap,
      }),
    ).toBe(false);
  });

  it("serialises concurrent worst-case reservations against the $5 cap", () => {
    const config = testConfig();
    const cap = config.LLM_DAILY_BUDGET_MICROS;
    expect(cap).toBe(5_000_000n);
    const estimate = computeReservationMicros(config);
    // Defaults: (1200*2 + 2500) input tokens at $0.30/M + 1200 output tokens at $2.50/M.
    expect(estimate).toBe(4_470n);

    let reserved = 0n;
    let allowedCount = 0;
    let deniedCount = 0;
    for (let i = 0; i < 1500; i += 1) {
      if (
        canReserveBudget({
          spentMicros: 0n,
          reservedMicros: reserved,
          estimateMicros: estimate,
          capMicros: cap,
        })
      ) {
        reserved += estimate;
        allowedCount += 1;
      } else {
        deniedCount += 1;
      }
    }
    expect(allowedCount).toBe(1118); // 1118 * 4,470 = 4,997,460 <= 5,000,000
    expect(deniedCount).toBe(382);
    expect(reserved).toBeLessThanOrEqual(cap);
  });

  it("computes the reservation from configured rates and token bounds", () => {
    const config = testConfig({
      LLM_MAX_INPUT_CHARS: 100,
      LLM_MAX_OUTPUT_TOKENS: 100,
      LLM_INPUT_USD_PER_MILLION: "1.00",
      LLM_OUTPUT_USD_PER_MILLION: "2.00",
    });
    // (100*2 + 2500) * $1/M = 2700 micros; 100 * $2/M = 200 micros.
    expect(computeReservationMicros(config)).toBe(2_900n);
  });

  it("reconciles actual token usage in exact micro-dollars", () => {
    const config = testConfig({
      LLM_INPUT_USD_PER_MILLION: "1.50",
      LLM_OUTPUT_USD_PER_MILLION: "7.50",
    });
    // 1500 * $1.50/M = 2250 micros; 300 * $7.50/M = 2250 micros.
    expect(computeLlmCostMicros({ inputTokens: 1_500, outputTokens: 300 }, config)).toBe(4_500n);
    expect(computeLlmCostMicros({ inputTokens: 0, outputTokens: 0 }, config)).toBe(0n);
    // Negative usage can never reduce recorded spend.
    expect(computeLlmCostMicros({ inputTokens: -100, outputTokens: -100 }, config)).toBe(0n);
  });

  it("fails closed when the Supabase budget RPC errors or returns malformed data", async () => {
    const errorClient = {
      rpc: async () => ({ data: null, error: { message: "db down" } }),
    } as unknown as SupabaseClient;
    const badClient = {
      rpc: async () => ({
        data: [{ allowed: true, reservation_id: null, day_utc: "2026-12-22" }],
        error: null,
      }),
    } as unknown as SupabaseClient;
    const { SupabaseDailyBudgetService } = await import("@/server/security/daily-budget");
    const { BudgetUnavailableError } = await import("@/server/security/daily-budget");

    await expect(
      new SupabaseDailyBudgetService(errorClient).reserve(16_350n, 5_000_000n),
    ).rejects.toBeInstanceOf(BudgetUnavailableError);
    await expect(
      new SupabaseDailyBudgetService(badClient).reserve(16_350n, 5_000_000n),
    ).rejects.toBeInstanceOf(BudgetUnavailableError);
  });
});

describe("per-IP rate limiting and key privacy", () => {
  it("allows up to the limit in a window, rejects excess, and resets after the window", async () => {
    let now = 1_000_000;
    const limiter = new InMemoryRateLimiter(() => now);
    for (let i = 0; i < 3; i += 1) {
      const result = await limiter.consume("intake:abc", 3, 60);
      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(2 - i);
    }
    const blocked = await limiter.consume("intake:abc", 3, 60);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // Other keys are unaffected.
    expect((await limiter.consume("leads:abc", 3, 60)).allowed).toBe(true);

    now += 60_001;
    const afterWindow = await limiter.consume("intake:abc", 3, 60);
    expect(afterWindow.allowed).toBe(true);
    expect(afterWindow.remaining).toBe(2);
  });

  it("handles concurrent requests atomically within a single process", async () => {
    const limiter = new InMemoryRateLimiter(() => 5_000);
    const results = await Promise.all(
      Array.from({ length: 8 }, () => limiter.consume("leads:same-ip", 3, 60)),
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(3);
    expect(results.filter((r) => !r.allowed)).toHaveLength(5);
  });

  it("fails closed when the Supabase rate-limit RPC errors", async () => {
    const client = {
      rpc: async () => ({ data: null, error: { message: "unavailable" } }),
    } as unknown as SupabaseClient;
    await expect(
      new SupabaseRateLimiter(client).consume("intake:key", 5, 60),
    ).rejects.toBeInstanceOf(RateLimiterUnavailableError);
  });

  it("uses trusted proxy headers only and hashes raw IPs out of storage keys", () => {
    const untrusted = testConfig({ TRUST_PROXY_HEADERS: "false", RATE_LIMIT_SALT: "test-pepper" });
    const headers = new Headers({
      "x-vercel-forwarded-for": "203.0.113.9, 10.0.0.1",
      "x-real-ip": "198.51.100.1",
      "x-forwarded-for": "192.0.2.1",
    });
    expect(resolveClientIp(headers, untrusted)).toBe("203.0.113.9");

    const xffOnly = new Headers({ "x-forwarded-for": "192.0.2.1" });
    expect(resolveClientIp(xffOnly, untrusted)).toBe("unknown");
    const trusted = testConfig({ TRUST_PROXY_HEADERS: "true", RATE_LIMIT_SALT: "test-pepper" });
    expect(resolveClientIp(xffOnly, trusted)).toBe("192.0.2.1");

    const key = rateLimitKey("intake", headers, untrusted);
    expect(key.startsWith("intake:")).toBe(true);
    expect(key).not.toContain("203.0.113.9");
    expect(key).toHaveLength("intake:".length + 64);
    // Deterministic for the same IP + salt, different across scopes and salts.
    expect(rateLimitKey("intake", headers, untrusted)).toBe(key);
    expect(rateLimitKey("leads", headers, untrusted)).not.toBe(key);
    const otherSalt = testConfig({ TRUST_PROXY_HEADERS: "false", RATE_LIMIT_SALT: "other" });
    expect(rateLimitKey("intake", headers, otherSalt)).not.toBe(key);
  });
});
