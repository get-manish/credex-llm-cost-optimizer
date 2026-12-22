# Retrospective

> **Honesty note:** The implementation was produced in an AI-assisted session on 2026-12-22 and finalized with live verification and deployment on 2026-12-22–2026-12-23. This document separates what was done with AI assistance from the candidate's own review, decisions, and reflection. Candidate-only sections are clearly marked **TODO** and must be completed by Manish; no personal experience, hours, or opinions have been invented.

## 1. What was delivered (AI-assisted, verified locally)

- Complete Next.js/React/TypeScript application in one pass: landing page, manual + plain-English workload analyzer, deterministic five-lever cost engine, results dashboard, persistence/email/public-report routes, OG/Twitter images, privacy notice, and error/loading states.
- 19-model, six-provider pricing catalogue with official URLs, checked date `2026-12-22`, and documented judgment calls for tiers.
- Hard `$5/day` LLM cap enforced with atomic Supabase reservation/settlement RPCs, per-IP rate limiting with hashed keys, strict structured output + Zod validation, timeout/abort, and fail-closed manual fallback.
- 57 Vitest tests (8 files, including the Gemini adapter) and 12 Playwright tests, all passing locally; production build passes with no service credentials; genuine local-build screenshots captured for the README.
- Live verification on 2026-12-22: Supabase migration applied with RLS and atomic RPC smoke tests (including concurrent budget reservations); live Gemini structured intake; saved public report, report API/page, OG/Twitter images and privacy checks; Resend transactional email to the Resend account owner; Vercel production deployment at `https://credex-llm-cost-optimizer-drab.vercel.app`.
- All required root deliverables plus `.env.example`, migration, and CI workflow.

## 2. What worked well (AI-assisted observations)

- **Exact money arithmetic early.** Integer micro-dollars + pico-dollar internal rates + one rounding per scenario made the no-double-counting invariant easy to test: lever savings are differences of adjacent rounded totals and telescope exactly. The telescoping test is the most valuable single test in the suite.
- **Allowlist-based public report.** Building a new public object from known fields (then re-validating on read) gave stronger privacy than stripping fields from a larger object. Injecting PII-marked fields in tests and asserting their absence in payloads, metadata, and the UI is a durable regression guard.
- **Fail-closed design was testable without credentials.** Separating pure math (`canReserveBudget`, `computeReservationMicros`, `computeLlmCostMicros`) from the Supabase RPC wrappers let the suite prove cap arithmetic, concurrent serialization at the math level, and fail-closed behavior when RPCs error or credentials are absent. API routes could be tested with no secrets.
- **Injected model caller and id factory.** `extractWorkloadFromDescription` accepts `callModel`/`idFactory`, so strict schema rejection, alias normalization, context overflow, timeout abort, and safe error mapping are unit-tested without network access.
- **Playwright against the production build.** Running E2E against `next start` with no secrets exercised the exact manual flow a reviewer sees, plus the fail-closed intake fallback, public report 404/unavailable states, and axe accessibility rules.
- **Visual QA via screenshots.** Capturing real screenshots caught a mid-animation faded capture and confirmed responsive layout quality; the mobile landing and results views rendered cleanly at 390 px.

## 3. Friction points and fixes (actual)

| Issue                                                                                                                                                                        | Resolution                                                                                                                                                                    | Lesson                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck errors after initial build: missing `pricingSources` on display `LineScenario`, an unreachable branch in `LeadCaptureForm`, and an overly narrow test helper type. | Added `LinePricingSource` to the shared type/engine/public adapter; simplified the status condition; broadened the telescoping helper to any result with the required fields. | Shared display types between app and public UI need explicit source metadata, not implicit optional fields.                     |
| Next.js 16 Turbopack rejected re-exported `runtime` from `twitter-image.tsx`.                                                                                                | Made the Twitter route export its own constants and call the OG renderer function.                                                                                            | Next 16 route segment configs must be statically declared locally; check `node_modules/next/dist/docs/` for convention changes. |
| ESLint/React 19 hook rule flagged a one-time localStorage hydration setState in `useEffect`.                                                                                 | Kept a single justified disable comment on the hydration call only; removed an unused directive elsewhere.                                                                    | Client-only storage hydration genuinely needs a post-mount effect to avoid SSR mismatch.                                        |
| First axe run found serious contrast failures (muted `slate-400/500` text on light cards and footer) and a header logo accessible-name mismatch.                             | Darkened text tokens on light backgrounds and dark footer text to `slate-400`; removed the redundant mismatched `aria-label` from the home link.                              | Automated contrast checks catch subtle design-system failures; accessible name must include visible label text.                 |
| A 4.7-minute production build occurred while a stray `next dev` process was running concurrently.                                                                            | Stopped the stray dev process; normal builds completed much faster.                                                                                                           | Build/benchmark timings are not meaningful under CPU contention.                                                                |
| The sample calculator reports very large savings (98.8% lower) from a deliberately expensive flagship baseline with aggressive quality/levers.                               | Kept it, but labelled the landing card "Illustrative sample workload — not a customer result"; results show all assumptions and let the user deselect quality constraints.    | Dramatic sample numbers need immediate context; consider a more conservative default sample in a future iteration.              |

## 4. Known limitations and risks (honest)

- **Lighthouse and arbitrary-recipient email remain unverified.** Supabase RPCs/RLS, Gemini structured output, Resend delivery to the account owner, public report/OG/Twitter routes, and Vercel production were verified live on 2026-12-22. GitHub Actions CI passed on 2026-12-23 (run `51263546028` for commit `90eccf8`); Lighthouse was not recorded, and Resend sandbox delivery works only to the account owner until a sending domain is verified via DNS.
- **Model choice was adjusted after live failures.** Gemini Helium returned HTTP 503/timeouts during direct live tests, so the default intake model was switched to `gemini-3.5-flash-lite`, which passed a live structured-extraction test. The app remains usable in manual mode if Gemini is unavailable.
- **Pricing is point-in-time.** Future model/price changes, Mistral 5 Nano preview status, Together GLM-5.3 deprecation, and Gemini's 2027-01-12 pricing changes mean the catalogue needs periodic re-checks. The checked date and warnings reduce (not eliminate) stale-price risk.
- **Tier placement is judgment.** Base tiers and the three coding/agentic promotions are analyst groupings, not benchmark results. Users may disagree; the docs and evidence links make that inspectable.
- **Sequential lever attribution is a convention.** The order favours downgrade first; committed-capacity is applied to post-routing spend and labelled as an assignment assumption. Different orderings produce different lever attributions for the same total, so per-line alternatives and explanations matter.
- **Low-savings "price-drop alerts" are not implemented.** The MVP honestly reports low savings and suggests re-checking when the catalogue date changes; automated alerts are out of scope.
- **In-memory rate limiter is not production-safe.** It is opt-in only for local/tests; production relies on Supabase and fails closed without it.
- **No analytics/observability backend.** Server logs are structured and PII-free, but there is no dashboard; `METRICS.md` describes what to instrument.
- **Accessibility testing is automated smoke coverage.** Axe WCAG 2.1 A/AA checks passed on three pages; manual screen-reader/keyboard testing and results-state checks are still advisable.
- **Screenshots are local-build captures**, not a deployed URL; the demo video is a placeholder.
- **Assignment PDF unavailable locally.** The workspace referenced it, but it was not present. Deliverable word counts or specific PDF-only nuances could not be checked; the candidate should compare against the original brief.

## 5. Candidate's own review and decisions — TODO (Manish)

> Complete this section yourself after reviewing the implementation. Be honest about what you changed, what you would do differently, and how long it took.

### 5.1 Personal contribution and review checklist

- [ ] I have read through the code and can explain the engine order and why lever savings telescope. `TODO`
- [ ] I personally verified the manual flow, validation, results, and mobile layout. Notes: `TODO`
- [ ] I reviewed the single LLM prompt and strict schema and agree with (or changed) the extraction rules and defaults. Notes: `TODO`
- [ ] I reviewed the pricing catalogue against official pages on the date I submit and corrected anything stale. Notes: `TODO`
- [ ] I reviewed the migration/RPCs (or ran them on a Supabase project) and confirmed RLS and budget/rate-limit behavior. Notes: `TODO`
- [ ] I deployed to Vercel and smoke-tested save, public report/OG, email, and intake with real services. Notes: `TODO`
- [ ] I ran Lighthouse mobile and recorded actual scores: Performance `TODO`, Accessibility `TODO`, Best Practices `TODO` (run date `TODO`).
- [ ] I made or would make these code changes after review: `TODO`

### 5.2 What I learned (candidate to write)

- `TODO` (e.g., something you learned about deterministic cost modelling, LLM structured outputs, Supabase RLS/RPCs, Next.js 16, accessibility, or customer discovery)

### 5.3 What I would do differently (candidate to write)

- `TODO` (e.g., catalogue scope, UX/sample data, test strategy, deployment timing, pricing research cadence)

### 5.4 Decisions I own (candidate to write)

- Product scope decisions I agree with or would change: `TODO`
- Tier promotions / catalogue models I would challenge: `TODO`
- GTM assumptions I would test first: `TODO`

### 5.5 Actual hours (candidate to write)

| Date      |      Hours | What I worked on |
| --------- | ---------: | ---------------- |
| `TODO`    |     `TODO` | `TODO`           |
| `TODO`    |     `TODO` | `TODO`           |
| `TODO`    |     `TODO` | `TODO`           |
| **Total** | **`TODO`** |                  |

Do not backfill invented hours; record real time only.

### 5.6 Candidate sign-off

- Name: Manish
- Date completed: `TODO`
- I confirm the statements above reflect my own work and judgement: `TODO`
