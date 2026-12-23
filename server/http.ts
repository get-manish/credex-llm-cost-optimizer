import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

export type ApiErrorCode =
  | "invalid_request"
  | "unsupported_media_type"
  | "payload_too_large"
  | "report_not_found"
  | "rate_limited"
  | "budget_exhausted"
  | "budget_unavailable"
  | "ai_unavailable"
  | "ai_timeout"
  | "ai_invalid_output"
  | "ai_not_configured"
  | "ai_insufficient_context"
  | "persistence_unavailable"
  | "service_unavailable"
  | "internal_error";

export function getRequestId(request: Request): string {
  const provided = request.headers.get("x-request-id");
  if (provided && /^[a-zA-Z0-9_-]{8,80}$/.test(provided)) return provided;
  return randomUUID();
}

export function jsonOk<T>(
  data: T,
  requestId: string,
  status = 200,
  extraHeaders: Record<string, string> = {},
  extraBody: Record<string, unknown> = {},
): NextResponse {
  return NextResponse.json(
    { ok: true, ...extraBody, data, requestId },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "X-Request-Id": requestId,
        ...extraHeaders,
      },
    },
  );
}

export function jsonError(
  code: ApiErrorCode,
  message: string,
  status: number,
  requestId: string,
  options: { fallback?: "manual"; retryAfterSeconds?: number } = {},
): NextResponse {
  const headers: Record<string, string> = {
    "Cache-Control": "no-store",
    "X-Request-Id": requestId,
  };
  if (options.retryAfterSeconds !== undefined) {
    headers["Retry-After"] = String(Math.max(1, Math.ceil(options.retryAfterSeconds)));
  }
  const body: Record<string, unknown> = {
    ok: false,
    error: {
      code,
      message,
      ...(options.fallback ? { fallback: options.fallback } : {}),
      requestId,
    },
  };
  return NextResponse.json(body, { status, headers });
}

export type BodyReadResult =
  | { ok: true; value: unknown }
  | {
      ok: false;
      code: "invalid_request" | "unsupported_media_type" | "payload_too_large";
      message: string;
    };

/**
 * Enforce JSON content type and a byte-size cap before parsing. Uses both the
 * Content-Length header (fast reject) and the actual UTF-8 byte length.
 */
export async function readJsonBody(request: Request, maxBytes: number): Promise<BodyReadResult> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return {
      ok: false,
      code: "unsupported_media_type",
      message: "Send requests with Content-Type: application/json.",
    };
  }
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return { ok: false, code: "payload_too_large", message: "Request body is too large." };
  }

  let text: string;
  try {
    text = await request.text();
  } catch {
    return { ok: false, code: "invalid_request", message: "Could not read the request body." };
  }
  if (new TextEncoder().encode(text).length > maxBytes) {
    return { ok: false, code: "payload_too_large", message: "Request body is too large." };
  }
  if (!text.trim()) {
    return { ok: false, code: "invalid_request", message: "Request body is empty." };
  }
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, code: "invalid_request", message: "Request body must be valid JSON." };
  }
}

/**
 * Safe structured server log. Callers must pass only non-PII fields (codes,
 * ids, counts, timings) — never raw descriptions, emails, or company names.
 */
export function logServerEvent(
  event: string,
  fields: Record<string, string | number | boolean | undefined>,
): void {
  const safe: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) safe[key] = typeof value === "string" ? value.slice(0, 200) : value;
  }
  console.info(JSON.stringify({ event, timestamp: new Date().toISOString(), ...safe }));
}

export function zodIssuesToMessage(error: {
  issues: Array<{ path: PropertyKey[]; message: string }>;
}): string {
  const first = error.issues[0];
  if (!first) return "Request is invalid.";
  const path = first.path.map(String).join(".");
  return path ? `${path}: ${first.message}` : first.message;
}
