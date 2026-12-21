import { Resend } from "resend";
import { formatUsd } from "@/domain/money";
import { getConfig } from "@/server/config";

export type EmailSendResult =
  | { status: "sent"; providerId: string }
  | { status: "failed" | "not_configured"; providerId: null; safeReason: string };

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function buildReportEmail(params: {
  reportUrl: string;
  monthlySavingsMicros: bigint;
  annualSavingsMicros: bigint;
}): { subject: string; html: string; text: string } {
  const { reportUrl, monthlySavingsMicros, annualSavingsMicros } = params;
  const monthly = formatUsd(monthlySavingsMicros);
  const annual = formatUsd(annualSavingsMicros);
  const safeUrl = escapeHtml(reportUrl);
  const subject =
    monthlySavingsMicros > 0n
      ? `Your LLM cost report: up to ${monthly}/month in modelled savings`
      : "Your LLM cost report is ready";

  const text = [
    "Your LLM cost optimization report is ready.",
    "",
    `Modelled potential savings: ${monthly}/month (${annual}/year) before validating quality trade-offs.`,
    "",
    `View the privacy-safe public report: ${reportUrl}`,
    "",
    "This report contains no email address, company name, or plain-English description.",
    "You received this email because you asked us to send this report. Reply to opt out of future messages.",
  ].join("\n");

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f6f7f9;font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;color:#111827;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;padding:32px;">
      <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#047857;font-weight:700;">Meterline · LLM Cost Optimizer</p>
      <h1 style="margin:0 0 16px;font-size:24px;line-height:1.25;">Your LLM cost report is ready</h1>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#374151;">Modelled potential savings on your submitted workload: <strong>${escapeHtml(monthly)}/month</strong> (${escapeHtml(annual)}/year). These are deterministic estimates from official list prices — validate quality and vendor terms before switching.</p>
      <p style="margin:24px 0;">
        <a href="${safeUrl}" style="display:inline-block;background:#047857;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600;font-size:15px;">Open your public report</a>
      </p>
      <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#6b7280;word-break:break-all;">${safeUrl}</p>
      <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;" />
      <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;">The public report link contains no email address, company name, or plain-English description. You received this email because you requested this report; reply to opt out of future messages.</p>
    </div>
  </body>
</html>`;

  return { subject, html, text };
}

/**
 * Send the transactional report email. Never throws: email failures must not
 * destroy an already-saved lead or report.
 */
export async function sendReportEmail(params: {
  to: string;
  reportUrl: string;
  monthlySavingsMicros: bigint;
  annualSavingsMicros: bigint;
}): Promise<EmailSendResult> {
  const config = getConfig();
  if (!config.RESEND_API_KEY || !config.EMAIL_FROM) {
    return { status: "not_configured", providerId: null, safeReason: "email_not_configured" };
  }

  try {
    const resend = new Resend(config.RESEND_API_KEY);
    const email = buildReportEmail({
      reportUrl: params.reportUrl,
      monthlySavingsMicros: params.monthlySavingsMicros,
      annualSavingsMicros: params.annualSavingsMicros,
    });
    const result = await resend.emails.send({
      from: config.EMAIL_FROM,
      to: [params.to],
      subject: email.subject,
      html: email.html,
      text: email.text,
    });
    if (result.error || !result.data?.id) {
      return { status: "failed", providerId: null, safeReason: "email_provider_error" };
    }
    return { status: "sent", providerId: result.data.id };
  } catch {
    return { status: "failed", providerId: null, safeReason: "email_request_failed" };
  }
}
