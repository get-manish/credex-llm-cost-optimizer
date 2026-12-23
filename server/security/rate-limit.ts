import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getConfig } from "@/server/config";
import { getSupabaseAdmin } from "@/server/db/supabase";

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: string;
};

export interface RateLimiter {
  consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult>;
}

export class RateLimiterUnavailableError extends Error {
  constructor(message = "Rate limiter unavailable") {
    super(message);
    this.name = "RateLimiterUnavailableError";
  }
}

/**
 * Fixed-window in-memory limiter. Suitable for unit tests and single-process
 * local development only (explicit opt-in via ALLOW_IN_MEMORY_RATE_LIMIT).
 */
export class InMemoryRateLimiter implements RateLimiter {
  private buckets = new Map<string, { windowStartMs: number; count: number }>();
  private now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  async consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const nowMs = this.now();
    const windowMs = windowSeconds * 1000;
    const existing = this.buckets.get(key);

    if (!existing || nowMs - existing.windowStartMs >= windowMs) {
      this.buckets.set(key, { windowStartMs: nowMs, count: 1 });
      return {
        allowed: true,
        limit,
        remaining: Math.max(0, limit - 1),
        retryAfterSeconds: 0,
        resetAt: new Date(nowMs + windowMs).toISOString(),
      };
    }

    if (existing.count >= limit) {
      const retryAfterMs = existing.windowStartMs + windowMs - nowMs;
      return {
        allowed: false,
        limit,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
        resetAt: new Date(existing.windowStartMs + windowMs).toISOString(),
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - existing.count),
      retryAfterSeconds: 0,
      resetAt: new Date(existing.windowStartMs + windowMs).toISOString(),
    };
  }

  reset(): void {
    this.buckets.clear();
  }
}

const rpcRateLimitRowSchema = z.object({
  allowed: z.boolean(),
  remaining: z.number().int(),
  retry_after_seconds: z.number().int(),
  reset_at: z.string(),
});

export class SupabaseRateLimiter implements RateLimiter {
  constructor(private readonly client: SupabaseClient) {}

  async consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const { data, error } = await this.client.rpc("consume_rate_limit", {
      p_key: key,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (error) throw new RateLimiterUnavailableError("Rate limiter RPC failed");
    const row = Array.isArray(data) ? data[0] : data;
    const parsed = rpcRateLimitRowSchema.safeParse(row);
    if (!parsed.success)
      throw new RateLimiterUnavailableError("Rate limiter returned an invalid response");
    return {
      allowed: parsed.data.allowed,
      limit,
      remaining: parsed.data.remaining,
      retryAfterSeconds: parsed.data.retry_after_seconds,
      resetAt: parsed.data.reset_at,
    };
  }
}

let devInMemoryLimiter: InMemoryRateLimiter | null = null;
let localFallbackLimiter: InMemoryRateLimiter | null = null;

/**
 * Returns the configured shared rate limiter, or null when none is available.
 * Callers should use the always-available local fallback limiter rather than
 * failing closed and disabling deterministic local extraction.
 */
export function getRateLimiter(): RateLimiter | null {
  const config = getConfig();
  const admin = getSupabaseAdmin();
  if (admin) return new SupabaseRateLimiter(admin);
  if (config.ALLOW_IN_MEMORY_RATE_LIMIT === "true") {
    if (!devInMemoryLimiter) devInMemoryLimiter = new InMemoryRateLimiter();
    return devInMemoryLimiter;
  }
  return null;
}

/**
 * Process-local fixed-window limiter used as a basic abuse-resistance
 * safeguard when the remote/shared limiter is unavailable or unconfigured.
 * It never performs network I/O, so local extraction stays available during
 * an abuse-protection outage. In multi-instance deployments it throttles per
 * instance; the shared limiter remains preferred when healthy.
 */
export function getLocalFallbackRateLimiter(): RateLimiter {
  if (!localFallbackLimiter) localFallbackLimiter = new InMemoryRateLimiter();
  return localFallbackLimiter;
}

export function resetDevRateLimiterForTests(): void {
  devInMemoryLimiter = null;
  localFallbackLimiter = null;
}
