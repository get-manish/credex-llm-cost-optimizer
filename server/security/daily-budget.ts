import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { divRound, parseUsdToMicros, type Micros } from "@/domain/money";
import { getConfig, type AppConfig } from "@/server/config";
import { getSupabaseAdmin } from "@/server/db/supabase";

export class BudgetUnavailableError extends Error {
  constructor(message = "Daily LLM budget accounting is unavailable") {
    super(message);
    this.name = "BudgetUnavailableError";
  }
}

export type BudgetReservation = {
  allowed: boolean;
  reservationId: string | null;
  dayUtc: string;
};

export interface DailyBudgetService {
  reserve(estimateMicros: Micros, capMicros: Micros): Promise<BudgetReservation>;
  settle(reservationId: string, actualMicros: Micros): Promise<void>;
}

/** Pure cap check used by the SQL function and by unit tests. */
export function canReserveBudget(input: {
  spentMicros: bigint;
  reservedMicros: bigint;
  estimateMicros: bigint;
  capMicros: bigint;
}): boolean {
  if (input.estimateMicros < 0n || input.spentMicros < 0n || input.reservedMicros < 0n) {
    return false;
  }
  return input.spentMicros + input.reservedMicros + input.estimateMicros <= input.capMicros;
}

/**
 * Worst-case reservation for one intake call. Bounds the input prompt by
 * characters (2 tokens/char + 2,500 prompt/format overhead) and the output by
 * the hard `max_output_tokens` setting. Reserving the worst case before the
 * call is what makes the daily cap safe under concurrent requests.
 */
export function computeReservationMicros(config: AppConfig): bigint {
  const inputTokenUpperBound = BigInt(config.LLM_MAX_INPUT_CHARS * 2 + 2_500);
  const outputTokenUpperBound = BigInt(config.LLM_MAX_OUTPUT_TOKENS);
  const inputRate = parseUsdToMicros(config.LLM_INPUT_USD_PER_MILLION);
  const outputRate = parseUsdToMicros(config.LLM_OUTPUT_USD_PER_MILLION);
  const inputCost = divRound(inputTokenUpperBound * inputRate, 1_000_000n);
  const outputCost = divRound(outputTokenUpperBound * outputRate, 1_000_000n);
  return inputCost + outputCost;
}

/** Reconcile actual token usage against configured intake rates. */
export function computeLlmCostMicros(
  usage: { inputTokens: number; outputTokens: number },
  config: AppConfig,
): bigint {
  const inputRate = parseUsdToMicros(config.LLM_INPUT_USD_PER_MILLION);
  const outputRate = parseUsdToMicros(config.LLM_OUTPUT_USD_PER_MILLION);
  const inputCost = divRound(BigInt(Math.max(0, usage.inputTokens)) * inputRate, 1_000_000n);
  const outputCost = divRound(BigInt(Math.max(0, usage.outputTokens)) * outputRate, 1_000_000n);
  return inputCost + outputCost;
}

const reserveRowSchema = z.object({
  allowed: z.boolean(),
  reservation_id: z.string().uuid().nullable(),
  day_utc: z.string(),
});

export class SupabaseDailyBudgetService implements DailyBudgetService {
  constructor(private readonly client: SupabaseClient) {}

  async reserve(estimateMicros: Micros, capMicros: Micros): Promise<BudgetReservation> {
    const { data, error } = await this.client.rpc("reserve_llm_budget", {
      p_estimate_micros: Number(estimateMicros),
      p_cap_micros: Number(capMicros),
    });
    if (error) throw new BudgetUnavailableError();
    const row = Array.isArray(data) ? data[0] : data;
    const parsed = reserveRowSchema.safeParse(row);
    if (!parsed.success) throw new BudgetUnavailableError("Invalid budget reservation response");
    if (parsed.data.allowed && !parsed.data.reservation_id) {
      throw new BudgetUnavailableError("Budget reservation missing identifier");
    }
    return {
      allowed: parsed.data.allowed,
      reservationId: parsed.data.reservation_id,
      dayUtc: parsed.data.day_utc,
    };
  }

  async settle(reservationId: string, actualMicros: Micros): Promise<void> {
    const { error } = await this.client.rpc("settle_llm_budget", {
      p_reservation_id: reservationId,
      p_actual_micros: Number(actualMicros),
    });
    if (error) throw new BudgetUnavailableError("Failed to settle budget reservation");
  }
}

/**
 * Returns the shared budget service. Returns null if Supabase is not
 * configured; callers MUST fail closed and must not call the LLM.
 */
export function getDailyBudgetService(): DailyBudgetService | null {
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  return new SupabaseDailyBudgetService(admin);
}

export function getDailyBudgetCapMicros(config: AppConfig = getConfig()): bigint {
  return config.LLM_DAILY_BUDGET_MICROS;
}
