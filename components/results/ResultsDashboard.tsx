import {
  ArrowUpRight,
  BadgeCheck,
  CalendarCheck2,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Database,
  ExternalLink,
  Info,
  Layers3,
  Route,
  ShieldCheck,
  Sparkles,
  TimerReset,
  TrendingDown,
  TriangleAlert,
} from "lucide-react";
import Link from "next/link";
import { SavingsLeverChart } from "@/components/results/SavingsLeverChart";
import { formatUsd } from "@/domain/money";
import type { LeverKey, LineScenario, OptimizationResult } from "@/domain/pricing/types";
import { QUALITY_REQUIREMENT_LABELS, TASK_TYPE_LABELS } from "@/domain/workload/schema";
import { MODEL_TIER_LABELS } from "@/domain/tiers/model-tiers";

const LEVER_ICONS: Record<LeverKey, typeof Layers3> = {
  downgrade: Layers3,
  caching: Database,
  batch: TimerReset,
  routing: Route,
  committedCapacity: BadgeCheck,
};

const LEVER_ORDER: LeverKey[] = ["downgrade", "caching", "batch", "routing", "committedCapacity"];

const LEVER_LABELS: Record<LeverKey, string> = {
  downgrade: "Model downgrade",
  caching: "Prompt caching",
  batch: "Batch pricing",
  routing: "Easy-request routing",
  committedCapacity: "Committed capacity (assumption)",
};

function TierBadge({ tier }: { tier: LineScenario["recommendedModelTier"] }) {
  const style =
    tier === "flagship"
      ? "border-indigo-200 bg-indigo-50 text-indigo-800"
      : tier === "mid"
        ? "border-sky-200 bg-sky-50 text-sky-800"
        : "border-slate-200 bg-slate-100 text-slate-700";
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${style}`}
    >
      {MODEL_TIER_LABELS[tier]}
    </span>
  );
}

function LineCard({ scenario, index }: { scenario: LineScenario; index: number }) {
  const hasSavings = scenario.monthlySavingsMicros > 0n;
  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/50">
      {/* Header */}
      <div className="border-b border-slate-200 bg-slate-50/70 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-[0.12em] text-emerald-700 uppercase">
              Workload line {index + 1}
            </p>
            <h3 className="mt-1.5 text-lg font-semibold tracking-tight text-slate-950">
              {TASK_TYPE_LABELS[scenario.taskType]}
              <span className="ml-2 text-sm font-normal text-slate-600">
                · {QUALITY_REQUIREMENT_LABELS[scenario.qualityRequirement]}
              </span>
            </h3>
            <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] text-slate-600">
              <span className="rounded-md border border-slate-200 bg-white px-2 py-1 font-mono">
                {formatUsd(scenario.baselineMonthlyMicros, { cents: false })}/mo today
              </span>
              <span className="rounded-md border border-slate-200 bg-white px-2 py-1 font-mono">
                {formatUsd(scenario.optimizedMonthlyMicros, { cents: false })}/mo optimized
              </span>
              <span className="rounded-md border border-slate-200 bg-white px-2 py-1 font-mono">
                {(Number(scenario.savingsShareBps) / 100).toFixed(1)}% lower
              </span>
            </div>
          </div>
          <div className="text-right">
            <p className="text-[11px] font-medium tracking-wide text-slate-600 uppercase">
              Modelled monthly savings
            </p>
            <p className="font-mono text-2xl font-semibold tracking-tight text-emerald-700">
              {formatUsd(scenario.monthlySavingsMicros)}
            </p>
            <p className="mt-0.5 font-mono text-xs text-slate-600">
              {formatUsd(scenario.annualSavingsMicros, { cents: false })}/yr
            </p>
          </div>
        </div>

        {/* Model path */}
        <div className="mt-5 grid items-stretch gap-2 sm:grid-cols-[1fr_auto_1fr]">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <p className="text-[11px] font-medium tracking-wide text-slate-600 uppercase">
              Current model
            </p>
            <p className="mt-0.5 text-sm font-semibold text-slate-900">
              {scenario.currentModelName}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-600">{scenario.currentModelId}</p>
          </div>
          <div className="flex items-center justify-center text-emerald-700">
            <ChevronRight className="hidden h-5 w-5 sm:block" aria-hidden="true" />
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-medium tracking-wide text-emerald-800 uppercase">
                Recommended model
              </p>
              <TierBadge tier={scenario.recommendedModelTier} />
            </div>
            <p className="mt-0.5 text-sm font-semibold text-slate-900">
              {scenario.recommendedModelName}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-600">
              {scenario.recommendedModelId}
            </p>
          </div>
        </div>
        {scenario.routingModelId ? (
          <p className="mt-2.5 flex items-start gap-2 rounded-lg bg-sky-50 px-3 py-2 text-xs leading-5 text-sky-900">
            <Route className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Routing step: an assumed <strong>20%</strong> of requests can use{" "}
              <strong>{scenario.routingModelName}</strong>; the remaining 80% stays on{" "}
              {scenario.recommendedModelName}.
            </span>
          </p>
        ) : null}
      </div>

      <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[1.15fr_0.85fr]">
        {/* Explanation of levers */}
        <div>
          <h4 className="text-sm font-semibold text-slate-900">
            Why this saves money — each step incrementally
          </h4>
          <ul className="mt-3 space-y-2.5">
            {LEVER_ORDER.map((key) => {
              const Icon = LEVER_ICONS[key];
              const saving = scenario.leverSavingsMicros[key];
              const active = saving > 0n;
              return (
                <li
                  key={key}
                  className={`rounded-xl border p-3 ${
                    key === "committedCapacity"
                      ? "border-amber-200 bg-amber-50/50"
                      : active
                        ? "border-slate-200 bg-white"
                        : "border-slate-100 bg-slate-50/60"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                        key === "committedCapacity"
                          ? "bg-amber-100 text-amber-700"
                          : active
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-800">{LEVER_LABELS[key]}</p>
                        <span
                          className={`font-mono text-xs font-semibold ${
                            key === "committedCapacity"
                              ? "text-amber-700"
                              : active
                                ? "text-emerald-700"
                                : "text-slate-600"
                          }`}
                        >
                          {active ? `+ ${formatUsd(saving)}/mo` : "$0.00/mo"}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-5 text-slate-600">
                        {scenario.explanations[key]}
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Alternatives + sources */}
        <div className="space-y-5">
          <div>
            <h4 className="text-sm font-semibold text-slate-900">Top eligible alternatives</h4>
            <p className="mt-1 text-xs leading-5 text-slate-600">
              Ranked by estimated monthly cost for this line after cache and batch. Not
              recommendations to switch blindly — check the trade-off.
            </p>
            <div className="mt-3 space-y-2.5">
              {scenario.alternatives.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-xs text-slate-600">
                  No other eligible models fit this line&apos;s context and quality constraints.
                </p>
              ) : (
                scenario.alternatives.map((alt) => (
                  <div
                    key={alt.modelId}
                    className="rounded-xl border border-slate-200 bg-white p-3.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">{alt.displayName}</p>
                        <p className="text-[11px] text-slate-600">{alt.providerName}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono text-sm font-semibold text-slate-900">
                          {formatUsd(BigInt(alt.estimatedMonthlyMicros))}
                          <span className="font-sans text-[11px] font-normal text-slate-600">
                            /mo
                          </span>
                        </p>
                        <p className="font-mono text-[10px] text-slate-600">
                          ${alt.inputUsdPerMillion} in / ${alt.outputUsdPerMillion} out
                        </p>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <TierBadge tier={alt.tier} />
                      <a
                        href={alt.pricingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded text-[11px] font-medium text-emerald-700 underline decoration-emerald-300 underline-offset-2 hover:text-emerald-900"
                      >
                        Source · checked {alt.checkedDate}
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </div>
                    <p className="mt-2 text-xs leading-5 text-slate-600">{alt.tradeoff}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <CalendarCheck2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              Prices used for this line
            </h4>
            <ul className="mt-2 space-y-1.5">
              {scenario.pricingSources.length === 0 ? (
                <li className="text-xs text-slate-600">No source links available for this line.</li>
              ) : (
                scenario.pricingSources.map((source) => (
                  <li key={`${source.pricingUrl}-${source.label}`} className="text-xs leading-5">
                    <a
                      href={source.pricingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded font-medium text-emerald-800 underline decoration-emerald-300 underline-offset-2 hover:text-emerald-950"
                    >
                      {source.label}
                      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    </a>
                    <span className="text-slate-600"> · checked {source.checkedDate}</span>
                  </li>
                ))
              )}
            </ul>
          </div>

          {scenario.warnings.length > 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                <CircleAlert className="h-3.5 w-3.5" aria-hidden="true" />
                Review notes for this line
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-amber-900/90">
                {scenario.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>

      {/* Per-line workload inputs */}
      <details className="border-t border-slate-200 bg-slate-50/50 px-5 py-3 text-xs sm:px-6">
        <summary className="cursor-pointer list-none font-medium text-slate-600 hover:text-slate-900">
          <span className="inline-flex items-center gap-1.5">
            <Info className="h-3.5 w-3.5" aria-hidden="true" />
            Workload inputs &amp; line assumptions
          </span>
        </summary>
        <div className="mt-3 space-y-2 pb-1 text-slate-600">
          <ul className="list-disc space-y-1 pl-4 leading-5">
            {scenario.assumptions.map((assumption) => (
              <li key={assumption}>{assumption}</li>
            ))}
          </ul>
        </div>
      </details>
      {!hasSavings ? (
        <div className="border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-600 sm:px-6">
          This line is already at the cheapest eligible configuration we can defend from official
          prices and your quality requirement.
        </div>
      ) : null}
    </article>
  );
}

export function ResultsDashboard({
  result,
  mode = "app",
  createdAt,
}: {
  result: OptimizationResult;
  mode?: "app" | "public";
  createdAt?: string;
}) {
  const highSavings = result.savingsState === "high";
  const lowSavings = result.savingsState === "low";
  const ctaHref =
    mode === "public" ? "/analyze" : process.env.NEXT_PUBLIC_METERLINE_CTA_URL || "#report-actions";
  const ctaLabel =
    mode === "public"
      ? "Run your own analysis"
      : process.env.NEXT_PUBLIC_METERLINE_CTA_URL
        ? "Talk to Meterline about committed capacity"
        : "Save your report to start a Meterline conversation";

  return (
    <div className="space-y-6">
      {/* Summary */}
      <section
        aria-labelledby="results-summary-heading"
        className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm shadow-slate-200/60"
      >
        <div className="border-b border-slate-200 bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 px-6 py-7 text-white sm:px-8">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/25 bg-emerald-300/10 px-3 py-1 text-[11px] font-semibold tracking-wide text-emerald-200 uppercase">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Deterministic estimate
            </span>
            {mode === "public" ? (
              <span className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[11px] font-medium text-slate-200">
                Privacy-safe public report
              </span>
            ) : null}
            <span className="rounded-full border border-white/15 bg-white/5 px-3 py-1 font-mono text-[11px] text-slate-300">
              Prices checked {result.pricingCheckedDate} · {result.pricingVersion}
            </span>
          </div>
          <h2
            id="results-summary-heading"
            className="mt-4 text-2xl font-semibold tracking-tight sm:text-3xl"
          >
            {highSavings
              ? "A high-savings case worth validating."
              : lowSavings
                ? "Honestly: there may not be much to save here."
                : "A credible, reviewable savings case."}
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">
            {highSavings
              ? "The modelled opportunity clears $1,000/month. Treat it as a hypothesis: validate quality on the recommended models, confirm cache and batch behaviour, and check the committed-capacity assumption before budgeting the saving."
              : lowSavings
                ? "Under the workload and assumptions entered, the modelled saving is small (under $50/month or below 5% of spend). We would rather tell you that than stretch the numbers."
                : "The modelled saving is meaningful but below the $1,000/month threshold for a committed-capacity conversation. Start with the operational levers and validate them on a sample of traffic."}
          </p>
        </div>

        <div className="grid gap-px bg-slate-200 sm:grid-cols-2 lg:grid-cols-4">
          <div className="bg-white p-5 sm:p-6">
            <p className="text-xs font-medium tracking-wide text-slate-600 uppercase">
              Today, modelled
            </p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
              {formatUsd(result.baselineMonthlyMicros)}
            </p>
            <p className="mt-1 text-xs text-slate-600">per month at current list prices</p>
          </div>
          <div className="bg-white p-5 sm:p-6">
            <p className="text-xs font-medium tracking-wide text-slate-600 uppercase">
              Optimized, modelled
            </p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
              {formatUsd(result.optimizedMonthlyMicros)}
            </p>
            <p className="mt-1 text-xs text-slate-600">per month after all five levers</p>
          </div>
          <div className="bg-emerald-50/70 p-5 sm:p-6">
            <p className="text-xs font-medium tracking-wide text-emerald-800 uppercase">
              Monthly savings
            </p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-emerald-800 sm:text-3xl">
              {formatUsd(result.monthlySavingsMicros)}
            </p>
            <p className="mt-1 text-xs text-emerald-800/80">
              {result.savingsPercent.toFixed(1)}% lower than baseline
            </p>
          </div>
          <div className="bg-emerald-50/70 p-5 sm:p-6">
            <p className="text-xs font-medium tracking-wide text-emerald-800 uppercase">
              Annualized savings
            </p>
            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-emerald-800 sm:text-3xl">
              {formatUsd(result.annualSavingsMicros)}
            </p>
            <p className="mt-1 text-xs text-emerald-800/80">monthly savings × 12, undiscounted</p>
          </div>
        </div>

        {/* State-specific callout */}
        <div className="px-5 pt-5 sm:px-6">
          {highSavings ? (
            <div className="flex flex-col gap-4 rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 to-emerald-50 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                  <TrendingDown className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-950">
                    Over $1,000/month modelled savings — a Meterline capacity review is worth a
                    look.
                  </p>
                  <p className="mt-1 text-xs leading-5 text-slate-600">
                    {mode === "app"
                      ? "Save the report below and email it to yourself; reply to that email to discuss which share of this spend fits a committed-capacity plan."
                      : "This report was shared without contact details. Run your own analysis to save a report and discuss committed-capacity options with Meterline."}
                  </p>
                </div>
              </div>
              <Link
                href={ctaHref}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-800"
              >
                {ctaLabel}
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          ) : lowSavings ? (
            <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-slate-600 ring-1 ring-slate-200">
                <Info className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Low-savings result: under $50/month or below 5% of spend.
                </p>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  Automated price-drop alerts are not part of this MVP. Keep the public report link
                  and re-run the analysis when the catalogue checked date changes; you can also
                  double-check whether your token estimates or batch-eligible share are
                  conservative.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-emerald-700 ring-1 ring-emerald-200">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Credible operational savings — below the $1,000/month capacity threshold.
                </p>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  Validate the top model switch on a representative evaluation set first, then pilot
                  caching and batch on the traffic shares you entered.
                </p>
              </div>
            </div>
          )}
        </div>

        {result.warnings.length > 0 ? (
          <div className="px-5 pt-4 sm:px-6">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                <TriangleAlert className="h-4 w-4" aria-hidden="true" />
                Model availability &amp; assumption warnings
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-amber-900/90">
                {result.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}

        <div className="px-5 py-5 text-xs leading-5 text-slate-600 sm:px-6">
          Estimates only — not quotes from any provider or from Meterline. Results assume list
          prices, workload inputs, and the stated routing/cache/committed-capacity assumptions.
          Gemini pricing changes announced for Jan 12, 2027 and preview models may alter
          availability.
        </div>
      </section>

      {/* Lever chart */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-slate-950">
              Where the savings come from
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Incremental monthly savings by lever, measured against the scenario immediately before
              it.
            </p>
          </div>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 font-mono text-xs text-slate-600">
            Total {formatUsd(result.monthlySavingsMicros)}/mo
          </span>
        </div>
        <div className="mt-5 grid gap-6 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
          <SavingsLeverChart stages={result.leverStages} />
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <caption className="sr-only">
                Incremental savings and remaining monthly spend after each lever
              </caption>
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Lever
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Incremental
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Spend after
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr className="bg-slate-50/40">
                  <th scope="row" className="px-3 py-2.5 font-medium text-slate-600">
                    Baseline
                  </th>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-600">—</td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-800">
                    {formatUsd(result.baselineMonthlyMicros)}
                  </td>
                </tr>
                {result.leverStages.map((stage) => (
                  <tr
                    key={stage.key}
                    className={stage.key === "committedCapacity" ? "bg-amber-50/40" : ""}
                  >
                    <th scope="row" className="px-3 py-2.5 font-medium text-slate-700">
                      {stage.shortLabel}
                      {stage.key === "committedCapacity" ? (
                        <span className="ml-1 text-[10px] font-normal text-amber-700">
                          assumption
                        </span>
                      ) : null}
                    </th>
                    <td className="px-3 py-2.5 text-right font-mono text-emerald-700">
                      {formatUsd(stage.incrementalSavingsMicros)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-800">
                      {formatUsd(stage.afterMonthlyMicros)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Per-line cards */}
      <section aria-labelledby="per-line-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2
              id="per-line-heading"
              className="text-xl font-semibold tracking-tight text-slate-950"
            >
              Line-by-line breakdown
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {result.lines.length} workload {result.lines.length === 1 ? "line" : "lines"} ·{" "}
              {createdAt
                ? `Saved ${new Date(createdAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC`
                : "Calculated in your session"}
            </p>
          </div>
        </div>
        {result.lines.map((scenario, index) => (
          <LineCard key={scenario.lineId} scenario={scenario} index={index} />
        ))}
      </section>

      {/* Assumptions */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-slate-950">
              Assumptions we made
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              If one of these does not match your business, treat the savings as directional and
              adjust the inputs.
            </p>
          </div>
        </div>
        <ul className="mt-4 grid gap-2.5 md:grid-cols-2">
          {result.assumptions.map((assumption) => (
            <li
              key={assumption}
              className="flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-600"
            >
              <span
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600"
                aria-hidden="true"
              />
              {assumption}
            </li>
          ))}
        </ul>
      </section>

      {/* Sources */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 sm:p-6">
        <h2 className="text-lg font-semibold tracking-tight text-slate-950">
          Official pricing sources
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Every rate in this report comes from the provider pages below. Prices change — confirm the
          checked date and the live page before making a decision.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {result.sources.map((source) => (
            <div key={source.providerId} className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">{source.providerName}</h3>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600">
                  checked {source.checkedDate}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                <a
                  href={source.pricingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded font-medium text-emerald-800 underline decoration-emerald-300 underline-offset-2 hover:text-emerald-950"
                >
                  Pricing page
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
                <a
                  href={source.modelsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded font-medium text-slate-600 underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
                >
                  Model docs
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
                {source.docsUrl ? (
                  <a
                    href={source.docsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded font-medium text-slate-600 underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
                  >
                    Batch docs
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
