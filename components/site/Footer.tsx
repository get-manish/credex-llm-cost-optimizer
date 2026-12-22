import Link from "next/link";
import { LineChart } from "lucide-react";
import { PRICING_CHECKED_DATE, PRICING_VERSION } from "@/domain/pricing/catalogue";

export function SiteFooter() {
  return (
    <footer className="border-t border-slate-800 bg-slate-950 text-slate-300">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr] lg:px-8">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-slate-950">
              <LineChart className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-base font-semibold text-white">Meterline · LLM Cost Optimizer</p>
              <p className="text-xs text-slate-400">A free, no-login cost analysis tool.</p>
            </div>
          </div>
          <p className="mt-4 max-w-md text-sm leading-6 text-slate-400">
            Deterministic calculations from officially published list prices. Every recommendation
            is an estimate to validate against your own evaluations, contracts, and traffic — never
            a guaranteed saving.
          </p>
          <p className="mt-4 font-mono text-xs text-slate-400">
            Catalogue {PRICING_VERSION} · prices checked {PRICING_CHECKED_DATE}
          </p>
        </div>

        <div>
          <h2 className="text-xs font-semibold tracking-[0.14em] text-slate-400 uppercase">
            Product
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li>
              <Link href="/analyze" className="rounded transition-colors hover:text-white">
                Workload analyzer
              </Link>
            </li>
            <li>
              <Link href="/#how-it-works" className="rounded transition-colors hover:text-white">
                How it works
              </Link>
            </li>
            <li>
              <Link href="/#levers" className="rounded transition-colors hover:text-white">
                Optimization levers
              </Link>
            </li>
            <li>
              <Link href="/#pricing-sources" className="rounded transition-colors hover:text-white">
                Model catalogue &amp; sources
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h2 className="text-xs font-semibold tracking-[0.14em] text-slate-400 uppercase">
            Trust &amp; privacy
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li>
              <Link href="/#privacy" className="rounded transition-colors hover:text-white">
                What stays private
              </Link>
            </li>
            <li>
              <Link href="/privacy" className="rounded transition-colors hover:text-white">
                Privacy notice
              </Link>
            </li>
            <li>
              <Link href="/#faq" className="rounded transition-colors hover:text-white">
                FAQ
              </Link>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-slate-800/80">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>
            © {new Date().getFullYear()} Meterline. Model names and prices belong to their
            respective providers.
          </p>
          <p>
            The 20% committed-capacity discount is an assignment assumption, not a publicly verified
            offer.
          </p>
        </div>
      </div>
    </footer>
  );
}
