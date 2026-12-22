import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowUpRight, ShieldCheck, TriangleAlert } from "lucide-react";
import { ResultsDashboard } from "@/components/results/ResultsDashboard";
import { SiteFooter } from "@/components/site/Footer";
import { SiteHeader } from "@/components/site/Header";
import { formatUsd } from "@/domain/money";
import { publicReportToOptimizationResult } from "@/domain/reports/from-public";
import type { PublicReport } from "@/domain/reports/public-report";
import {
  PersistenceUnavailableError,
  ReportDataError,
  getPublicReportById,
} from "@/server/reports/repository";

export const dynamic = "force-dynamic";

type ReportLoad =
  | { status: "ok"; id: string; report: PublicReport }
  | { status: "not_found" }
  | { status: "unavailable" };

async function loadReport(reportId: string): Promise<ReportLoad> {
  try {
    const stored = await getPublicReportById(reportId);
    if (!stored) return { status: "not_found" };
    return { status: "ok", id: stored.id, report: stored.report };
  } catch (error) {
    if (error instanceof PersistenceUnavailableError || error instanceof ReportDataError) {
      return { status: "unavailable" };
    }
    return { status: "unavailable" };
  }
}

function reportSummary(report: PublicReport): string {
  const monthly = formatUsd(BigInt(report.monthlySavingsMicros));
  if (report.savingsState === "low") {
    return `A privacy-safe LLM cost report: modelled monthly spend ${formatUsd(BigInt(report.baselineMonthlyMicros))} today and ${formatUsd(BigInt(report.optimizedMonthlyMicros))} optimized (${monthly}/month modelled savings). Assumptions and official pricing sources are visible on the page.`;
  }
  return `A privacy-safe LLM cost report: ${monthly}/month in modelled savings (${formatUsd(BigInt(report.annualSavingsMicros))}/year) from deterministic official list-price scenarios. Every lever, assumption, and pricing source is shown.`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ reportId: string }>;
}): Promise<Metadata> {
  const { reportId } = await params;
  const loaded = await loadReport(reportId);
  if (loaded.status !== "ok") {
    return {
      title: loaded.status === "not_found" ? "Report not found" : "Report temporarily unavailable",
      robots: { index: false, follow: false },
    };
  }
  const { report, id } = loaded;
  const monthly = formatUsd(BigInt(report.monthlySavingsMicros));
  const title = `${monthly}/mo modelled LLM savings · Cost report`;
  const description = reportSummary(report);
  const imageAlt = `Meterline LLM cost report: ${monthly} per month in modelled savings`;
  return {
    title,
    description,
    robots: { index: false, follow: true },
    openGraph: {
      type: "article",
      siteName: "Meterline LLM Cost Optimizer",
      title,
      description,
      url: `/report/${id}`,
      images: [
        {
          url: `/report/${id}/opengraph-image`,
          width: 1200,
          height: 630,
          alt: imageAlt,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [{ url: `/report/${id}/opengraph-image`, alt: imageAlt }],
    },
  };
}

export default async function PublicReportPage({
  params,
}: {
  params: Promise<{ reportId: string }>;
}) {
  const { reportId } = await params;
  const loaded = await loadReport(reportId);

  if (loaded.status === "not_found") notFound();

  if (loaded.status === "unavailable") {
    return (
      <div className="flex min-h-screen flex-col">
        <SiteHeader />
        <main id="main-content" className="flex flex-1 items-center justify-center px-4 py-20">
          <div className="w-full max-w-lg rounded-2xl border border-amber-200 bg-white p-8 text-center shadow-sm">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
              <TriangleAlert className="h-6 w-6" aria-hidden="true" />
            </span>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-950">
              This report is temporarily unavailable
            </h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              We could not load the stored report right now — the persistence service may not be
              configured or may be briefly unreachable. Your workload is unaffected; you can run a
              fresh analysis in the meantime.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href="/analyze"
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800"
              >
                Run a new analysis
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Back to home
              </Link>
            </div>
          </div>
        </main>
        <SiteFooter />
      </div>
    );
  }

  const result = publicReportToOptimizationResult(loaded.report);
  const createdAt = loaded.report.createdAt;

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main id="main-content" className="flex-1">
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <Link
              href="/analyze"
              className="inline-flex items-center gap-1.5 rounded-lg text-sm font-semibold text-slate-600 transition hover:text-emerald-800"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Run your own analysis
            </Link>
            <p className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-800">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Shared report · no personal details included
            </p>
          </div>

          <ResultsDashboard result={result} mode="public" createdAt={createdAt} />

          <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-sm shadow-slate-200/50 sm:p-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-slate-950">
                  Want this for your own workloads?
                </h2>
                <p className="mt-1 max-w-xl text-sm leading-6 text-slate-600">
                  Manual entry needs no login and no AI key. Save your own privacy-safe report link
                  to share it with your team.
                </p>
              </div>
              <Link
                href="/analyze"
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800"
              >
                Open the analyzer
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </section>

          <p className="mt-5 text-[11px] leading-5 text-slate-600">
            Report ID <span className="font-mono">{loaded.id}</span>. This public report was built
            from an allowlisted payload containing workload inputs, costs, model names, assumptions,
            and source links only. It never contains the creator&apos;s email, company, role, or
            plain-English description.
          </p>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
