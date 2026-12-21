import { getRequestId, jsonError, jsonOk, logServerEvent } from "@/server/http";
import {
  PersistenceUnavailableError,
  ReportDataError,
  getPublicReportById,
  uuidSchema,
} from "@/server/reports/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ reportId: string }> },
): Promise<Response> {
  const requestId = getRequestId(request);
  const { reportId } = await context.params;
  if (!uuidSchema.safeParse(reportId).success) {
    return jsonError("report_not_found", "Report not found.", 404, requestId);
  }

  try {
    const stored = await getPublicReportById(reportId);
    if (!stored) {
      return jsonError("report_not_found", "Report not found.", 404, requestId);
    }
    return jsonOk({ reportId: stored.id, report: stored.report }, requestId, 200);
  } catch (error) {
    if (error instanceof PersistenceUnavailableError) {
      logServerEvent("reports.read_unavailable", { requestId });
      return jsonError(
        "persistence_unavailable",
        "This report is temporarily unavailable. Try again shortly.",
        503,
        requestId,
      );
    }
    if (error instanceof ReportDataError) {
      logServerEvent("reports.invalid_stored_payload", { requestId });
      return jsonError("internal_error", "This report could not be loaded safely.", 500, requestId);
    }
    logServerEvent("reports.read_failed", { requestId });
    return jsonError(
      "internal_error",
      "This report could not be loaded. Try again shortly.",
      500,
      requestId,
    );
  }
}
