"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { GlobalLeverStage } from "@/domain/pricing/types";
import { formatUsd, formatUsdCompact } from "@/domain/money";

const BAR_COLORS: Record<string, string> = {
  downgrade: "#047857",
  caching: "#0d9488",
  batch: "#0891b2",
  routing: "#2563eb",
  committedCapacity: "#d97706",
};

function compactDollar(value: number): string {
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}k`;
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

export function SavingsLeverChart({ stages }: { stages: GlobalLeverStage[] }) {
  const data = stages.map((stage) => ({
    key: stage.key,
    name: stage.shortLabel,
    savingsDollars: Number(stage.incrementalSavingsMicros) / 1_000_000,
    fullLabel: stage.label,
    afterLabel: formatUsd(stage.afterMonthlyMicros),
    formatted: formatUsd(stage.incrementalSavingsMicros),
  }));
  const totalSavings =
    stages.reduce((sum, s) => sum + Number(s.incrementalSavingsMicros), 0) / 1_000_000;

  if (totalSavings <= 0) {
    return (
      <div className="flex h-[250px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 text-center">
        <p className="text-sm font-semibold text-slate-700">No incremental savings to chart yet</p>
        <p className="mt-1 max-w-sm text-xs leading-5 text-slate-600">
          This workload is already close to the cheapest eligible configuration under the current
          assumptions. Zero-value levers are listed below.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div
        className="h-[260px] w-full"
        role="img"
        aria-label="Horizontal bar chart of incremental monthly savings by optimization lever"
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            layout="vertical"
            margin={{ top: 4, right: 20, bottom: 4, left: 8 }}
            barCategoryGap={14}
          >
            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
            <XAxis
              type="number"
              tickFormatter={(value: number) => compactDollar(value)}
              tick={{ fill: "#64748b", fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              domain={[0, "auto"]}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={78}
              tick={{ fill: "#334155", fontSize: 12, fontWeight: 500 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              cursor={{ fill: "rgba(15, 23, 42, 0.04)" }}
              formatter={(value: unknown) => [
                formatUsdCompact(BigInt(Math.round(Number(value) * 1_000_000))),
                "Incremental savings",
              ]}
              labelFormatter={(label: unknown) => {
                const row = data.find((d) => d.name === label);
                return row
                  ? `${row.fullLabel} · spend after step: ${row.afterLabel}/mo`
                  : String(label);
              }}
              contentStyle={{
                borderRadius: 12,
                borderColor: "#e2e8f0",
                fontSize: 12,
                boxShadow: "0 10px 30px rgba(15,23,42,0.12)",
              }}
            />
            <Bar dataKey="savingsDollars" radius={[0, 6, 6, 0]} isAnimationActive={false}>
              {data.map((entry) => (
                <Cell key={entry.key} fill={BAR_COLORS[entry.key] ?? "#047857"} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-[11px] leading-5 text-slate-600">
        Bars show incremental monthly savings in order: downgrade → caching → batch → routing →
        committed capacity. Amber marks the committed-capacity assignment assumption.
      </p>
    </div>
  );
}
