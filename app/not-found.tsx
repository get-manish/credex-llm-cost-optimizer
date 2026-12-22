import Link from "next/link";
import { ArrowLeft, FileQuestion, Home } from "lucide-react";
import { SiteFooter } from "@/components/site/Footer";
import { SiteHeader } from "@/components/site/Header";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main id="main-content" className="flex flex-1 items-center justify-center px-4 py-20">
        <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
            <FileQuestion className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="mt-4 font-mono text-xs font-semibold tracking-[0.16em] text-emerald-700 uppercase">
            404
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
            We couldn&apos;t find that page or report
          </h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            The link may be incomplete, or the report may have been removed. You can always run a
            fresh deterministic analysis — no login required.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href="/analyze"
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800"
            >
              Run an analysis
              <ArrowLeft className="h-4 w-4 rotate-180" aria-hidden="true" />
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              Home
            </Link>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
