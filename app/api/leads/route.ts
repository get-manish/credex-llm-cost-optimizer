import { leadRequestSchema } from "@/domain/leads/schema";
import { getAppUrl, getConfig } from "@/server/config";
import { sendReportEmail } from "@/server/email/resend";
import { getRequestId, jsonError, jsonOk, logServerEvent, readJsonBody } from "@/server/http";
import { createLead, updateLeadEmailStatus } from "@/server/leads/repository";
import {
  PersistenceUnavailableError,
  ReportDataError,
  getPublicReportById,
} from "@/server/reports/repository";
import { rateLimitKey } from "@/server/security/client-ip";
import { getRateLimiter } from "@/server/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 8_000;

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (!body.ok) {
    const status =
      body.code === "payload_too_large" ? 413 : body.code === "unsupported_media_type" ? 415 : 400;
    return jsonError("invalid_request", body.message, status, requestId);
  }
  const parsed = leadRequestSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.map(String).join(".") ?? "";
    const message = issue ? `${path ? `${path}: ` : ""}${issue.message}` : "Request is invalid.";
    return jsonError("invalid_request", message, 422, requestId);
  }
  const lead = parsed.data;

  let config;
  try {
    config = getConfig();
  } catch {
    return jsonError(
      "service_unavailable",
      "Lead capture is temporarily unavailable.",
      503,
      requestId,
    );
  }

  // Per-IP rate limit before any persistence or email work. Fail closed.
  const limiter = getRateLimiter();
  if (!limiter) {
    return jsonError(
      "service_unavailable",
      "Lead capture is temporarily unavailable because abuse protection is not configured.",
      503,
      requestId,
    );
  }
  try {
    const limit = await limiter.consume(
      rateLimitKey("leads", request.headers, config),
      config.RATE_LIMIT_MAX_REQUESTS,
      config.RATE_LIMIT_WINDOW_SECONDS,
    );
    if (!limit.allowed) {
      return jsonError(
        "rate_limited",
        "Too many submissions from this network. Wait a few minutes and try again.",
        429,
        requestId,
        { retryAfterSeconds: limit.retryAfterSeconds },
      );
    }
  } catch {
    return jsonError(
      "service_unavailable",
      "Lead capture is temporarily unavailable because abuse protection could not be checked.",
      503,
      requestId,
    );
  }

  // Verify the report exists and return only its sanitized public payload.
  let storedReport;
  try {
    storedReport = await getPublicReportById(lead.reportId);
  } catch (error) {
    if (error instanceof PersistenceUnavailableError) {
      return jsonError(
        "service_unavailable",
        "Saved reports are temporarily unavailable. Try again in a moment.",
        503,
        requestId,
      );
    }
    if (error instanceof ReportDataError) {
      return jsonError("internal_error", "The report could not be loaded safely.", 500, requestId);
    }
    return jsonError(
      "internal_error",
      "The report could not be loaded. Try again.",
      500,
      requestId,
    );
  }
  if (!storedReport) {
    return jsonError(
      "report_not_found",
      "We could not find that report. Save the report again and retry.",
      404,
      requestId,
    );
  }

  let storedLead;
  try {
    storedLead = await createLead(lead.reportId, lead);
  } catch (error) {
    if (error instanceof PersistenceUnavailableError) {
      logServerEvent("leads.persistence_unavailable", { requestId });
      return jsonError(
        "service_unavailable",
        "Your email could not be saved right now. Your report is still on screen — try again in a moment.",
        503,
        requestId,
      );
    }
    logServerEvent("leads.create_failed", { requestId });
    return jsonError(
      "service_unavailable",
      "Your email could not be saved right now. Try again.",
      503,
      requestId,
    );
  }

  // Send the transactional report link. Email failures preserve the lead.
  const reportUrl = `${getAppUrl(config)}/report/${storedReport.id}`;
  const emailResult = await sendReportEmail({
    to: lead.email,
    reportUrl,
    monthlySavingsMicros: BigInt(storedReport.report.monthlySavingsMicros),
    annualSavingsMicros: BigInt(storedReport.report.annualSavingsMicros),
  });

  const persistedStatus = emailResult.status === "sent" ? "sent" : emailResult.status;
  const statusUpdated = await updateLeadEmailStatus(
    storedLead.id,
    persistedStatus,
    emailResult.providerId,
  );
  if (!statusUpdated) {
    logServerEvent("leads.email_status_update_failed", { requestId, leadId: storedLead.id });
  }

  const emailStatus = persistedStatus;
  const message =
    emailStatus === "sent"
      ? "Report saved and emailed. The public link contains no email or company details."
      : emailStatus === "not_configured"
        ? "Report saved, but transactional email is not configured on this deployment. Use the public report link below."
        : "Report saved, but the email could not be sent. You can retry in a few minutes.";

  logServerEvent("leads.created", {
    requestId,
    leadId: storedLead.id,
    reportId: storedReport.id,
    emailStatus,
  });

  return jsonOk(
    {
      leadId: storedLead.id,
      reportId: storedReport.id,
      publicPath: `/report/${storedReport.id}`,
      emailStatus,
      message,
    },
    requestId,
    201,
  );
}
