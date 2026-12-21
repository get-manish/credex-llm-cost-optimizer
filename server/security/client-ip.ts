import { createHash } from "node:crypto";
import type { AppConfig } from "@/server/config";

/**
 * Resolve the client IP using deployment headers we trust.
 *
 * - Vercel sets `x-vercel-forwarded-for` (preferred) and `x-real-ip`.
 * - Self-hosted proxies can opt in with TRUST_PROXY_HEADERS=true to trust
 *   `x-forwarded-for`.
 * - Never trust arbitrary forwarding headers by default.
 */
export function resolveClientIp(headers: Headers, config: AppConfig): string {
  const vercelForwarded = headers.get("x-vercel-forwarded-for");
  if (vercelForwarded) return firstIp(vercelForwarded);

  const realIp = headers.get("x-real-ip");
  if (realIp) return firstIp(realIp);

  if (config.TRUST_PROXY_HEADERS === "true") {
    const forwarded = headers.get("x-forwarded-for");
    if (forwarded) return firstIp(forwarded);
  }
  return "unknown";
}

function firstIp(value: string): string {
  const first = value.split(",")[0]?.trim() ?? "";
  // Basic sanity bound; do not try to normalise IPv6 forms.
  return first.slice(0, 64) || "unknown";
}

/**
 * Hash the IP before using it as a rate-limit key or storing it, so the
 * database never needs raw client IP addresses.
 */
export function rateLimitKey(scope: string, headers: Headers, config: AppConfig): string {
  const ip = resolveClientIp(headers, config);
  const salt = config.RATE_LIMIT_SALT || "credex-rate-limit";
  const digest = createHash("sha256").update(`${ip}:${salt}`).digest("hex");
  return `${scope}:${digest}`;
}
