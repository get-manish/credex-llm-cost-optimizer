import {
  intakeRequestSchema,
  intakeResultSchema,
  type IntakeErrorCode,
} from "@/domain/intake/schema";
import { getConfig, type AppConfig } from "@/server/config";
import { extractWorkloadWithFallback } from "@/server/ai/intake";
import { resolveProviderChain } from "@/server/ai/provider-manager";
import { AIProviderError } from "@/server/ai/types";
import { getRequestId, jsonError, jsonOk, logServerEvent, readJsonBody } from "@/server/http";
import { rateLimitKey } from "@/server/security/client-ip";
import {
  getLocalFallbackRateLimiter,
  getRateLimiter,
  type RateLimitResult,
  type RateLimiter,
} from "@/server/security/rate-limit";
import {
  computeLlmCostMicros,
  computeReservationMicros,
  getDailyBudgetCapMicros,
  getDailyBudgetService,
  type DailyBudgetService,
} from "@/server/security/daily-budget";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_BODY_BYTES = 8_000;
const MANUAL_FALLBACK = "manual" as const;

function intakeErrorResponse(
  code:
    | IntakeErrorCode
    | "rate_limited"
    | "budget_exhausted"
    | "budget_unavailable"
    | "invalid_request"
    | "internal_error"
    | "service_unavailable",
  message: string,
  status: number,
  requestId: string,
  retryAfterSeconds?: number,
) {
  const mappedCode = code === "service_unavailable" ? "ai_unavailable" : code;
  return jsonError(mappedCode, message, status, requestId, {
    fallback: MANUAL_FALLBACK,
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
  });
}

async function settleSafely(
  budget: DailyBudgetService,
  reservationId: string,
  actualMicros: bigint,
  requestId: string,
): Promise<void> {
  try {
    await budget.settle(reservationId, actualMicros);
  } catch {
    logServerEvent("intake.budget_settle_failed", { requestId });
  }
}

/**
 * Apply rate limiting without making the local extractive engine depend on a
 * remote abuse-protection service. Healthy shared limiters are preferred; if
 * the limiter is missing or errors, a process-local fixed-window limiter takes
 * over so malformed/abusive traffic is still throttled and normal drafts work.
 */
async function consumeIntakeRateLimit(
  request: Request,
  config: AppConfig,
  requestId: string,
): Promise<RateLimitResult> {
  const key = rateLimitKey("intake", request.headers, config);
  const limit = config.RATE_LIMIT_MAX_REQUESTS;
  const windowSeconds = config.RATE_LIMIT_WINDOW_SECONDS;

  let shared: RateLimiter | null = null;
  try {
    shared = getRateLimiter();
  } catch {
    logServerEvent("intake.rate_limit_fallback", { requestId, reason: "lookup_error" });
  }

  if (shared) {
    try {
      return await shared.consume(key, limit, windowSeconds);
    } catch {
      logServerEvent("intake.rate_limit_fallback", { requestId, reason: "remote_error" });
    }
  } else {
    logServerEvent("intake.rate_limit_fallback", { requestId, reason: "not_configured" });
  }

  // In-memory fallback never performs network I/O. It provides basic
  // abuse-resistant throttling per server instance while local extraction
  // continues to work during an abuse-protection outage.
  return getLocalFallbackRateLimiter().consume(key, limit, windowSeconds);
}

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  const startedAt = Date.now();

  // 1. Content type, size limit, and Zod request validation.
  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (!body.ok) {
    const status =
      body.code === "payload_too_large" ? 413 : body.code === "unsupported_media_type" ? 415 : 400;
    return intakeErrorResponse("invalid_request", body.message, status, requestId);
  }
  const parsedRequest = intakeRequestSchema.safeParse(body.value);
  if (!parsedRequest.success) {
    const message = parsedRequest.error.issues[0]?.message ?? "Request is invalid.";
    return intakeErrorResponse("invalid_request", message, 400, requestId);
  }

  let config: AppConfig;
  try {
    config = getConfig();
  } catch {
    return intakeErrorResponse(
      "internal_error",
      "The service is misconfigured. Use the manual workload form instead.",
      500,
      requestId,
    );
  }

  if (parsedRequest.data.description.length > config.LLM_MAX_INPUT_CHARS) {
    return intakeErrorResponse(
      "invalid_request",
      `Keep the description to ${config.LLM_MAX_INPUT_CHARS} characters or fewer.`,
      400,
      requestId,
    );
  }

  // 2. Per-IP rate limit with a local fallback (never blocks local extraction
  // just because the remote abuse-protection service is down).
  const limitResult = await consumeIntakeRateLimit(request, config, requestId);
  if (!limitResult.allowed) {
    return intakeErrorResponse(
      "rate_limited",
      "Too many intake requests from this network. Wait a few minutes or use the manual form.",
      429,
      requestId,
      limitResult.retryAfterSeconds,
    );
  }

  // 3. Provider selection: local deterministic engine is always available;
  // Gemini is an optional enhancement. When Gemini is unavailable, skipped,
  // rate-limited, timed out, or over budget, the request continues locally.
  const chain = resolveProviderChain(config);
  const geminiPlanned = chain[0] === "gemini" && Boolean(config.GEMINI_API_KEY);

  // 4. Atomically reserve worst-case LLM spend only before a planned Gemini
  // call. If budget accounting is unavailable or exhausted, fail closed for
  // paid AI spend (no Gemini call) while still serving the local draft.
  let budget: DailyBudgetService | null = null;
  let reservationId: string | null = null;
  let geminiAllowed = geminiPlanned;
  if (geminiPlanned) {
    budget = getDailyBudgetService();
    if (!budget) {
      geminiAllowed = false;
      logServerEvent("intake.gemini_skipped", { requestId, reason: "budget_unavailable" });
    } else {
      const estimateMicros = computeReservationMicros(config);
      const capMicros = getDailyBudgetCapMicros(config);
      try {
        const reservation = await budget.reserve(estimateMicros, capMicros);
        if (!reservation.allowed || !reservation.reservationId) {
          geminiAllowed = false;
          logServerEvent("intake.budget_exhausted", {
            requestId,
            estimateMicros: estimateMicros.toString(),
            capMicros: capMicros.toString(),
          });
        } else {
          reservationId = reservation.reservationId;
        }
      } catch {
        geminiAllowed = false;
        logServerEvent("intake.gemini_skipped", { requestId, reason: "budget_error" });
      }
    }
  }

  const settle = async (actualMicros: bigint): Promise<void> => {
    if (!budget || !reservationId) return;
    await settleSafely(budget, reservationId, actualMicros, requestId);
  };

  // 5. Extract workload fields: Gemini primary when allowed, deterministic
  // local extractive engine always available as the reliability layer.
  try {
    const extraction = await extractWorkloadWithFallback(parsedRequest.data.description, {
      config,
      geminiAllowed,
    });
    const validated = intakeResultSchema.safeParse(extraction.result);
    if (!validated.success) {
      await settle(0n);
      logServerEvent("intake.invalid_draft", {
        requestId,
        provider: extraction.provider,
      });
      return intakeErrorResponse(
        "ai_invalid_output",
        "The extracted draft could not be validated. Your description is preserved; use the manual form to continue.",
        502,
        requestId,
      );
    }

    const actualMicros =
      extraction.provider === "gemini" ? computeLlmCostMicros(extraction.usage, config) : 0n;
    await settle(actualMicros);
    logServerEvent("intake.success", {
      requestId,
      lineCount: validated.data.lines.length,
      durationMs: Date.now() - startedAt,
      actualMicros: actualMicros.toString(),
      provider: extraction.provider,
      fallbackUsed: extraction.fallbackUsed,
    });
    const providerMeta = {
      provider: extraction.provider,
      providerLabel: extraction.providerLabel,
      fallbackUsed: extraction.fallbackUsed,
      ...(extraction.model ? { model: extraction.model } : {}),
    };
    return jsonOk(validated.data, requestId, 200, {}, { provider: providerMeta });
  } catch (error) {
    // Release any unused reservation; no billable usage occurred.
    await settle(0n);
    const code = error instanceof AIProviderError ? error.code : "unavailable";
    logServerEvent("intake.failure", {
      requestId,
      durationMs: Date.now() - startedAt,
      code,
    });

    if (code === "timeout") {
      return intakeErrorResponse(
        "ai_timeout",
        "The AI request timed out before a draft could be created. Your description is preserved; use the manual form to continue.",
        504,
        requestId,
      );
    }
    if (code === "invalid_output") {
      return intakeErrorResponse(
        "ai_invalid_output",
        "The extracted draft could not be validated. Your description is preserved; use the manual form to continue.",
        502,
        requestId,
      );
    }
    if (code === "insufficient_context") {
      const message =
        error instanceof AIProviderError && error.message
          ? error.message
          : "There is not enough workload information to draft fields. Use the manual form to continue.";
      return intakeErrorResponse("ai_insufficient_context", message, 422, requestId);
    }
    return intakeErrorResponse(
      "ai_unavailable",
      "The workload draft could not be created right now. Your description is preserved; use the manual form to continue.",
      503,
      requestId,
    );
  }
}
