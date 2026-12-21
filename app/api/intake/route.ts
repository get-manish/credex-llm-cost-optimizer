import {
  intakeRequestSchema,
  intakeResultSchema,
  type IntakeErrorCode,
} from "@/domain/intake/schema";
import { getConfig } from "@/server/config";
import { IntakeServiceError, extractWorkloadFromDescription } from "@/server/ai/intake";
import { getRequestId, jsonError, jsonOk, logServerEvent, readJsonBody } from "@/server/http";
import { rateLimitKey } from "@/server/security/client-ip";
import { getRateLimiter } from "@/server/security/rate-limit";
import {
  BudgetUnavailableError,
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

  // 3. Check LLM configuration before reserving budget.
  if (!config.GEMINI_API_KEY) {
    return intakeErrorResponse(
      "ai_not_configured",
      "Plain-English intake is not configured on this deployment. Use the manual workload form instead.",
      503,
      requestId,
    );
  }

  // 4. Atomically reserve worst-case LLM spend. Fail closed when unavailable.
  const budget = getDailyBudgetService();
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
  } catch (error) {
    if (error instanceof BudgetUnavailableError || error instanceof Error) {
      return intakeErrorResponse(
        "budget_unavailable",
        "The daily LLM budget cannot be verified right now, so no AI request was made. Use the manual form instead.",
        503,
        requestId,
      );
    }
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
      "The daily AI intake budget has been reached. Manual entry and deterministic calculations are still available.",
      429,
      requestId,
    );
  }
  const reservationId = reservation.reservationId;

  // 5. Call the LLM with strict schema, timeout, bounded output.
  try {
    const { result, usage } = await extractWorkloadFromDescription(parsedRequest.data.description, {
      config,
    });
    const validated = intakeResultSchema.safeParse(result);
    if (!validated.success) {
      await settleSafely(budget, reservationId, 0n, requestId);
      return intakeErrorResponse(
        "ai_invalid_output",
        "The AI response could not be validated. Your description is preserved; use the manual form to continue.",
        502,
        requestId,
      );
    }

    const actualMicros = computeLlmCostMicros(usage, config);
    await settleSafely(budget, reservationId, actualMicros, requestId);
    logServerEvent("intake.success", {
      requestId,
      lineCount: validated.data.lines.length,
      durationMs: Date.now() - startedAt,
      actualMicros: actualMicros.toString(),
    });
    const success = { ok: true as const, data: validated.data, requestId };
    return jsonOk(success.data, requestId, 200);
  } catch (error) {
    // The model call failed: release the reservation (no billable usage known).
    await settleSafely(budget, reservationId, 0n, requestId);
    logServerEvent("intake.failure", {
      requestId,
      durationMs: Date.now() - startedAt,
      code: error instanceof IntakeServiceError ? error.code : "ai_unavailable",
    });

    if (error instanceof IntakeServiceError) {
      if (error.code === "ai_timeout") {
        return intakeErrorResponse(
          "ai_timeout",
          "The AI intake timed out. Your description is preserved; use the manual form to continue.",
          504,
          requestId,
        );
      }
      if (error.code === "ai_invalid_output") {
        return intakeErrorResponse(
          "ai_invalid_output",
          "The AI response could not be validated. Your description is preserved; use the manual form to continue.",
          502,
          requestId,
        );
      }
      if (error.code === "ai_not_configured") {
        return intakeErrorResponse(
          "ai_not_configured",
          "Plain-English intake is not configured on this deployment. Use the manual workload form instead.",
          503,
          requestId,
        );
      }
    }
    return intakeErrorResponse(
      "ai_unavailable",
      "The AI intake service is temporarily unavailable. Your description is preserved; use the manual form to continue.",
      503,
      requestId,
    );
  }
}
