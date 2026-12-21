/**
 * Exact currency helpers.
 *
 * Canonical money type: integer micro-dollars (1 USD = 1,000,000 micros).
 * Internal cost calculations use pico-dollars to preserve sub-micro price
 * precision (e.g. $0.0375 per million tokens) until each scenario is rounded
 * once to micros. No binary floating point is used for money.
 */
export type Micros = bigint;
export type Picos = bigint;

export const MICROS_PER_USD = 1_000_000n;
export const PICOS_PER_USD = 1_000_000_000_000n;
export const PICOS_PER_MICRO = 1_000_000n;
export const BPS_DENOMINATOR = 10_000n;

/** Parse a non-negative USD decimal string (max 6 dp) to integer micros. */
export function parseUsdToMicros(value: string): Micros {
  const normalized = value.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(normalized)) {
    throw new Error(`Invalid USD amount: ${value}`);
  }
  const [whole, fraction = ""] = normalized.split(".");
  return BigInt(whole) * MICROS_PER_USD + BigInt(fraction.padEnd(6, "0"));
}

/** Parse a share (0..1) to basis points, rounded to the nearest bp. */
export function shareToBps(share: number): bigint {
  if (!Number.isFinite(share) || share < 0 || share > 1) {
    throw new Error(`Invalid share: ${share}`);
  }
  return BigInt(Math.round(share * 10_000));
}

/** Round a non-negative rational a / b to the nearest integer (half up). */
export function divRound(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new Error("Denominator must be positive");
  const negative = numerator < 0n;
  const abs = negative ? -numerator : numerator;
  const rounded = (abs * 2n + denominator) / (denominator * 2n);
  return negative ? -rounded : rounded;
}

export function picosToMicros(picos: Picos): Micros {
  return divRound(picos, PICOS_PER_MICRO);
}

export function microsToPicos(micros: Micros): Picos {
  return micros * PICOS_PER_MICRO;
}

/**
 * Convert a USD-per-million-tokens price string into pico-dollars per token.
 * $X / 1M tokens = X micro-dollars per 1M tokens = X pico-dollars per token.
 */
export function usdPerMillionToPicoPerToken(price: string): bigint {
  return parseUsdToMicros(price);
}

export function formatUsd(micros: Micros, options: { cents?: boolean } = {}): string {
  const cents = options.cents ?? true;
  const negative = micros < 0n;
  const abs = negative ? -micros : micros;
  if (cents) {
    const totalCents = divRound(abs, 10_000n);
    const dollars = totalCents / 100n;
    const remainder = (totalCents % 100n).toString().padStart(2, "0");
    return `${negative ? "-" : ""}$${groupDigits(dollars)}.${remainder}`;
  }
  const dollars = divRound(abs, MICROS_PER_USD);
  return `${negative ? "-" : ""}$${groupDigits(dollars)}`;
}

/** Compact whole-dollar formatting for charts and narrow cards. */
export function formatUsdCompact(micros: Micros): string {
  const negative = micros < 0n;
  const abs = negative ? -micros : micros;
  const dollars = divRound(abs, MICROS_PER_USD);
  const sign = negative ? "-" : "";
  if (dollars >= 1_000_000n) {
    return `${sign}$${formatOneDecimal(dollars, 1_000_000n)}M`;
  }
  if (dollars >= 1_000n) {
    return `${sign}$${formatOneDecimal(dollars, 1_000n)}k`;
  }
  return `${sign}$${groupDigits(dollars)}`;
}

function formatOneDecimal(amount: bigint, unit: bigint): string {
  const tenths = divRound(amount * 10n, unit);
  const whole = tenths / 10n;
  const frac = tenths % 10n;
  return frac === 0n ? whole.toString() : `${whole}.${frac}`;
}

function groupDigits(value: bigint): string {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Exact decimal string for a price per million tokens, trimming trailing zeros. */
export function formatPricePerMillion(price: string | undefined): string {
  if (!price) return "—";
  return `$${price}`;
}

/** Apply a basis-point fraction and return pico-dollars (rounded half up). */
export function applyBps(picos: Picos, bps: bigint): Picos {
  return divRound(picos * bps, BPS_DENOMINATOR);
}

export function formatSharePercent(share: number): string {
  return `${Math.round(share * 100)}%`;
}
