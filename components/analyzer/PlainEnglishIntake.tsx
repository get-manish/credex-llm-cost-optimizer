"use client";

import { useId, useRef, useState } from "react";
import { AlertCircle, ArrowRight, LoaderCircle, ShieldCheck, Sparkles } from "lucide-react";
import {
  intakeSuccessSchema,
  type IntakeProviderMeta,
  type IntakeResult,
} from "@/domain/intake/schema";
import { WORKLOAD_LIMITS } from "@/domain/workload/schema";

type IntakeErrorState = {
  code: string;
  message: string;
  requestId?: string;
};

const EXAMPLE =
  "We run a support RAG assistant on GPT-6.3 Astra: about 300k requests a month, 1,800 input tokens and 450 output tokens per request. Roughly 45% of input is a repeated system prompt and knowledge-base prefix, and about a quarter of requests could wait for batch processing. Quality needs to be good enough, not frontier.";

export function PlainEnglishIntake({
  onUseManual,
  onDraftReceived,
}: {
  onUseManual: () => void;
  onDraftReceived: (result: IntakeResult) => void;
}) {
  const textareaId = useId();
  const helpId = useId();
  const countId = useId();
  const statusId = useId();
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<IntakeErrorState | null>(null);
  const [providerInfo, setProviderInfo] = useState<IntakeProviderMeta | null>(null);
  const [submittedOnce, setSubmittedOnce] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const trimmed = description.trim();
  const remaining = WORKLOAD_LIMITS.maxDescriptionLength - description.length;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmittedOnce(true);
    if (trimmed.length < 20 || description.length > WORKLOAD_LIMITS.maxDescriptionLength) return;

    setLoading(true);
    setError(null);
    setProviderInfo(null);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const timeout = setTimeout(() => controller.abort(), 35_000);

    try {
      const response = await fetch("/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: trimmed }),
        signal: controller.signal,
      });
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }

      if (response.ok) {
        const parsed = intakeSuccessSchema.safeParse(payload);
        if (parsed.success) {
          setProviderInfo(parsed.data.provider ?? null);
          onDraftReceived(parsed.data.data);
          setError(null);
          return;
        }
        setError({
          code: "ai_invalid_output",
          message:
            "The AI response could not be validated. Your description is preserved — use the manual form below instead.",
        });
        return;
      }

      const errorPayload = payload as {
        error?: { code?: string; message?: string; requestId?: string };
      } | null;
      setError({
        code: errorPayload?.error?.code ?? "ai_unavailable",
        message:
          errorPayload?.error?.message ??
          "Plain-English intake is temporarily unavailable. Your description is preserved — use the manual form below.",
        requestId: errorPayload?.error?.requestId,
      });
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") {
        setError({
          code: "ai_timeout",
          message:
            "The request timed out. Your description is preserved — use the manual form below to continue.",
        });
      } else {
        setError({
          code: "ai_unavailable",
          message:
            "Could not reach the AI intake service. Your description is preserved — use the manual form below.",
        });
      }
    } finally {
      clearTimeout(timeout);
      setLoading(false);
    }
  }

  return (
    <section
      aria-labelledby="plain-english-heading"
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/50"
      id="plain-english"
    >
      <div className="border-b border-slate-200 bg-gradient-to-r from-emerald-50/80 via-white to-white px-5 py-5 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="plain-english-heading"
                className="text-lg font-semibold tracking-tight text-slate-950"
              >
                Option A · Describe your workload in plain English
              </h2>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
                Local deterministic extraction always works without an AI key. An optional provider
                enhancement may improve phrasing, but every draft only contains workload fields for
                your review — it never calculates prices or savings.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-medium text-slate-600">
              Budget-capped · rate-limited · not required
            </span>
            <span
              className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-medium text-slate-600"
              data-testid="provider-chain-indicator"
            >
              Local extraction always on · optional AI
            </span>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4 p-5 sm:p-6">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor={textareaId} className="text-xs font-semibold text-slate-700">
              Workload description
            </label>
            <button
              type="button"
              onClick={() => {
                setDescription(EXAMPLE);
                setSubmittedOnce(false);
                setError(null);
              }}
              className="rounded text-xs font-semibold text-emerald-700 underline decoration-emerald-300 underline-offset-4 hover:text-emerald-900"
            >
              Try an example description
            </button>
          </div>
          <textarea
            id={textareaId}
            name="description"
            rows={4}
            maxLength={WORKLOAD_LIMITS.maxDescriptionLength}
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
              if (error) setError(null);
            }}
            aria-describedby={`${helpId} ${countId}`}
            aria-invalid={
              submittedOnce &&
              (trimmed.length < 20 || description.length > WORKLOAD_LIMITS.maxDescriptionLength)
            }
            placeholder="e.g. We run a support RAG assistant on GPT-6.3 Astra with 300k requests per month, 1,800 input tokens and 450 output tokens each. About 45% is a repeated prompt prefix and 25% could be batched…"
            className="mt-2 w-full resize-y rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-sm leading-6 text-slate-900 shadow-sm transition placeholder:text-slate-600 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
          />
          <div className="mt-1.5 flex flex-wrap items-start justify-between gap-2">
            <p id={helpId} className="text-[11px] leading-5 text-slate-600">
              Include provider/model, task, monthly request volume, input/output tokens per request,
              and any repeated-prefix or batch share you know. Unknown fields stay empty; inferred
              values are badged for review.
            </p>
            <p
              id={countId}
              className={`shrink-0 font-mono text-[11px] ${remaining < 100 ? "text-amber-700" : "text-slate-600"}`}
            >
              {description.length}/{WORKLOAD_LIMITS.maxDescriptionLength}
            </p>
          </div>
          {submittedOnce && trimmed.length < 20 ? (
            <p role="alert" className="mt-1.5 text-xs font-medium text-rose-700">
              Describe the workload in at least 20 characters so extraction has something to work
              with.
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? (
              <>
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                Extracting workload…
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                Draft fields from description
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onUseManual}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Skip AI — enter numbers manually
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div aria-live="polite" id={statusId}>
          {error ? (
            <div
              role="alert"
              className="animate-rise rounded-xl border border-amber-300 bg-amber-50 p-4"
              data-testid="intake-error"
            >
              <div className="flex items-start gap-3">
                <AlertCircle
                  className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"
                  aria-hidden="true"
                />
                <div>
                  <p className="text-sm font-semibold text-amber-950">
                    Intake could not create a draft ({error.code})
                  </p>
                  <p className="mt-1 text-xs leading-5 text-amber-900/90">{error.message}</p>
                  <button
                    type="button"
                    onClick={onUseManual}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-amber-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-amber-950"
                  >
                    Continue with the manual form
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {providerInfo ? (
                <p
                  data-testid="provider-indicator"
                  className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-900"
                >
                  <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {providerInfo.provider === "gemini"
                    ? `Drafted with ${providerInfo.providerLabel}${providerInfo.model ? ` (${providerInfo.model})` : ""}${providerInfo.fallbackUsed ? " · fallback AI" : " · AI-assisted extraction"}`
                    : `Local deterministic extraction${providerInfo.fallbackUsed ? " · fallback used" : ""} · no pricing`}
                </p>
              ) : null}
              <p className="flex items-start gap-2 text-[11px] leading-5 text-slate-600">
                <ShieldCheck
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700"
                  aria-hidden="true"
                />
                Deterministic local extraction runs on this server for every request and never calls
                an external service. When a paid provider (Google Gemini) is configured, it is used
                only as a budget-capped optional enhancement; missing keys, rate limits, timeouts,
                invalid output, or unavailable budget accounting automatically fall back to local
                extraction. Both paths only extract fields for review and never price. Your
                description is never stored in a report or public link. Intake is limited per
                network; manual entry always works regardless.
              </p>
            </div>
          )}
        </div>
      </form>
    </section>
  );
}
