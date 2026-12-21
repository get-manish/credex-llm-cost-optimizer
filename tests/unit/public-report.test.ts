import { describe, expect, it } from "vitest";
import { calculateOptimization } from "@/domain/engine/calculate";
import { publicReportToOptimizationResult } from "@/domain/reports/from-public";
import {
  buildPublicReport,
  publicReportSchema,
  sanitizePublicReport,
} from "@/domain/reports/public-report";
import { createSampleLines } from "@/domain/workload/schema";

const PII_MARKER_EMAIL = "private.person@example-corp.test";
const PII_MARKER_COMPANY = "Secret Widgets Incorporated";
const PII_MARKER_DESCRIPTION =
  "Confidential plain English description with internal project codename";

function makeReport() {
  const lines = createSampleLines();
  const result = calculateOptimization(lines);
  return buildPublicReport({
    result,
    lines,
    createdAt: "2026-12-22T10:15:00.000Z",
  });
}

describe("privacy-safe public report payload", () => {
  it("builds an allowlisted report that validates against the public schema", () => {
    const report = makeReport();
    expect(publicReportSchema.safeParse(report).success).toBe(true);
    expect(report.schemaVersion).toBe(1);
    expect(report.lines).toHaveLength(2);
    expect(report.leverStages).toHaveLength(5);
    expect(report.sources.length).toBeGreaterThan(0);
    for (const line of report.lines) {
      expect(line.alternatives.length).toBeLessThanOrEqual(3);
      expect(line.pricingSources.length).toBeGreaterThan(0);
    }
    expect(report.monthlySavingsMicros).toBe(
      (BigInt(report.baselineMonthlyMicros) - BigInt(report.optimizedMonthlyMicros)).toString(),
    );
  });

  it("strips injected email, company, role, and description fields from the public payload", () => {
    const report = makeReport();
    const polluted = {
      ...report,
      email: PII_MARKER_EMAIL,
      companyName: PII_MARKER_COMPANY,
      role: "VP Engineering",
      description: PII_MARKER_DESCRIPTION,
      leadId: "00000000-0000-0000-0000-000000000001",
      lines: report.lines.map((line) => ({
        ...line,
        email: PII_MARKER_EMAIL,
        companyName: PII_MARKER_COMPANY,
      })),
    };
    const sanitized = sanitizePublicReport(polluted);
    expect(sanitized).not.toBeNull();
    const serialized = JSON.stringify(sanitized);
    expect(serialized).not.toContain(PII_MARKER_EMAIL);
    expect(serialized).not.toContain(PII_MARKER_COMPANY);
    expect(serialized).not.toContain(PII_MARKER_DESCRIPTION);
    expect(serialized).not.toContain("VP Engineering");
    expect(serialized).not.toContain("leadId");
    expect(serialized).not.toContain("email");
    expect(serialized).not.toContain("companyName");
    expect(serialized).not.toContain("description");
    expect(Object.keys(sanitized!)).toEqual(Object.keys(report));
    expect(Object.keys(sanitized!.lines[0]!)).toEqual(Object.keys(report.lines[0]!));
  });

  it("rejects malformed or PII-shaped report payloads instead of passing them through", () => {
    expect(sanitizePublicReport(null)).toBeNull();
    expect(sanitizePublicReport({ ...makeReport(), monthlySavingsMicros: "1.5" })).toBeNull();
    expect(sanitizePublicReport({ ...makeReport(), leverStages: [] })).toBeNull();
    expect(sanitizePublicReport({ ...makeReport(), savingsState: "amazing" })).toBeNull();
  });

  it("round-trips the public report back to display totals without loss", () => {
    const report = makeReport();
    const result = publicReportToOptimizationResult(report);
    expect(result.monthlySavingsMicros.toString()).toBe(report.monthlySavingsMicros);
    expect(result.baselineMonthlyMicros.toString()).toBe(report.baselineMonthlyMicros);
    expect(result.optimizedMonthlyMicros.toString()).toBe(report.optimizedMonthlyMicros);
    expect(result.annualSavingsMicros.toString()).toBe(report.annualSavingsMicros);
    expect(result.lines).toHaveLength(report.lines.length);
    expect(result.leverStages).toHaveLength(5);

    let leverSum = 0n;
    for (const value of Object.values(result.leverSavingsMicros)) leverSum += value;
    expect(leverSum).toBe(result.monthlySavingsMicros);
    for (const line of result.lines) {
      expect(line.pricingSources.length).toBeGreaterThan(0);
    }
  });
});
