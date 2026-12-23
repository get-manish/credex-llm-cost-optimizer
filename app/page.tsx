import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  BarChart3,
  Calculator,
  Check,
  DatabaseZap,
  FileLock2,
  Layers3,
  LockKeyhole,
  Route,
  ShieldCheck,
  Sparkles,
  TimerReset,
  TriangleAlert,
} from "lucide-react";
import { SiteHeader } from "@/components/site/Header";
import { SiteFooter } from "@/components/site/Footer";
import { calculateOptimization } from "@/domain/engine/calculate";
import {
  PRICING_CHECKED_DATE,
  PRICING_VERSION,
  getModelsGroupedByProvider,
} from "@/domain/pricing/catalogue";
import { formatUsd } from "@/domain/money";
import { createSampleLines } from "@/domain/workload/schema";
import { MODEL_TIER_LABELS } from "@/domain/tiers/model-tiers";
import type { ModelTier } from "@/domain/pricing/types";

export const metadata: Metadata = {
  title: "Find the defensible savings in your LLM bill",
  description:
    "A free LLM cost optimizer: enter workloads manually or in plain English, review every assumption, and get deterministic savings scenarios from official provider prices.",
  alternates: { canonical: "/" },
};

const LEVERS = [
  {
    step: "01",
    name: "Eligible model downgrade",
    icon: Layers3,
    description:
      "Filters the catalogue by task-specific quality tier, context limits, and your quality requirement, then picks the cheapest eligible model. If the current model is already cheapest, it stays.",
  },
  {
    step: "02",
    name: "Prompt caching",
    icon: DatabaseZap,
    description:
      "Applies the selected provider's published cache write and read prices only to the repeated-prefix share you enter. No write surcharge is invented, and storage fees are excluded where not modelled.",
  },
  {
    step: "03",
    name: "Batch pricing",
    icon: TimerReset,
    description:
      "Uses each provider's published batch rates only on the share of requests you mark as batch-eligible. If a provider doesn't publish batch pricing we verified, the lever is skipped.",
  },
  {
    step: "04",
    name: "Easy-request routing",
    icon: Route,
    description:
      "Assumes 20% of non-frontier traffic can go to the cheapest capable small-tier model while 80% stays on the primary recommendation. Disabled entirely for frontier-only lines.",
  },
  {
    step: "05",
    name: "Committed capacity",
    icon: BadgeCheck,
    description:
      "Applies a 20% discount to remaining spend — clearly labelled as an assignment assumption for Meterline, not a publicly verified offer. You can read the effect without it in the breakdown.",
  },
];

const PROVIDER_ORDER: ModelTier[] = ["flagship", "mid", "small"];

export default function LandingPage() {
  const sampleResult = calculateOptimization(createSampleLines());
  const sampleMaxLever = sampleResult.leverStages.reduce(
    (max, stage) => (stage.incrementalSavingsMicros > max ? stage.incrementalSavingsMicros : max),
    1n,
  );
  const providerGroups = getModelsGroupedByProvider();

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main id="main-content" className="flex-1">
        {/* Hero */}
        <section className="hero-grid relative overflow-hidden bg-slate-950 text-white">
          <div
            className="pointer-events-none absolute -top-40 left-1/2 h-[560px] w-[900px] -translate-x-1/2 rounded-full bg-emerald-500/20 blur-3xl"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute right-[-120px] bottom-[-160px] h-[420px] w-[420px] rounded-full bg-teal-400/10 blur-3xl"
            aria-hidden="true"
          />
          <div className="relative mx-auto grid max-w-7xl gap-14 px-4 pt-16 pb-20 sm:px-6 lg:grid-cols-[1.08fr_0.92fr] lg:items-center lg:px-8 lg:pt-24 lg:pb-28">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3.5 py-1.5 text-xs font-medium text-emerald-200">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Free · No login to calculate · Prices checked {PRICING_CHECKED_DATE}
              </p>
              <h1 className="mt-6 text-4xl leading-[1.06] font-semibold tracking-tight text-balance sm:text-5xl lg:text-6xl">
                Find the defensible savings in your{" "}
                <span className="bg-gradient-to-r from-emerald-300 via-teal-200 to-lime-200 bg-clip-text text-transparent">
                  LLM bill.
                </span>
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-8 text-pretty text-slate-300">
                Enter one or more AI workloads manually — or describe them in plain English for a
                reviewable AI draft. Get a transparent, deterministic cost plan from officially
                published list prices, with every assumption on the page.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link
                  href="/analyze"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-6 py-3.5 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-950/30 transition hover:bg-emerald-400"
                >
                  Analyze my LLM spend
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href="#how-it-works"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-white/10"
                >
                  See how the math works
                </Link>
              </div>
              <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-300">
                {[
                  "No email required to see results",
                  "Manual entry works without an AI key",
                  "No LLM in any cost calculation",
                ].map((item) => (
                  <li key={item} className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            {/* Illustrative sample card */}
            <div className="relative">
              <div
                className="absolute -inset-3 rounded-[28px] bg-gradient-to-br from-emerald-400/20 via-transparent to-teal-300/10 blur-xl"
                aria-hidden="true"
              />
              <div className="relative rounded-2xl border border-white/10 bg-slate-900/85 p-6 shadow-2xl shadow-black/40 backdrop-blur sm:p-7">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium tracking-[0.12em] text-emerald-300 uppercase">
                      Illustrative sample workload
                    </p>
                    <p className="mt-1 text-sm text-slate-400">
                      Not a customer result. Computed by the live engine from two example lines and
                      the current catalogue.
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1 text-xs font-semibold text-emerald-200">
                    {sampleResult.savingsPercent.toFixed(1)}% lower
                  </span>
                </div>

                <div className="mt-6 grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                    <p className="text-xs text-slate-300">Today, modelled</p>
                    <p className="mt-1 font-mono text-2xl font-semibold tracking-tight text-white">
                      {formatUsd(sampleResult.baselineMonthlyMicros, { cents: false })}
                      <span className="ml-1 font-sans text-xs font-normal text-slate-400">/mo</span>
                    </p>
                  </div>
                  <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.07] p-4">
                    <p className="text-xs text-emerald-200/80">Optimized, modelled</p>
                    <p className="mt-1 font-mono text-2xl font-semibold tracking-tight text-emerald-200">
                      {formatUsd(sampleResult.optimizedMonthlyMicros, { cents: false })}
                      <span className="ml-1 font-sans text-xs font-normal text-emerald-200/70">
                        /mo
                      </span>
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex items-end justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                  <div>
                    <p className="text-xs text-slate-300">Modelled monthly savings</p>
                    <p className="font-mono text-3xl font-semibold tracking-tight text-white">
                      {formatUsd(sampleResult.monthlySavingsMicros)}
                    </p>
                  </div>
                  <p className="text-right text-xs leading-5 text-slate-400">
                    {formatUsd(sampleResult.annualSavingsMicros, { cents: false })}/yr
                    <br />
                    before validating trade-offs
                  </p>
                </div>

                <div className="mt-5 space-y-2.5">
                  {sampleResult.leverStages.map((stage) => {
                    const widthPct = Math.max(
                      2,
                      Math.round(Number((stage.incrementalSavingsMicros * 100n) / sampleMaxLever)),
                    );
                    return (
                      <div
                        key={stage.key}
                        className="grid grid-cols-[88px_1fr_64px] items-center gap-3 text-xs"
                      >
                        <span className="text-slate-400">{stage.shortLabel}</span>
                        <span className="h-1.5 overflow-hidden rounded-full bg-white/10">
                          <span
                            className="block h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-300"
                            style={{ width: `${widthPct}%` }}
                          />
                        </span>
                        <span className="text-right font-mono text-slate-300">
                          {formatUsd(stage.incrementalSavingsMicros, { cents: false })}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <p className="mt-5 text-[11px] leading-5 text-slate-400">
                  Includes the assignment&apos;s 20% committed-capacity assumption. Lever savings
                  are applied in sequence, so they add up exactly to total savings.
                </p>
              </div>
            </div>
          </div>

          {/* Provider strip */}
          <div className="relative border-t border-white/10 bg-slate-950/60">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-4 py-5 text-xs font-medium tracking-wide text-slate-400 uppercase sm:px-6 lg:px-8">
              <span className="text-slate-400">Official list prices from</span>
              {providerGroups.map((group) => (
                <span key={group.providerId} className="text-slate-300">
                  {group.providerName}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Honesty features */}
        <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="max-w-3xl">
            <p className="text-xs font-semibold tracking-[0.16em] text-emerald-700 uppercase">
              Built to be checked
            </p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance text-slate-950 sm:text-4xl">
              A savings estimate you can audit — line by line.
            </h2>
            <p className="mt-4 text-base leading-7 text-slate-600">
              Most cost calculators hide a single blended number. This one shows the model switch,
              cache math, batch share, routing split, and committed-capacity assumption as separate,
              incremental steps.
            </p>
          </div>

          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {[
              {
                icon: Calculator,
                title: "Deterministic math, not AI guesses",
                body: "A pure TypeScript engine uses exact integer currency arithmetic. The LLM is used only — optionally — to turn a plain-English description into editable workload fields.",
              },
              {
                icon: ShieldCheck,
                title: "Inferred fields are flagged",
                body: "AI-extracted numbers carry visible inferred badges and notes. You review and edit every estimate before any cost calculation runs.",
              },
              {
                icon: LockKeyhole,
                title: "Share the report, not your identity",
                body: "Public report pages, API payloads, metadata, and OG images are built from an allowlisted payload with no email, company name, or raw description.",
              },
            ].map((item) => (
              <article
                key={item.title}
                className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm shadow-slate-200/60"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <item.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-base font-semibold text-slate-950">{item.title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{item.body}</p>
              </article>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="border-y border-slate-200 bg-white">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
            <div className="grid gap-12 lg:grid-cols-[0.85fr_1.15fr]">
              <div>
                <p className="text-xs font-semibold tracking-[0.16em] text-emerald-700 uppercase">
                  How it works
                </p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance text-slate-950 sm:text-4xl">
                  From a rough workload description to a reviewable cost plan in minutes.
                </h2>
                <p className="mt-4 text-base leading-7 text-slate-600">
                  Two entry paths, one deterministic engine. Plain-English intake is optional and
                  never required to get a result.
                </p>
                <Link
                  href="/analyze"
                  className="mt-7 inline-flex items-center gap-2 rounded-xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-800"
                >
                  Start an analysis
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>

              <ol className="space-y-4">
                {[
                  {
                    n: "1",
                    title: "Describe it — or type the numbers yourself",
                    body: "Enter provider/model, monthly requests, input/output tokens per request, task type, quality bar, repeated-prefix share, and batch-eligible share. Or paste a plain-English description and let strict structured output draft the fields.",
                    detail:
                      "Manual mode needs no AI key. Plain-English mode uses one bounded, budget-capped LLM call.",
                  },
                  {
                    n: "2",
                    title: "Review every inferred field",
                    body: "AI-drafted values arrive in an editable workload builder with an “Inferred” badge on each estimated field and the model's notes beside it. Fix anything that doesn't match your traffic.",
                    detail:
                      "Nothing is calculated until you press the button. Draft lines are kept in your browser only.",
                  },
                  {
                    n: "3",
                    title: "Get an incremental savings plan",
                    body: "See current vs. optimized monthly spend, annual savings, per-line reasoning, top-three alternatives, a lever chart, and every official source URL with its checked date.",
                    detail:
                      "Savings over $1,000/month unlock a Meterline conversation prompt; low-savings results say so honestly.",
                  },
                ].map((step) => (
                  <li
                    key={step.n}
                    className="flex gap-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-5 sm:p-6"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-700 font-mono text-sm font-semibold text-white">
                      {step.n}
                    </span>
                    <div>
                      <h3 className="text-base font-semibold text-slate-950">{step.title}</h3>
                      <p className="mt-1.5 text-sm leading-6 text-slate-600">{step.body}</p>
                      <p className="mt-2 text-xs leading-5 text-slate-600">{step.detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* Levers */}
        <section id="levers" className="relative overflow-hidden bg-slate-950 text-white">
          <div
            className="dot-grid pointer-events-none absolute inset-0 opacity-30"
            aria-hidden="true"
          />
          <div className="relative mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
            <div className="max-w-3xl">
              <p className="text-xs font-semibold tracking-[0.16em] text-emerald-300 uppercase">
                The optimization stack
              </p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                Five levers, applied in one fixed order. No double-counting.
              </h2>
              <p className="mt-4 text-base leading-7 text-slate-300">
                Each lever is incremental: its saving is the difference between the scenario
                immediately before it and the scenario immediately after it. That makes every dollar
                traceable — and the lever contributions always add up to total savings.
              </p>
            </div>

            <ol className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-5">
              {LEVERS.map((lever, index) => (
                <li
                  key={lever.step}
                  className={`relative rounded-2xl border p-5 ${
                    index === 4
                      ? "border-amber-300/30 bg-amber-300/[0.06]"
                      : "border-white/10 bg-white/[0.04]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                        index === 4
                          ? "bg-amber-300/15 text-amber-200"
                          : "bg-emerald-400/10 text-emerald-300"
                      }`}
                    >
                      <lever.icon className="h-4.5 w-4.5" aria-hidden="true" />
                    </span>
                    <span className="font-mono text-xs text-slate-400">{lever.step}</span>
                  </div>
                  <h3 className="mt-4 text-sm font-semibold text-white">{lever.name}</h3>
                  <p className="mt-2 text-xs leading-5 text-slate-300">{lever.description}</p>
                </li>
              ))}
            </ol>

            <div className="mt-6 flex items-start gap-3 rounded-2xl border border-amber-300/20 bg-amber-300/[0.06] p-4 text-sm leading-6 text-amber-100/90">
              <TriangleAlert
                className="mt-0.5 h-5 w-5 shrink-0 text-amber-300"
                aria-hidden="true"
              />
              <p>
                <strong className="font-semibold text-amber-100">Honest labeling:</strong> the final
                20% committed-capacity lever is an assignment assumption for Meterline. It is not
                presented as a current public offer and can be separated from the operational
                savings in every result.
              </p>
            </div>
          </div>
        </section>

        {/* Provider pricing snapshot */}
        <section id="pricing-sources" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="max-w-3xl">
              <p className="text-xs font-semibold tracking-[0.16em] text-emerald-700 uppercase">
                Model catalogue &amp; pricing sources
              </p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance text-slate-950 sm:text-4xl">
                Six providers. Published prices. Real check dates.
              </h2>
              <p className="mt-4 text-base leading-7 text-slate-600">
                Every model in the engine is here with its standard USD list price per million
                tokens. Missing cache or batch prices are treated as unavailable, never guessed.
                Tiers are task-specific with judgment calls documented in the repository.
              </p>
            </div>
            <p className="shrink-0 rounded-xl border border-slate-200 bg-white px-4 py-3 font-mono text-xs text-slate-600">
              Catalogue {PRICING_VERSION}
              <br />
              Checked {PRICING_CHECKED_DATE}
            </p>
          </div>

          <div className="mt-10 grid min-w-0 gap-5 lg:grid-cols-2">
            {providerGroups.map((group) => {
              const models = [...group.models].sort(
                (a, b) =>
                  PROVIDER_ORDER.indexOf(a.baseTier) - PROVIDER_ORDER.indexOf(b.baseTier) ||
                  a.displayName.localeCompare(b.displayName),
              );
              const source = models[0]?.pricingUrl;
              return (
                <article
                  key={group.providerId}
                  className="max-w-full min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 sm:p-6"
                >
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-2">
                    <div className="min-w-0">
                      <h3 className="text-lg font-semibold tracking-tight text-slate-950">
                        {group.providerName}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Standard list prices, USD per 1M tokens
                      </p>
                    </div>
                    {source ? (
                      <a
                        href={source}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded text-xs font-semibold text-emerald-700 underline decoration-emerald-300 underline-offset-4 hover:text-emerald-900"
                      >
                        Official pricing
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>
                  <div
                    role="region"
                    aria-label={`${group.providerName} model pricing table`}
                    tabIndex={0}
                    className="mt-4 max-w-full min-w-0 [scrollbar-width:thin] [scrollbar-color:#cbd5e1_transparent] overflow-x-auto overscroll-x-contain rounded-sm pb-1"
                  >
                    <table className="w-full min-w-[420px] table-fixed text-left text-sm">
                      <caption className="sr-only">
                        {group.providerName} models, base tiers, and standard list prices in USD per
                        million tokens
                      </caption>
                      <colgroup>
                        <col className="w-[43%]" />
                        <col className="w-[19%]" />
                        <col className="w-[19%]" />
                        <col className="w-[19%]" />
                      </colgroup>
                      <thead>
                        <tr className="border-b border-slate-200 text-xs text-slate-600">
                          <th scope="col" className="py-2 pr-3 font-medium">
                            Model
                          </th>
                          <th scope="col" className="py-2 pr-3 font-medium whitespace-nowrap">
                            Base tier
                          </th>
                          <th scope="col" className="py-2 pr-3 text-right font-medium">
                            Input
                          </th>
                          <th scope="col" className="py-2 text-right font-medium">
                            Output
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {models.map((model) => (
                          <tr key={model.id} className="border-b border-slate-100 last:border-0">
                            <td className="min-w-0 py-2.5 pr-3">
                              <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
                                <span className="min-w-0 font-medium [overflow-wrap:anywhere] text-slate-800">
                                  {model.displayName}
                                </span>
                                {model.availabilityNote ? (
                                  <span className="shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                    Preview
                                  </span>
                                ) : null}
                              </div>
                              <span className="mt-0.5 block max-w-full font-mono text-[11px] leading-4 [overflow-wrap:anywhere] [word-break:normal] text-slate-600">
                                {model.apiModelId}
                              </span>
                            </td>
                            <td className="py-2.5 pr-3 text-xs whitespace-nowrap text-slate-600">
                              {MODEL_TIER_LABELS[model.baseTier]}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono text-xs whitespace-nowrap text-slate-700">
                              ${model.pricing.inputUsdPerMillion}
                            </td>
                            <td className="py-2.5 text-right font-mono text-xs whitespace-nowrap text-slate-700">
                              ${model.pricing.outputUsdPerMillion}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p
                    className="mt-2 text-[11px] leading-4 text-slate-500 sm:hidden"
                    aria-hidden="true"
                  >
                    <span aria-hidden="true">↔</span> Scroll the table sideways to see all prices
                  </p>
                  <p className="mt-3 text-[11px] leading-5 text-slate-600">
                    Checked {models[0]?.checkedDate ?? PRICING_CHECKED_DATE}. Context limit used for
                    pricing:{" "}
                    {Math.max(
                      ...models.map((model) => model.effectiveContextTokens),
                    ).toLocaleString("en-US")}{" "}
                    tokens on the largest model. Task-specific tiers and evidence are documented in
                    MODEL_TIERS.md.
                  </p>
                </article>
              );
            })}
          </div>
          <p className="mt-5 text-xs leading-5 text-slate-600">
            Prices exclude taxes, negotiated enterprise rates, and unmodelled fees. DeepSeek uses
            conservative peak rates; OpenAI uses short-context rates; Together uses standard (not
            US-only) serverless rates; Gemini 3.5 Flash-Lite caching is treated as unavailable
            because its explicit cache carries an hourly storage fee. Always confirm on the linked
            official page before acting.
          </p>
        </section>

        {/* Privacy */}
        <section id="privacy" className="border-y border-slate-200 bg-white">
          <div className="mx-auto grid max-w-7xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-2 lg:items-center lg:px-8">
            <div>
              <p className="text-xs font-semibold tracking-[0.16em] text-emerald-700 uppercase">
                Privacy by construction
              </p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance text-slate-950 sm:text-4xl">
                Your report is public. Your identity is not.
              </h2>
              <p className="mt-4 text-base leading-7 text-slate-600">
                When you ask us to save or email a report, your email, optional company and role,
                and plain-English description are never copied into the public report payload. The
                public page is built from an allowlisted schema containing workload numbers, model
                recommendations, costs, assumptions, and source links only.
              </p>
              <Link
                href="/privacy"
                className="mt-6 inline-flex items-center gap-1.5 rounded text-sm font-semibold text-emerald-700 underline decoration-emerald-300 underline-offset-4 hover:text-emerald-900"
              >
                Read the privacy notice
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6">
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  {
                    label: "Public report payload",
                    detail: "Allowlisted costs, models, assumptions, sources",
                    ok: true,
                  },
                  {
                    label: "Open Graph & Twitter metadata",
                    detail: "Savings totals and report title only",
                    ok: true,
                  },
                  {
                    label: "Email, company, role",
                    detail: "Stored in private lead rows only — never in report JSON",
                    ok: true,
                  },
                  {
                    label: "Raw plain-English description",
                    detail:
                      "Sent to Google Gemini only when you use optional intake; never saved in a report",
                    ok: true,
                  },
                ].map((row) => (
                  <div key={row.label} className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="flex items-start gap-2.5">
                      <FileLock2
                        className="mt-0.5 h-4.5 w-4.5 shrink-0 text-emerald-700"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{row.label}</p>
                        <p className="mt-1 text-xs leading-5 text-slate-600">{row.detail}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-[11px] leading-5 text-slate-600">
                Browser draft state stores only workload lines in localStorage — never email or
                company fields. Server secrets stay server-side.
              </p>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="mx-auto max-w-4xl px-4 py-20 sm:px-6 lg:px-8">
          <p className="text-xs font-semibold tracking-[0.16em] text-emerald-700 uppercase">FAQ</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance text-slate-950 sm:text-4xl">
            Questions a careful engineer would ask.
          </h2>
          <div className="mt-8 space-y-3">
            {[
              {
                q: "Is this an AI cost calculator?",
                a: "Only the optional plain-English intake uses an LLM — to extract workload fields with strict structured output. Every price lookup, model selection, lever calculation, and total is deterministic TypeScript with exact integer money math.",
              },
              {
                q: "What happens if AI intake is unavailable?",
                a: "Your description stays in the form, and the app points you to the manual workload builder, which has every field needed to calculate results. Manual entry never requires a Gemini API key. Intake also enforces a per-IP rate limit and a hard $5/day LLM spend cap, failing closed when budget accounting cannot be verified.",
              },
              {
                q: "Are model tiers official rankings?",
                a: "No. Base tiers reflect provider positioning and public price/lineup information; task-specific promotions are labelled judgment calls. MODEL_TIERS.md separates measured/public evidence from analyst judgment and links the sources so you can disagree.",
              },
              {
                q: "Why does the 20% committed-capacity lever look different?",
                a: "Because it is an assignment assumption for Meterline, not a price we verified from a public offer. It is shown separately, labelled on every result, and excluded from any claim that operational model changes alone produce that saving.",
              },
              {
                q: "What data do you store?",
                a: "If you only analyze manually without saving, your draft stays in your browser. If you save a report, the public-safe payload is stored in Supabase. If you request an email, your email and optional company, role, and spend band are stored privately and sent to Resend to deliver the link. No analytics scripts are included.",
              },
            ].map((item) => (
              <details
                key={item.q}
                className="group rounded-2xl border border-slate-200 bg-white p-5 open:shadow-sm"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-left text-base font-semibold text-slate-900">
                  {item.q}
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-600 transition group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="mt-3 text-sm leading-7 text-slate-600">{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Final CTA */}
        <section className="mx-auto max-w-7xl px-4 pb-20 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-3xl bg-slate-950 px-6 py-12 text-center text-white sm:px-12 sm:py-16">
            <div
              className="pointer-events-none absolute top-0 left-1/2 h-72 w-[640px] -translate-x-1/2 rounded-full bg-emerald-500/25 blur-3xl"
              aria-hidden="true"
            />
            <div className="relative mx-auto max-w-2xl">
              <BarChart3 className="mx-auto h-8 w-8 text-emerald-300" aria-hidden="true" />
              <h2 className="mt-5 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                See what your workloads could cost — without handing over your email.
              </h2>
              <p className="mt-4 text-base leading-7 text-slate-300">
                Start with the sample workload, or enter your own numbers. You only share an email
                if you want the report saved or sent to you.
              </p>
              <Link
                href="/analyze"
                className="mt-8 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-6 py-3.5 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-950/30 transition hover:bg-emerald-400"
              >
                Open the workload analyzer
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
