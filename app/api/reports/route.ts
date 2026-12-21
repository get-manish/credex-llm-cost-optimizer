import { calculateOptimization, validateLinesAgainstCatalogue } from "@/domain/engine/calculate";
import { buildPublicReport } from "@/domain/reports/public-report";
import { workloadSchema } from "@/domain/workload/schema";
import { getRequestId, jsonError, jsonOk, logServerEvent, readJsonBody } from "@/server/http";
import {
  PersistenceUnavailableError,
  ReportDataError,
  createReport,
} from "@/server/reports/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 131_072; // 128 KB; max 8 lines is far smaller.

export async function POST(request: Request): Promise<Response> {
  const requestId = getRequestId(request);
  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (!body.ok) {
    const status =
      body.code === "payload_too_large" ? 413 : body.code === "unsupported_media_type" ? 415 : 400;
    return jsonError("invalid_request", body.message, status, requestId);
  }

  const parsed = workloadSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.map(String).join(".") ?? "";
    const message = issue ? `${path ? `${path}: ` : ""}${issue.message}` : "Workload is invalid.";
    return jsonError("invalid_request", message, 422, requestId);
  }

  const lines = parsed.data.lines;
  const catalogueCheck = validateLinesAgainstCatalogue(lines);
  if (!catalogueCheck.valid) {
    const firstError =
      Object.values(catalogueCheck.errorsByLineId)[0]?.[0] ??
      "Workload does not match the pricing catalogue.";
    return jsonError("invalid_request", firstError, 422, requestId);
  }

  try {
    const result = calculateOptimization(lines);
    const report = buildPublicReport({
      result,
      lines,
      createdAt: new Date().toISOString(),
    });
    const saved = await createReport(report);
    logServerEvent("reports.created", {
      requestId,
      reportId: saved.id,
      lineCount: lines.length,
      savingsState: result.savingsState,
    });
    return jsonOk(
      { reportId: saved.id, publicPath: `/report/${saved.id}`, report },
      requestId,
      201,
    );
  } catch (error) {
    if (error instanceof PersistenceUnavailableError) {
      logServerEvent("reports.persistence_unavailable", { requestId });
      return jsonError(
        "persistence_unavailable",
        "The report could not be saved right now. Your calculation is still on screen — try saving again in a moment.",
        503,
        requestId,
      );
    }
    if (error instanceof ReportDataError) {
      return jsonError(
        "internal_error",
        "The report could not be prepared safely.",
        500,
        requestId,
      );
    }
    logServerEvent("reports.create_failed", { requestId });
    return jsonError(
      "internal_error",
      "The report could not be created. Try again.",
      500,
      requestId,
    );
  }
}
