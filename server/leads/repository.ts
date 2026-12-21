import { getSupabaseAdmin } from "@/server/db/supabase";
import type { LeadRequest, EmailStatus } from "@/domain/leads/schema";
import { PersistenceUnavailableError } from "@/server/reports/repository";

export type StoredLead = {
  id: string;
  emailStatus: EmailStatus;
};

/**
 * Persist a lead referencing a public report. Email/company/role are private
 * columns and are never written into reports.public_payload.
 */
export async function createLead(reportId: string, lead: LeadRequest): Promise<StoredLead> {
  const client = getSupabaseAdmin();
  if (!client) throw new PersistenceUnavailableError("Supabase is not configured");

  const { data, error } = await client
    .from("leads")
    .insert({
      report_id: reportId,
      email: lead.email,
      company_name: lead.companyName ?? null,
      role: lead.role ?? null,
      monthly_spend_band: lead.monthlySpendBand ?? null,
      email_status: "pending",
    })
    .select("id, email_status")
    .single();

  if (error || !data || typeof data.id !== "string") {
    throw new PersistenceUnavailableError("Failed to save lead");
  }
  return { id: data.id, emailStatus: "pending" };
}

/** Best-effort email status update; failures are logged without PII. */
export async function updateLeadEmailStatus(
  leadId: string,
  status: Exclude<EmailStatus, "pending">,
  providerId: string | null,
): Promise<boolean> {
  const client = getSupabaseAdmin();
  if (!client) return false;
  const { error } = await client
    .from("leads")
    .update({ email_status: status, email_provider_id: providerId })
    .eq("id", leadId);
  return !error;
}
