import { beforeEach, describe, expect, it, vi } from "vitest";
import { calculateOptimization } from "@/domain/engine/calculate";
import { buildPublicReport } from "@/domain/reports/public-report";
import { createSampleLines } from "@/domain/workload/schema";

const { getPublicReportByIdMock } = vi.hoisted(() => ({
  getPublicReportByIdMock: vi.fn(),
}));

vi.mock("@/server/reports/repository", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/reports/repository")>();
  return { ...actual, getPublicReportById: getPublicReportByIdMock };
});

import { generateMetadata } from "@/app/report/[reportId]/page";

const REPORT_ID = "6f0f0c5e-7a1e-4a9b-9d2e-1a2b3c4d5e6f";
const EMAIL = "ceo.secret@example-corp.test";
const COMPANY = "Invisible Systems LLC";
const DESCRIPTION = "Secret plain-English description with board codename";

function storedWithInjectedPii() {
  const lines = createSampleLines();
  const result = calculateOptimization(lines);
  const report = buildPublicReport({
    result,
    lines,
    createdAt: "2026-12-22T12:00:00.000Z",
  });
  return {
    id: REPORT_ID,
    // Even if a buggy upstream object carried extra private keys, metadata
    // generation only reads allowlisted public totals.
    report: {
      ...report,
      email: EMAIL,
      companyName: COMPANY,
      description: DESCRIPTION,
      leadId: "lead-secret-123",
      lines: report.lines.map((line) => ({ ...line, email: EMAIL, companyName: COMPANY })),
    },
  };
}

describe("public report metadata privacy", () => {
  beforeEach(() => {
    getPublicReportByIdMock.mockReset();
  });

  it("builds Open Graph and Twitter metadata without email, company, or description", async () => {
    getPublicReportByIdMock.mockResolvedValue(storedWithInjectedPii());
    const metadata = await generateMetadata({ params: Promise.resolve({ reportId: REPORT_ID }) });
    const serialized = JSON.stringify(metadata);

    expect(serialized).not.toContain(EMAIL);
    expect(serialized).not.toContain(COMPANY);
    expect(serialized).not.toContain(DESCRIPTION);
    expect(serialized).not.toContain("lead-secret-123");
    expect(serialized.toLowerCase()).not.toContain("companyname");
    expect(serialized.toLowerCase()).not.toContain("email");

    expect(metadata.title).toMatch(/modelled LLM savings/);
    expect(metadata.openGraph?.title).toBe(metadata.title);
    expect(metadata.openGraph?.images).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          url: `/report/${REPORT_ID}/opengraph-image`,
          width: 1200,
          height: 630,
        }),
      ]),
    );
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: metadata.title,
    });
    expect(JSON.stringify(metadata.twitter)).toContain(`/report/${REPORT_ID}/opengraph-image`);
    expect(metadata.robots).toMatchObject({ index: false, follow: true });
  });

  it("returns a noindex not-found metadata object when the report does not exist", async () => {
    getPublicReportByIdMock.mockResolvedValue(null);
    const metadata = await generateMetadata({ params: Promise.resolve({ reportId: REPORT_ID }) });
    expect(metadata.title).toMatch(/Report not found/);
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
    expect(metadata.openGraph).toBeUndefined();
  });

  it("returns a safe unavailable metadata object when persistence fails", async () => {
    getPublicReportByIdMock.mockRejectedValue(new Error("connection refused: secret host"));
    const metadata = await generateMetadata({ params: Promise.resolve({ reportId: REPORT_ID }) });
    expect(JSON.stringify(metadata)).not.toContain("secret host");
    expect(metadata.title).toMatch(/temporarily unavailable/i);
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
  });
});
