import { z } from "zod";
import { getSupabaseAdmin } from "@/server/db/supabase";
import {
  publicReportSchema,
  sanitizePublicReport,
  type PublicReport,
} from "@/domain/reports/public-report";

export class PersistenceUnavailableError extends Error {
  constructor(message = "Report persistence is unavailable") {
    super(message);
    this.name = "PersistenceUnavailableError";
  }
}

export class ReportDataError extends Error {
  constructor(message = "Stored report is invalid") {
    super(message);
    this.name = "ReportDataError";
  }
}

export const uuidSchema = z.string().uuid();

export type StoredReport = {
  id: string;
  report: PublicReport;
};

const reportRowSchema = z.object({
  id: z.string().uuid(),
  public_payload: z.unknown(),
  pricing_version: z.string().nullable().optional(),
  schema_version: z.number().int().nullable().optional(),
  status: z.string().nullable().optional(),
  created_at: z.string().nullable().optional(),
});

/**
 * Validate and persist the privacy-safe public payload. Lead data is never
 * accepted by this function. Returns the generated report UUID.
 */
export async function createReport(report: PublicReport): Promise<{ id: string }> {
  const client = getSupabaseAdmin();
  if (!client) throw new PersistenceUnavailableError("Supabase is not configured");

  // Whitelist-parse again on the way into persistence so unexpected keys can
  // never reach the database.
  const safeReport = publicReportSchema.parse(report);

  const { data, error } = await client
    .from("reports")
    .insert({
      public_payload: safeReport,
      pricing_version: safeReport.pricingVersion,
      schema_version: safeReport.schemaVersion,
      status: "ready",
      created_at: safeReport.createdAt,
    })
    .select("id")
    .single();

  if (error || !data || typeof data.id !== "string") {
    throw new PersistenceUnavailableError("Failed to save report");
  }
  return { id: data.id };
}

/** Return the sanitized public report or null if it does not exist. */
export async function getPublicReportById(reportId: string): Promise<StoredReport | null> {
  if (!uuidSchema.safeParse(reportId).success) return null;
  const client = getSupabaseAdmin();
  if (!client) throw new PersistenceUnavailableError("Supabase is not configured");

  const { data, error } = await client
    .from("reports")
    .select("id, public_payload, pricing_version, schema_version, status, created_at")
    .eq("id", reportId)
    .maybeSingle();

  if (error) throw new PersistenceUnavailableError("Failed to read report");
  if (!data) return null;

  const row = reportRowSchema.safeParse(data);
  if (!row.success) throw new ReportDataError("Stored report row is malformed");
  if (row.data.status && row.data.status !== "ready") return null;

  const report = sanitizePublicReport(row.data.public_payload);
  if (!report) throw new ReportDataError("Stored public payload failed validation");

  return { id: row.data.id, report };
}
