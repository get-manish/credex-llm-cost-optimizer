"use client";

import { useId, useState } from "react";
import { CheckCircle2, LoaderCircle, LockKeyhole, Mail, TriangleAlert } from "lucide-react";
import {
  MONTHLY_SPEND_BANDS,
  MONTHLY_SPEND_BAND_LABELS,
  leadSuccessSchema,
} from "@/domain/leads/schema";

type LeadOutcome = {
  emailStatus: "sent" | "failed" | "not_configured";
  message: string;
};

export function LeadCaptureForm({ reportId }: { reportId: string }) {
  const formId = useId();
  const [email, setEmail] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [role, setRole] = useState("");
  const [monthlySpendBand, setMonthlySpendBand] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<LeadOutcome | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportId,
          email,
          ...(companyName.trim() ? { companyName: companyName.trim() } : {}),
          ...(role.trim() ? { role: role.trim() } : {}),
          ...(monthlySpendBand ? { monthlySpendBand } : {}),
        }),
      });
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      if (response.ok) {
        const parsed = leadSuccessSchema.safeParse(payload);
        if (parsed.success) {
          setOutcome({
            emailStatus: parsed.data.data.emailStatus,
            message: parsed.data.data.message,
          });
          return;
        }
      }
      const errorPayload = payload as { error?: { message?: string; code?: string } } | null;
      if (errorPayload?.error?.code === "rate_limited") {
        setError(
          errorPayload.error.message ??
            "Too many submissions from this network. Wait a few minutes and try again.",
        );
      } else {
        setError(
          errorPayload?.error?.message ??
            "Your email could not be saved right now. Your report is still available — try again in a moment.",
        );
      }
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (outcome?.emailStatus === "sent") {
    return (
      <div
        role="status"
        data-testid="lead-success"
        className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4"
      >
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold text-emerald-950">Report emailed</p>
            <p className="mt-1 text-xs leading-5 text-emerald-900/90">{outcome.message}</p>
            <p className="mt-2 text-xs leading-5 text-emerald-900/80">
              To discuss committed-capacity options, reply to that email. Your email and optional
              company details were stored privately — they are not in the public report.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-4"
      aria-describedby={`${formId}-privacy`}
    >
      <div>
        <h3 className="text-sm font-semibold text-slate-900">Email me the public report link</h3>
        <p id={`${formId}-privacy`} className="mt-1 text-xs leading-5 text-slate-600">
          Optional. We store your email and optional company/role in a private lead record and send
          one transactional email via Resend. None of it is added to the public report, its
          metadata, or its social image.
        </p>
      </div>

      {outcome ? (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
          <div className="flex items-start gap-2.5">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <p className="text-xs font-semibold text-amber-950">
                {outcome.emailStatus === "not_configured"
                  ? "Report saved — email sending is not configured"
                  : "Report saved — email delivery failed"}
              </p>
              <p className="mt-1 text-xs leading-5 text-amber-900/90">{outcome.message}</p>
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${formId}-email`} className="text-xs font-semibold text-slate-700">
            Work email <span className="text-rose-600">*</span>
          </label>
          <input
            id={`${formId}-email`}
            name="email"
            type="email"
            required
            autoComplete="email"
            maxLength={254}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@company.com"
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm transition placeholder:text-slate-600 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor={`${formId}-company`} className="text-xs font-semibold text-slate-700">
            Company <span className="font-normal text-slate-600">(optional)</span>
          </label>
          <input
            id={`${formId}-company`}
            name="companyName"
            type="text"
            autoComplete="organization"
            maxLength={120}
            value={companyName}
            onChange={(event) => setCompanyName(event.target.value)}
            placeholder="Acme Inc."
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm transition placeholder:text-slate-600 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor={`${formId}-role`} className="text-xs font-semibold text-slate-700">
            Role <span className="font-normal text-slate-600">(optional)</span>
          </label>
          <input
            id={`${formId}-role`}
            name="role"
            type="text"
            autoComplete="organization-title"
            maxLength={120}
            value={role}
            onChange={(event) => setRole(event.target.value)}
            placeholder="Head of AI Engineering"
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm transition placeholder:text-slate-600 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor={`${formId}-band`} className="text-xs font-semibold text-slate-700">
            Current monthly LLM spend
          </label>
          <select
            id={`${formId}-band`}
            name="monthlySpendBand"
            value={monthlySpendBand}
            onChange={(event) => setMonthlySpendBand(event.target.value)}
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
          >
            <option value="">Select a range (optional)</option>
            {MONTHLY_SPEND_BANDS.map((band) => (
              <option key={band} value={band}>
                {MONTHLY_SPEND_BAND_LABELS[band]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs leading-5 font-medium text-rose-800"
        >
          {error}
        </p>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <button
          type="submit"
          disabled={submitting || email.trim().length === 0}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? (
            <>
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              Saving &amp; sending…
            </>
          ) : (
            <>
              <Mail className="h-4 w-4" aria-hidden="true" />
              Email me the report
            </>
          )}
        </button>
        <p className="flex items-center gap-1.5 text-[11px] text-slate-600">
          <LockKeyhole className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          No marketing automation. Reply to the email to opt out or start a conversation.
        </p>
      </div>
    </form>
  );
}
