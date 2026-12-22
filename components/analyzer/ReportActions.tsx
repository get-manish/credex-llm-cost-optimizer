"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink, Link2, LoaderCircle, Share2, ShieldCheck } from "lucide-react";
import type { WorkloadLine } from "@/domain/workload/schema";
import { LeadCaptureForm } from "@/components/analyzer/LeadCaptureForm";

type SavedReport = {
  reportId: string;
  publicPath: string;
};

export function ReportActions({ lines }: { lines: WorkloadLine[] }) {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<SavedReport | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const publicUrl =
    saved && typeof window !== "undefined"
      ? `${window.location.origin}${saved.publicPath}`
      : (saved?.publicPath ?? "");

  async function handleSave() {
    setSaving(true);
    setSaveError(null);
    try {
      const response = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines }),
      });
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      const okPayload = payload as {
        ok?: boolean;
        data?: { reportId?: string; publicPath?: string };
      } | null;
      if (
        response.ok &&
        okPayload?.ok &&
        typeof okPayload.data?.reportId === "string" &&
        typeof okPayload.data?.publicPath === "string"
      ) {
        setSaved({
          reportId: okPayload.data.reportId,
          publicPath: okPayload.data.publicPath,
        });
        return;
      }
      const errorPayload = payload as { error?: { message?: string } } | null;
      setSaveError(
        errorPayload?.error?.message ??
          "The report could not be saved right now. Your calculation is still on screen — try again in a moment.",
      );
    } catch {
      setSaveError(
        "Could not reach the server to save the report. Your calculation is still on screen — try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleCopy() {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section
      id="report-actions"
      aria-labelledby="report-actions-heading"
      className="scroll-mt-24 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/50"
    >
      <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-5 sm:px-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-950 text-white">
            <Share2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2
              id="report-actions-heading"
              className="text-lg font-semibold tracking-tight text-slate-950"
            >
              Save, share, or email this report
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
              Saving re-runs the deterministic engine on the server and stores an allowlisted public
              report in Supabase. Email and company details are never part of the public payload,
              metadata, or social image.
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-5 p-5 sm:p-6">
        {!saved ? (
          <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                data-testid="save-report-button"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? (
                  <>
                    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Saving public report…
                  </>
                ) : (
                  <>
                    <Link2 className="h-4 w-4" aria-hidden="true" />
                    Save &amp; create public link
                  </>
                )}
              </button>
              <p className="flex items-start gap-1.5 text-[11px] leading-5 text-slate-600">
                <ShieldCheck
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700"
                  aria-hidden="true"
                />
                No email required to calculate or save. Sharing a report never exposes your
                identity.
              </p>
            </div>
            {saveError ? (
              <div
                role="alert"
                className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-5 text-amber-900"
              >
                <p className="font-semibold text-amber-950">Public report not saved</p>
                <p className="mt-1">{saveError}</p>
                <p className="mt-1.5 text-amber-800/80">
                  If persistence is not configured on this deployment, your calculation still works
                  and nothing is lost — you can copy the numbers from this page.
                </p>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
              <div className="flex items-start gap-3">
                <Check className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-emerald-950">Public report saved</p>
                  <p className="mt-1 text-xs leading-5 text-emerald-900/90">
                    Anyone with this link can view the cost scenario. It contains workload numbers,
                    model recommendations, costs, assumptions, and source links — nothing else.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <a
                      href={saved.publicPath}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="public-report-link"
                      className="min-w-0 flex-1 truncate rounded-lg border border-emerald-200 bg-white px-3 py-2 font-mono text-xs text-emerald-900 hover:border-emerald-300"
                    >
                      {publicUrl}
                    </a>
                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        onClick={handleCopy}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-900 transition hover:bg-emerald-50"
                      >
                        {copied ? (
                          <>
                            <Check className="h-3.5 w-3.5" aria-hidden="true" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copy
                          </>
                        )}
                      </button>
                      <a
                        href={saved.publicPath}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800"
                      >
                        Open
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div className="border-t border-slate-200 pt-5">
              <LeadCaptureForm key={saved.reportId} reportId={saved.reportId} />
            </div>
          </>
        )}
      </div>
    </section>
  );
}
