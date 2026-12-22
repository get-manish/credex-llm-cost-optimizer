import type { Metadata } from "next";
import { AnalyzerClient } from "@/components/analyzer/AnalyzerClient";
import { SiteFooter } from "@/components/site/Footer";
import { SiteHeader } from "@/components/site/Header";

export const metadata: Metadata = {
  title: "Analyze your LLM spend",
  description:
    "Enter AI workloads manually or draft them in plain English, review inferred fields, and get a deterministic LLM cost optimization plan with visible assumptions and official pricing sources.",
  alternates: { canonical: "/analyze" },
};

export default function AnalyzePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main id="main-content" className="flex-1">
        <AnalyzerClient />
      </main>
      <SiteFooter />
    </div>
  );
}
