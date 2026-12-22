import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Database, FileLock2, Mail, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { SiteFooter } from "@/components/site/Footer";
import { SiteHeader } from "@/components/site/Header";

export const metadata: Metadata = {
  title: "Privacy notice",
  description:
    "How the Meterline LLM Cost Optimizer handles workload drafts, public reports, lead details, optional AI intake, and transactional email.",
  alternates: { canonical: "/privacy" },
};

const SECTIONS = [
  {
    icon: FileLock2,
    title: "What stays in your browser",
    body: [
      "Workload lines you enter in the analyzer are saved to localStorage under a single draft key so you do not lose them on refresh. The draft contains only provider/model ids, request and token counts, task and quality settings, and share percentages.",
      "Your plain-English intake description is not saved to localStorage and is never stored in a report. If you clear your browser storage, the draft is deleted.",
    ],
  },
  {
    icon: Sparkles,
    title: "Optional plain-English intake",
    body: [
      "Only when you press the “Draft fields from description” button is your description sent to our server and then to the Google Gemini API using strict structured JSON output. The AI extracts workload fields only; every cost calculation is deterministic TypeScript.",
      "Intake is rate-limited per hashed client IP, bounded in input length and output tokens, and subject to a hard daily LLM budget cap. If budget accounting or rate limiting is unavailable, the endpoint fails closed and no AI request is made. Manual entry always remains available.",
      "The default model is Gemini 3.5 Flash-Lite on the free tier. Under Google's free-tier terms, content sent to the Gemini API may be used to improve Google products; do not submit confidential information if that is a concern. Paid-tier terms and data handling are governed by your Google account configuration.",
      "We do not store the raw description. Safe server logs include only status codes, timings, token counts, request ids, and counts — never description text, email addresses, or company names.",
    ],
  },
  {
    icon: Database,
    title: "Public reports",
    body: [
      "When you choose to save a report, the server re-runs the deterministic engine and stores an allowlisted public payload: workload numbers, model recommendations, costs, lever explanations, assumptions, and official pricing source links.",
      "Public report pages, API responses, Open Graph/Twitter metadata, and the generated social image are built only from this public payload. They contain no email address, company name, role, raw description, or lead identifier.",
      "Public report links are unlisted (not linked from the homepage) and marked noindex, but anyone with the link can view the cost scenario. Do not share sensitive workload numbers if that matters to you.",
    ],
  },
  {
    icon: Mail,
    title: "Lead capture and email",
    body: [
      "Emailing a report is optional. If you submit your email, we store it in a private lead record together with any optional company, role, and monthly spend band you provide, linked to the saved report id. Private lead tables are not readable with the public Supabase key.",
      "We use Resend to send one transactional email containing the public report link. The email itself is addressed to you and is not published anywhere. If email delivery fails, your lead and report are preserved and the app tells you the email status.",
      "We do not run third-party analytics or advertising scripts in this application.",
    ],
  },
  {
    icon: Trash2,
    title: "Retention and your choices",
    body: [
      "Anonymous calculations leave no server-side record. Saved reports and leads remain until the operator deletes them. To request deletion of a lead or report, reply to the report email or contact the operator of this deployment.",
      "This document describes the reference implementation. A production operator should add its legal entity, contact address, retention schedule, and jurisdiction-specific disclosures before public launch.",
    ],
  },
] as const;

export default function PrivacyPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main id="main-content" className="flex-1">
        <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg text-sm font-semibold text-slate-600 transition hover:text-emerald-800"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to home
          </Link>
          <p className="mt-8 text-xs font-semibold tracking-[0.16em] text-emerald-700 uppercase">
            Privacy notice
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-balance text-slate-950 sm:text-4xl">
            Privacy by construction, not just by policy.
          </h1>
          <p className="mt-4 text-base leading-7 text-pretty text-slate-600">
            You can calculate and inspect an LLM cost plan without an account or email. The notes
            below explain exactly what is stored, where, and why.
          </p>

          <div className="mt-8 flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 text-sm leading-6 text-emerald-900">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
            <p>
              <strong className="font-semibold">Short version:</strong> workload drafts stay in your
              browser; public reports contain costs and assumptions only; email/company details live
              in a private lead table and are never copied into public payloads, metadata, or social
              images.
            </p>
          </div>

          <div className="mt-10 space-y-5">
            {SECTIONS.map((section) => (
              <section
                key={section.title}
                className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm shadow-slate-200/50 sm:p-7"
              >
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-emerald-800">
                    <section.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="text-lg font-semibold tracking-tight text-slate-950">
                      {section.title}
                    </h2>
                    <div className="mt-2 space-y-3">
                      {section.body.map((paragraph) => (
                        <p key={paragraph} className="text-sm leading-7 text-slate-600">
                          {paragraph}
                        </p>
                      ))}
                    </div>
                  </div>
                </div>
              </section>
            ))}
          </div>

          <p className="mt-8 text-xs leading-5 text-slate-600">
            Template notice for this assignment implementation. Replace with counsel-reviewed text
            and an operator contact before launch. See the repository README and ARCHITECTURE
            documents for environment and data-flow details.
          </p>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
