import Link from "next/link";
import { ArrowUpRight, LineChart } from "lucide-react";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/85 backdrop-blur-lg">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-2.5 rounded-lg">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm shadow-emerald-900/20">
            <LineChart className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="flex items-baseline gap-2">
            <span className="text-[17px] font-semibold tracking-tight text-slate-950">
              Meterline
            </span>
            <span className="hidden text-xs font-medium tracking-wide text-slate-600 uppercase sm:inline">
              Cost Optimizer
            </span>
          </span>
        </Link>

        <nav
          className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex"
          aria-label="Main navigation"
        >
          <Link href="/#how-it-works" className="rounded transition-colors hover:text-emerald-800">
            How it works
          </Link>
          <Link href="/#levers" className="rounded transition-colors hover:text-emerald-800">
            Optimization levers
          </Link>
          <Link
            href="/#pricing-sources"
            className="rounded transition-colors hover:text-emerald-800"
          >
            Model catalogue
          </Link>
          <Link href="/#privacy" className="rounded transition-colors hover:text-emerald-800">
            Privacy
          </Link>
        </nav>

        <Link
          href="/analyze"
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800"
        >
          Analyze workload
          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </header>
  );
}
