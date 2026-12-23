import {
  intakeRequestSchema,
  intakeResultSchema,
  type IntakeErrorCode,
} from "@/domain/intake/schema";
import { getConfig } from "@/server/config";
import { extractWorkloadWithFallback } from "@/server/ai/intake";
import { resolveProviderChain } from "@/server/ai/provider-manager";
import { AIProviderError } from "@/server/ai/types";
import { getRequestId, jsonError, jsonOk, logServerEvent, readJsonBody } from "@/server/http";
import { rateLimitKey } from "@/server/security/client-ip";
import { getRateLimiter } from "@/server/security/rate-limit";
import {
  computeLlmCostMicros,
  computeReservationMicros,
  getDailyBudgetCapMicros,
  getDailyBudgetService,
  type DailyBudgetService,
} from "@/server/security/daily-budget";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

  let config;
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

  // 2. Per-IP rate limit (shared store; fail closed when unavailable).
  const limiter = getRateLimiter();
  if (!limiter) {
    return intakeErrorResponse(
      "service_unavailable",
      "Plain-English intake is not available because abuse protection is not configured. Use the manual form instead.",
      503,
      requestId,
    );
  }
  let limitResult;
  try {
    limitResult = await limiter.consume(
      rateLimitKey("intake", request.headers, config),
      config.RATE_LIMIT_MAX_REQUESTS,
      config.RATE_LIMIT_WINDOW_SECONDS,
    );
  } catch {
    return intakeErrorResponse(
      "service_unavailable",
      "Plain-English intake is temporarily unavailable because abuse protection could not be checked. Use the manual form instead.",
      503,
      requestId,
    );
  }
  if (!limitResult.allowed) {
    return intakeErrorResponse(
      "rate_limited",
      "Too many intake requests from this network. Wait a few minutes or use the manual form.",
      429,
      requestId,
      limitResult.retryAfterSeconds,
    );
  }

  // 3. Resolve the provider chain. Gemini is optional; the deterministic
  // extractive fallback lets intake work without a paid LLM key while still
  // failing with an explicit insufficient-context message when facts are absent.
  const chain = resolveProviderChain(config);
  const geminiConfigured = chain.includes("gemini") && Boolean(config.GEMINI_API_KEY);
  const extractiveAvailable = chain.includes("extractive");
  if (!geminiConfigured && !extractiveAvailable) {
    return intakeErrorResponse(
      "ai_not_configured",
      "Plain-English intake is not configured on this deployment. Use the manual workload form instead.",
      503,
      requestId,
    );
  }

  // 4. When Gemini can be called, atomically reserve worst-case LLM spend.
  // Fail closed when budget accounting is unavailable; the extractive fallback
  // makes no paid API call, so it needs no budget reservation.
  let budget: DailyBudgetService | null = null;
  let reservationId: string | null = null;
  if (geminiConfigured) {
    budget = getDailyBudgetService();
    if (!budget) {
      return intakeErrorResponse(
        "budget_unavailable",
        "The daily LLM budget cannot be verified right now, so no AI request was made. Use the manual form instead.",
        503,
        requestId,
      );
    }
    const estimateMicros = computeReservationMicros(config);
    const capMicros = getDailyBudgetCapMicros(config);
    let reservation;
    try {
      reservation = await budget.reserve(estimateMicros, capMicros);
    } catch {
      return intakeErrorResponse(
        "budget_unavailable",
        "The daily LLM budget cannot be verified right now, so no AI request was made. Use the manual form instead.",
        503,
        requestId,
      );
    }
    if (!reservation.allowed || !reservation.reservationId) {
      logServerEvent("intake.budget_exhausted", {
        requestId,
        estimateMicros: estimateMicros.toString(),
        capMicros: capMicros.toString(),
      });
      return intakeErrorResponse(
        "budget_exhausted",
        "The daily LLM budget is exhausted right now. Manual entry and deterministic calculations are still available.",
        429,
        requestId,
      );
    }
    reservationId = reservation.reservationId;
  }

  const settle = async (actualMicros: bigint): Promise<void> => {
    if (!budget || !reservationId) return;
    await settleSafely(budget, reservationId, actualMicros, requestId);
  };

  // 5. Call the routed AI pipeline (Gemini primary, extractive fallback).
  try {
    const extraction = await extractWorkloadWithFallback(parsedRequest.data.description, {
      config,
    });
    const validated = intakeResultSchema.safeParse(extraction.result);
    if (!validated.success) {
      await settle(0n);
      return intakeErrorResponse(
        "ai_invalid_output",
        "The AI response could not be validated. Your description is preserved; use the manual form to continue.",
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
    // The model/fallback call failed: release any reservation (no billable usage).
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
        "The AI intake timed out. Your description is preserved; use the manual form to continue.",
        504,
        requestId,
      );
    }
    if (code === "invalid_output") {
      return intakeErrorResponse(
        "ai_invalid_output",
        "The AI response could not be validated. Your description is preserved; use the manual form to continue.",
        502,
        requestId,
      );
    }
    if (code === "insufficient_context") {
      const message =
        error instanceof AIProviderError && error.message
          ? error.message
          : "There is not enough explicit workload information to draft fields confidently. Use the manual form to continue.";
      return intakeErrorResponse("ai_insufficient_context", message, 422, requestId);
    }
    if (code === "not_configured") {
      return intakeErrorResponse(
        "ai_not_configured",
        "Plain-English intake is not configured on this deployment. Use the manual workload form instead.",
        503,
        requestId,
      );
    }
    return intakeErrorResponse(
      "ai_unavailable",
      "The AI intake service is temporarily unavailable. Your description is preserved; use the manual form to continue.",
      503,
      requestId,
    );
  }
}
