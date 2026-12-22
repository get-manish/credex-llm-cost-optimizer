import { ImageResponse } from "next/og";
import { formatUsd, formatUsdCompact } from "@/domain/money";
import {
  PersistenceUnavailableError,
  ReportDataError,
  getPublicReportById,
} from "@/server/reports/repository";

export const runtime = "nodejs";
export const alt = "Meterline LLM cost optimization report";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/**
 * Dynamic social image built ONLY from the allowlisted public report totals.
 * Email, company, role, description, and lead ids are never read here.
 */
export default async function OpenGraphImage({
  params,
}: {
  params: Promise<{ reportId: string }>;
}) {
  const { reportId } = await params;
  let summary: {
    monthlySavings: string;
    annualSavings: string;
    baseline: string;
    optimized: string;
    percent: string;
    state: string;
    pricingCheckedDate: string;
  } | null = null;

  try {
    const stored = await getPublicReportById(reportId);
    if (stored) {
      const { report } = stored;
      summary = {
        monthlySavings: formatUsd(BigInt(report.monthlySavingsMicros)),
        annualSavings: formatUsdCompact(BigInt(report.annualSavingsMicros)),
        baseline: formatUsd(BigInt(report.baselineMonthlyMicros), { cents: false }),
        optimized: formatUsd(BigInt(report.optimizedMonthlyMicros), { cents: false }),
        percent: `${report.savingsPercent.toFixed(1)}% lower`,
        state: report.savingsState,
        pricingCheckedDate: report.pricingCheckedDate,
      };
    }
  } catch (error) {
    if (!(error instanceof PersistenceUnavailableError || error instanceof ReportDataError)) {
      summary = null;
    }
  }

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "64px 72px",
        background: "linear-gradient(135deg, #0b1220 0%, #0f2a24 100%)",
        color: "#f8fafc",
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: 14,
              background: "#10b981",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#052e16",
              fontSize: 28,
              fontWeight: 700,
            }}
          >
            M
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 24, fontWeight: 700, letterSpacing: -0.3 }}>Meterline</span>
            <span style={{ fontSize: 15, color: "#94a3b8" }}>LLM Cost Optimizer</span>
          </div>
        </div>
        <span
          style={{
            display: "flex",
            alignItems: "center",
            borderRadius: 999,
            border: "1px solid rgba(110,231,183,0.35)",
            background: "rgba(16,185,129,0.12)",
            padding: "10px 18px",
            fontSize: 15,
            color: "#a7f3d0",
          }}
        >
          Privacy-safe public report
        </span>
      </div>

      {summary ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <span
            style={{
              fontSize: 16,
              letterSpacing: 2,
              textTransform: "uppercase",
              color: "#6ee7b7",
              fontWeight: 700,
            }}
          >
            {summary.state === "high"
              ? "High-savings scenario"
              : summary.state === "low"
                ? "Low-savings scenario"
                : "Modelled optimization scenario"}
          </span>
          <span style={{ fontSize: 76, fontWeight: 700, letterSpacing: -2, lineHeight: 1 }}>
            {summary.monthlySavings}
            <span style={{ fontSize: 30, fontWeight: 500, color: "#cbd5e1" }}>
              {" "}
              / month potential savings
            </span>
          </span>
          <span style={{ fontSize: 24, color: "#cbd5e1" }}>
            {summary.baseline} → {summary.optimized} monthly spend · {summary.percent} ·{" "}
            {summary.annualSavings}/yr
          </span>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <span style={{ fontSize: 68, fontWeight: 700, letterSpacing: -1.5, lineHeight: 1.05 }}>
            LLM cost optimization report
          </span>
          <span style={{ fontSize: 24, color: "#cbd5e1" }}>
            Deterministic scenarios from official list prices. Open the link for the full breakdown.
          </span>
        </div>
      )}

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderTop: "1px solid rgba(148,163,184,0.25)",
          paddingTop: 24,
          fontSize: 17,
          color: "#94a3b8",
        }}
      >
        <span>Deterministic estimates from official list prices — validate quality and terms.</span>
        <span>
          {summary
            ? `Prices checked ${summary.pricingCheckedDate}`
            : "official pricing sources on page"}
        </span>
      </div>
    </div>,
    { ...size },
  );
}
