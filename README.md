# Meterline — LLM Cost Optimizer

A free, no-login web application that helps engineering teams estimate their current LLM API spend and identify defensible, auditable savings opportunities. Users can enter workloads manually, or describe them in plain English for a reviewable AI draft. Every cost calculation is deterministic TypeScript; an LLM is used only for optional plain-English extraction.

Built for the Meterline Web Development Intern assignment.

> **Status — Option A local plain-English extraction verified locally and live on Vercel.** On 2026-12-23, ESLint, TypeScript, Vitest (12 files, **118 tests**), the production build, Playwright E2E (15 tests, including responsive catalogue and PWA manifest/icon checks), and axe accessibility checks passed locally. The previous Option A build remains live at `https://credex-llm-cost-optimizer-rho.vercel.app` (Vercel project `credex-llm-cost-optimizer`); the responsive catalogue and PWA assets are verified locally but not yet deployed because the saved Vercel CLI login expired. Live smoke tests on 2026-12-23 confirmed both a Gemini-assisted draft (`provider: "gemini"`, `fallbackUsed: false`) and, on a temporary degraded deployment with intentionally invalid Gemini and Supabase service-role keys, a local deterministic draft (`provider: "extractive"`, `fallbackUsed: true`) for explicit and partial descriptions, with malformed JSON rejected. Earlier Supabase/RLS/RPC, saved-report/OG, Resend account-owner email, and GitHub Actions CI checks (run `51263546028` for commit `90eccf8`) cover the earlier commit; these current changes are not committed/pushed and the Vercel project is not GitHub-connected. Lighthouse has **not** been recorded, and arbitrary-recipient email requires a verified Resend sending domain. See [Deployment](#deployment) and [Remaining user actions](#remaining-user-actions).

## Contents

- [What it does](#what-it-does)
- [Screenshots](#screenshots)
- [Demo video](#demo-video)
- [Quick start](#quick-start)
- [Environment variables](#environment-variables)
- [Deployment](#deployment)
- [How the cost engine works](#how-the-cost-engine-works)
- [Pricing provenance](#pricing-provenance)
- [Privacy and security](#privacy-and-security)
- [API routes](#api-routes)
- [Tests](#tests)
- [Project structure](#project-structure)
- [Deliverables](#deliverables)
- [Remaining user actions](#remaining-user-actions)

## What it does

- **Manual workload builder (no AI key required).** Supports up to 8 workload rows with provider/model, monthly requests, input and output tokens per request, task type, quality requirement, repeated-prefix share, and batch-eligible share. Drafts persist in `localStorage` (workload fields only). Duplicate, remove, reset, and validation are supported.
- **Optional plain-English intake with an always-available local engine.** The deterministic extractive engine (`server/ai/workload-parser.ts`) always runs locally without any external key or network dependency, parses context-aware facts (model/provider aliases, task, monthly volume, input vs output tokens, share percentages/fractions, quality phrases), and returns an editable partial draft with per-field `explicit` / `inferred` / `unknown` / `needs_review` statuses and evidence. Unknown fields stay empty (`null`); missing numeric values are never invented. Gemini remains an optional enhancement through the official `@google/genai` SDK with structured JSON schema, bounded output, minimal thinking, timeouts, retries/backoff, and budget reservations; when the key is missing/invalid, Gemini is rate-limited/times out, or budget/abuse-protection is unavailable, the request still returns the local draft. The UI shows provider metadata, badges directly stated facts as explicit rather than AI-estimated, and clears inferred badges when a field is edited. Zod validation, catalogue-only alias normalization, review/edit before calculation, and safe manual fallback remain.
- **Deterministic five-lever engine.** Baseline → eligible model downgrade → provider-specific prompt caching → batch pricing on the eligible share → explicit 20% easy-request routing split → labelled 20% committed-capacity assumption. Each saving is the difference between consecutive scenarios, so lever savings telescope exactly to total savings and never double-count.
- **Results you can audit.** Current and optimized monthly spend, monthly and annualised savings, per-line reasons, the top three eligible alternatives, an incremental savings chart and table, assumptions, warnings, and official pricing links with checked dates.
- **Honest state handling.** High savings (`> $1,000/month`) show a Meterline capacity-review CTA. Low savings (`< $50/month` or `< 5%` of spend) say so plainly. Preview models and pricing-change dates are surfaced as warnings.
- **Persistence and email.** Supabase stores allowlisted public reports and private leads; Resend sends a transactional public report link. Email failures keep the saved report and lead and report a recoverable status.
- **Privacy-safe sharing.** Public report pages, API responses, Open Graph/Twitter metadata, and the generated OG image are built from an allowlisted schema that excludes email, company name, role, raw description, and lead ids. Public pages are `noindex`.
- **Fail-closed cost controls, resilient local intake.** A hard `$5.00/day` LLM cap is enforced with atomic Supabase reservations before any paid model call; if budget accounting is unavailable or exhausted, Gemini is skipped and local deterministic extraction still returns a draft. Intake prefers the shared per-IP limiter and falls back to a bounded process-local limiter if abuse protection is unavailable/errors; lead capture still fails closed (503) when its shared limiter is unavailable. No paid AI call is made without verified budget accounting.
- **Catalogue coverage.** 19 models across OpenAI, Anthropic, Google Gemini, Mistral, DeepSeek, and hosted open-weight models on Together AI, with flagship, mid-tier, and small options where currently offered.

## Screenshots

These are genuine screenshots captured from the local production build on 2026-12-22 (no deployment or external credentials required). They are stored under `docs/screenshots/`.

### 1. Landing page (desktop)

![Landing page hero with live sample calculation and official provider strip](docs/screenshots/landing.png)

### 2. Workload analyzer before calculating

![Workload analyzer with plain-English intake and manual workload builder](docs/screenshots/analyzer-empty.png)

### 3. Deterministic results and high-savings CTA (desktop)

![Results dashboard showing today, optimized, savings totals and Meterline CTA](docs/screenshots/analyzer-results.png)

### 4. Sample workload results, full page (desktop)

![Full-page results showing lever chart, lever table, per-line breakdown, assumptions and sources](docs/screenshots/analyzer-results-full.png)

### 5. Mobile landing page

![Mobile landing page at 390px viewport](docs/screenshots/landing-mobile.png)

### 6. Mobile results

![Mobile results summary at 390px viewport](docs/screenshots/analyzer-results-mobile.png)

Additional raw captures: `docs/screenshots/landing-full.png`.

## Demo video

**Demo video placeholder — not recorded.** Supply a 2–4 minute walkthrough before submission.

Suggested recording script:

1. Open the landing page and point out the live sample calculation and "prices checked" date.
2. Open `/analyze`, use **Load sample workload**, and press **Calculate savings**.
3. Show current/optimized spend, the high-savings CTA, the lever chart, and the lever table summing to the headline saving.
4. Expand the per-line card to show why each lever did or did not save money, the top-three alternatives, official sources, and assumptions.
5. Save the report (requires Supabase) and show the public `/report/[id]` page plus OG image.
6. Submit an email (requires Supabase + Resend) and show the email status/public link.
7. Show plain-English intake with Google Gemini configured, including inferred badges and the editable review step; then show the graceful manual fallback if desired.

Place the recording at `docs/demo.mp4` and replace this paragraph with a link, or paste a hosted video URL.

## Quick start

Requirements: Node.js 22+ and npm 10+ (developed with Node `v22.23.4` and npm `10.9.9`).

```bash
npm install
cp .env.example .env.local   # optional: manual mode works with every value empty
npm run dev                  # http://localhost:3000
```

Manual analysis works immediately with no environment variables and no AI key:

1. Open `http://localhost:3000/analyze`.
2. Click **Load sample workload** or enter your own rows.
3. Click **Calculate savings**.

Other scripts:

| Command                | Purpose                                                       |
| ---------------------- | ------------------------------------------------------------- |
| `npm run dev`          | Start the Next.js dev server                                  |
| `npm run build`        | Production build                                              |
| `npm run start`        | Serve the production build                                    |
| `npm run lint`         | ESLint (Next.js core-web-vitals + TypeScript + React Hooks)   |
| `npm run typecheck`    | `tsc --noEmit`                                                |
| `npm test`             | Vitest unit and integration tests                             |
| `npm run test:e2e`     | Playwright E2E + axe accessibility tests against `next start` |
| `npm run format`       | Prettier write (with Tailwind class sorting)                  |
| `npm run format:check` | Prettier check                                                |

For E2E locally the first time: `npx playwright install chromium`.

## Environment variables

Copy `.env.example` to `.env.local` for development, or add the same keys in Vercel. Never commit real secrets. Only `NEXT_PUBLIC_APP_URL` and the optional `NEXT_PUBLIC_METERLINE_CTA_URL` are exposed to the browser; every other key is server-only.

| Variable                        | Required for                        | Notes                                                                                                                                                                                     |
| ------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_APP_URL`           | Share/email links                   | Defaults to `http://localhost:3000`. Set to the production origin.                                                                                                                        |
| `NEXT_PUBLIC_METERLINE_CTA_URL` | High-savings CTA                    | Optional. When empty, the CTA scrolls to the in-page save/email panel.                                                                                                                    |
| `GEMINI_API_KEY`                | Optional Gemini enhancement         | Optional. When empty or unavailable, deterministic local extraction returns reviewable explicit/partial drafts and manual entry always works. Create a free-tier key in Google AI Studio. |
| `GEMINI_MODEL`                  | Plain-English intake                | Default `gemini-3.5-flash-lite` (eligible free-tier model). Keep budget rates aligned with the chosen model.                                                                              |
| `AI_PRIMARY_PROVIDER`           | Provider routing                    | `existing` (alias for Gemini), `gemini`, `extractive`, or `none`. Default `existing`.                                                                                                     |
| `AI_SECONDARY_PROVIDER`         | Provider routing                    | Used when auto-fallback is enabled; default `gemini`; duplicates skipped.                                                                                                                 |
| `AI_FALLBACK_PROVIDER`          | Provider routing                    | Used when auto-fallback is enabled; default `extractive`.                                                                                                                                 |
| `AI_ENABLE_AUTO_FALLBACK`       | Provider routing                    | Default `true`. Set `false` to try only the primary provider.                                                                                                                             |
| `AI_MAX_RETRIES`                | Provider resilience                 | Retries per provider, `0`–`3`, default `1`; bounded exponential backoff.                                                                                                                  |
| `AI_RETRY_BASE_DELAY_MS`        | Provider resilience                 | Base retry delay in ms, default `250`, capped at 5 s; Retry-After is capped at 3 s.                                                                                                       |
| `AI_MAX_MESSAGE_CHARS`          | Generic AI interface limit          | Default `4000`.                                                                                                                                                                           |
| `AI_MAX_HISTORY_MESSAGES`       | Generic AI interface limit          | Default `20`; large history is truncated to the most recent messages.                                                                                                                     |
| `AI_MAX_HISTORY_CHARS`          | Generic AI interface limit          | Default `16000`.                                                                                                                                                                          |
| `LLM_DAILY_BUDGET_MICROS`       | Hard daily cap                      | Default `5000000` micro-dollars = `$5.00/day`.                                                                                                                                            |
| `LLM_INPUT_USD_PER_MILLION`     | Budget reservation/reconciliation   | Default `0.30` (matches Gemini 3.5 Flash-Lite input).                                                                                                                                     |
| `LLM_OUTPUT_USD_PER_MILLION`    | Budget reservation/reconciliation   | Default `2.50` (matches Gemini 3.5 Flash-Lite output).                                                                                                                                    |
| `LLM_MAX_INPUT_CHARS`           | Intake input cap                    | Default `1200`.                                                                                                                                                                           |
| `LLM_MAX_OUTPUT_TOKENS`         | Intake output cap                   | Default `1200`.                                                                                                                                                                           |
| `LLM_REQUEST_TIMEOUT_MS`        | Intake timeout                      | Default `20000`.                                                                                                                                                                          |
| `SUPABASE_URL`                  | Reports, leads, budget, rate limits | Project URL from Supabase.                                                                                                                                                                |
| `SUPABASE_ANON_KEY`             | Optional read checks                | Not used for writes. Never use the service-role key in a browser.                                                                                                                         |
| `SUPABASE_SERVICE_ROLE_KEY`     | Reports, leads, budget, rate limits | Server-only. Bypasses RLS; keep secret.                                                                                                                                                   |
| `RESEND_API_KEY`                | Transactional email                 | Server-only.                                                                                                                                                                              |
| `EMAIL_FROM`                    | Transactional email                 | A verified sender/domain in Resend.                                                                                                                                                       |
| `RATE_LIMIT_SALT`               | Per-IP key hashing                  | Long random string. Raw IPs are not stored.                                                                                                                                               |
| `RATE_LIMIT_MAX_REQUESTS`       | Intake + lead limiter               | Default `10` per window per IP per scope.                                                                                                                                                 |
| `RATE_LIMIT_WINDOW_SECONDS`     | Intake + lead limiter               | Default `600` (10 minutes).                                                                                                                                                               |
| `ALLOW_IN_MEMORY_RATE_LIMIT`    | Local development/tests only        | `true` opts into a single-process limiter. Leave `false` in production; intake has a bounded process-local fallback when Supabase is unavailable, while leads fail closed.                |
| `TRUST_PROXY_HEADERS`           | Self-hosted proxy                   | `true` trusts `x-forwarded-for`. Vercel deployment headers (`x-vercel-forwarded-for`, `x-real-ip`) are always considered.                                                                 |

> When `GEMINI_API_KEY` is set and the resolved chain can call Gemini, but Supabase budget accounting is missing or unavailable, `/api/intake` makes **no** paid model call and skips Gemini, returning a deterministic local partial/full draft instead. When the chain uses only the extractive provider, no paid call is made and local extraction handles explicit and missing fields without failing the request.

## Deployment

The app is built for Vercel + Supabase + Resend + optional Google Gemini. The current production deployment is live at `https://credex-llm-cost-optimizer-rho.vercel.app` (Vercel project `credex-llm-cost-optimizer`, Node 26.x; GitHub not connected). Follow these reference steps to recreate or redeploy it in another account.

### 1. GitHub

1. Create an empty repository in your GitHub account (for example `credex-llm-cost-optimizer`). Do not initialise it with a README if you plan to push this working tree.
2. Review `git status`; local agent/design files (`AGENTS.md`, `opencode.json`, `HLD.md`, `LLD.md`, `ONE_SHOT_PROMPT.md`) are ignored and must stay untracked. `.env.example` and all required deliverables are tracked.
3. Configure your Git identity and push the working tree to `main`.

```bash
git remote add origin git@github.com:<your-account>/<repo>.git
git push -u origin main
```

4. GitHub Actions runs `.github/workflows/ci.yml` on pushes to `main` and all pull requests: `npm ci`, lint, type-check, unit/integration tests, production build, then Playwright E2E against the production server with no secrets. The pushed `main` branch triggered CI run `51263546028`, which completed successfully (lint, type-check, tests, production build, and E2E). Check the latest Actions run after any later push.

### 2. Supabase

1. Create a Supabase project (choose a region near users) and record the project URL, anon key, and service-role key from **Project Settings → API**.
2. Apply the schema. Either:
   - **SQL editor:** paste the contents of `supabase/migrations/20261222000001_initial_schema.sql` and run it, or
   - **CLI:** install/link the Supabase CLI, then `supabase db push`.
3. Verify the migration creates `reports`, `leads`, `llm_budget_daily`, `llm_budget_reservations`, `rate_limit_windows`, RLS enablement, and the functions `consume_rate_limit`, `reserve_llm_budget`, `settle_llm_budget`.
4. Keep the service-role key server-side only (`SUPABASE_SERVICE_ROLE_KEY`). RLS leaves private tables inaccessible to anon/authenticated roles; anon may select only public report columns for ready reports.

### 3. Resend

1. Create a Resend account and add/verify a sending domain (DNS records).
2. Create an API key and choose a `EMAIL_FROM` address on the verified domain (for example `Meterline Reports <reports@yourdomain.com>`).
3. Set `RESEND_API_KEY` and `EMAIL_FROM` in Vercel. Without them, emailing still saves the lead and returns `emailStatus: "not_configured"` with the public link.

### 4. Google Gemini (optional, plain-English intake only)

1. Create a Google AI Studio account and generate an API key. The default model, `gemini-3.5-flash-lite`, is an eligible free-tier model; set a provider-side budget/usage guard as defense in depth.
2. Set `GEMINI_API_KEY`. Optionally override `GEMINI_MODEL`, `LLM_INPUT_USD_PER_MILLION`, and `LLM_OUTPUT_USD_PER_MILLION` to match another eligible free-tier model and its official paid rates (defaults match `gemini-3.5-flash-lite` at `$0.30/$2.50` per million tokens).
3. Leave the key unset to run manual-only; the rest of the product works unchanged. The adapter uses `@google/genai` with `responseMimeType: "application/json"`, `responseJsonSchema`, `maxOutputTokens`, minimal thinking, a request timeout, and no retries; thinking tokens are counted against the output budget.

### 5. Vercel

1. Create a Vercel account and **Add New → Project**, importing the GitHub repository. The default Next.js build settings work (`npm run build`).
2. Add the environment variables from [Environment variables](#environment-variables) to Production (and Preview as needed). At minimum for full functionality: `NEXT_PUBLIC_APP_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `RATE_LIMIT_SALT`, and (optionally) Gemini/Resend keys.
3. Deploy. After deployment, update `NEXT_PUBLIC_APP_URL` to the final `https://...` origin and redeploy so email/report links are canonical.
4. Smoke-test on the deployment: manual sample calculation, save report, public report page + OG image, email submission, plain-English intake, and rate limit/budget fail-closed behaviour.
5. Run Lighthouse mobile (Performance ≥ 85, Accessibility ≥ 90, Best Practices ≥ 90) and record **actual** measurements in `METRICS.md` / `BUILD_LOG.md`. They have not been run here.

## How the cost engine works

Pure TypeScript in `domain/engine/calculate.ts` using exact integer arithmetic:

- Canonical money is integer **micro-dollars** (`1 USD = 1,000,000` micros, `bigint`).
- Per-token rates are held in **pico-dollars** internally so sub-micro prices (for example `$0.0375/M`) stay exact. Each scenario rounds once to micros; each lever saving is the rounded difference between adjacent scenarios so the levers telescope exactly.
- Order: (1) baseline at current list prices; (2) cheapest eligible model for the task-specific tier allowed by the quality requirement and context limit; (3) caching on that selected model only, using published read/write prices and repeated-prefix share; (4) batch prices on the batch-eligible share only; (5) routing a declared 20% easy share to the cheapest eligible small model (disabled for `must_stay_frontier` and when no cheaper eligible small model exists); (6) 20% committed-capacity discount on remaining spend, labelled everywhere as an assignment assumption for Meterline.
- Missing cache or batch prices are treated as unavailable, never guessed. Caching is only claimed when cache economics are positive. Routing is claimed only when it lowers cost after prior levers. If no cheaper eligible model exists, the current model is retained.
- Savings state: `high` when monthly savings > `$1,000`; `low` when `< $50/month` or `< 5%` of baseline; otherwise `medium`.
- `domain/engine/policy.ts` holds the visible defaults (cache write share 10% of repeated prefix, 20% routing share, 20% committed-capacity discount, thresholds).

Full formulas and failure handling are in [`ARCHITECTURE.md`](ARCHITECTURE.md).

## Pricing provenance

- Catalogue version `2026-12-22.1`; prices checked **2026-12-22** against official provider pricing/model pages (see [`PRICING_SOURCES.md`](PRICING_SOURCES.md)).
- Every catalogue entry carries its official pricing URL, model/documentation URL, checked date, pricing notes, and tier evidence. Results show these links and dates per line and in the sources section.
- Key conservative choices: OpenAI short-context rates; Anthropic standard 5-minute cache write/read and no assumed batch-cached rate; Gemini implicit caching for Gemini 4 where no write price exists, and Gemini 3.5 Flash-Lite caching treated as unavailable due to an hourly storage fee; Mistral missing cached price treated as unavailable; DeepSeek peak rates (off-peak 50% lower not assumed) and no batch discount; Together standard (non-US-geo) serverless rates and no unverified batch discount.
- Pricing changes: Google's announced January 12, 2027 caching/pricing changes are noted in the UI and must be re-checked before that date. Mistral 5 Nano is a Public Preview and flagged as such. Together GLM-5.3 has a public deprecation note in favour of GLM-5.4; confirm availability before relying on it.

**Never treat estimates as quotes.** The app says this on every result. Re-check official pages before switching providers.

## Privacy and security

- **Manual calculations happen in the browser** and create no server record until you choose to save a report.
- **Public reports are allowlisted.** `buildPublicReport` constructs a new object from known fields; `sanitizePublicReport` re-validates stored payloads with Zod. Email, company, role, description, and lead ids are not part of the schema. Unit and E2E tests explicitly inject PII-marked fields and assert they never appear in report payloads, metadata, or OG images.
- **Public pages** (`/report/[reportId]`, `opengraph-image`, `twitter-image`) use only allowlisted totals. Metadata sets `robots: noindex, follow`; invalid/missing/persistence-failure states return safe noindex metadata and user-friendly pages.
- **Private leads** live in `transactions`-style private rows in `leads`, accessible only with the server-side service-role key; RLS is enabled with no anon/authenticated policies on private tables.
- **LLM intake** sends the description to the Google Gemini API only when the user presses the button. Raw descriptions are never persisted or logged. Server logs contain request ids, statuses, timings, token counts, and counts only. The privacy notice notes that Google free-tier content may be used to improve Google products.
- **Rate limits:** `consume_rate_limit` atomically fixed-windows per scope + hashed IP in Supabase. Hashed IP keys use `RATE_LIMIT_SALT`; raw IPs are never stored. `/api/intake` prefers the shared limiter and falls back to a bounded process-local fixed-window limiter when Supabase is unavailable/errors so local extraction still works (best-effort per instance); `/api/leads` fails closed (503) if its shared limiter is unavailable or errors.
- **Daily LLM cap:** `reserve_llm_budget` locks the UTC day row, refuses reservations that would make `spent + reserved + estimate > cap`, and records a reservation row before the paid model call. `settle_llm_budget` releases the reservation and books actual cost, capped at the reserved worst case. If reservations are unavailable or exhausted, Gemini is skipped and local extraction serves the draft; no paid LLM call can overspend.
- **Bounds:** JSON body limits (intake/leads 8 KB, reports 128 KB), content-type checks, Zod request/response schemas, 1,200-character description, 1,200 output tokens, 20-second timeout with abort, `temperature: 0`, structured JSON schema, single-attempt request, minimal thinking.
- **Headers:** `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy`; `poweredByHeader: false`.
- **Secrets:** server-only environment variables. `.env.example` contains placeholders only.

## API routes

| Route                     | Method | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/intake`             | `POST` | Rate-limited plain-English extraction: deterministic local engine always available with nullable partial drafts and per-field `fieldStatuses`/`fieldMeta` (`explicit`/`inferred`/`unknown`/`needs_review`), optionally enhanced by budget-capped Gemini. Returns Zod-validated workload lines with `inferredFields`, notes, warnings, and `provider` metadata (`provider`, `providerLabel`, `fallbackUsed`, `model`), or a safe error with `fallback: "manual"`. |
| `/api/reports`            | `POST` | Validates workload lines against catalogue, re-runs the engine server-side, stores an allowlisted public report, returns `reportId` and `publicPath`.                                                                                                                                                                                                                                                                                                            |
| `/api/reports/[reportId]` | `GET`  | Returns only the sanitized public report; 404 for invalid/missing ids; 503 if persistence is unavailable.                                                                                                                                                                                                                                                                                                                                                        |
| `/api/leads`              | `POST` | Validates email/optional fields, rate-limits per IP, checks report, stores private lead, attempts Resend email, updates status, returns public path and email status.                                                                                                                                                                                                                                                                                            |

## Tests

See [`TESTS.md`](TESTS.md) for the complete inventory and LLD mapping.

```bash
npm test          # 12 files, 118 tests (engine, providers/routing, workload parser, intake validation, privacy, security, API)
npm run test:e2e  # 3 files, 15 tests (manual flow, local drafts, catalogue responsiveness, PWA manifest/icons, landing, privacy, 404, accessibility)
```

The E2E suite runs against the production build (`next start`) with `NODE_ENV=test`, `ALLOW_IN_MEMORY_RATE_LIMIT=false`, and no secrets. The cost-engine suite has 12 tests including a no-double-counting telescoping proof. Provider tests cover primary success, unavailable primary, Gemini fallback, Gemini unavailable, both unavailable, extractive success, insufficient context, empty message, large-history truncation, rate limits, timeouts, streaming interruption, retries/backoff, and safe error redaction with mocked SDK failures. The workload-parser and intake tests cover number formats (`300k`, `2.5 million`, `10M`), prompt/completion vs input/output tokens, percentages and fractions, share context/ambiguity, task and quality phrases, aliases, nullable partial drafts, field statuses, malformed/empty/oversized input, missing/invalid keys, rate limits, timeouts, unavailable budget/abuse protection, and fallback routing. Security tests cover the hard cap, concurrent reservation arithmetic, fail-closed RPCs, per-IP limiting, and hashed IP keys.

## Project structure

```text
app/                     Next.js App Router pages and API routes
  page.tsx               Landing page (live sample calculation, levers, responsive catalogue, privacy, FAQ)
  analyze/               Workload analyzer (+ loading state)
  report/[reportId]/     Privacy-safe public report + dynamic OG/Twitter images
  privacy/               Privacy notice
  api/                   intake, reports, reports/[reportId], leads
components/              Analyzer, workload builder, results, charts, site chrome, dialog
domain/                  Pure domain layer (money, workload, pricing, tiers, engine, reports, schemas)
server/                  Server-only config, Supabase clients, AI adapter/prompts, repos, email, security
supabase/migrations/     Initial schema, RLS, atomic rate-limit and budget RPCs
tests/                   Unit, integration, and Playwright E2E tests
public/                  PWA manifest, favicons, and install/Apple touch icons
docs/screenshots/        Genuine local-build screenshots
.github/workflows/ci.yml GitHub Actions CI
```

## Deliverables

| File                                                     | Contents                                                                            |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [`ARCHITECTURE.md`](ARCHITECTURE.md)                     | System design, data flow, engine formulas, schema, security, failure modes, scaling |
| [`BUILD_LOG.md`](BUILD_LOG.md)                           | Actual dated implementation log (no fabricated hours)                               |
| [`RETRO.md`](RETRO.md)                                   | AI-assisted work vs candidate review/reflection placeholders                        |
| [`TESTS.md`](TESTS.md)                                   | Test inventory, commands, actual local results, coverage mapping                    |
| [`PRICING_SOURCES.md`](PRICING_SOURCES.md)               | All models, prices, official URLs, checked dates, caveats                           |
| [`MODEL_TIERS.md`](MODEL_TIERS.md)                       | Base/task tiers with public evidence and judgment labels                            |
| [`PROMPTS.md`](PROMPTS.md)                               | Intake prompt, JSON schema summary, guardrails, validation                          |
| [`GTM.md`](GTM.md)                                       | ICP, positioning, channels, launch plan (assumptions labelled)                      |
| [`UNIT_ECONOMICS.md`](UNIT_ECONOMICS.md)                 | LLM cap math, cost per analysis, funnel and margin scenarios                        |
| [`CUSTOMER_CONVERSATIONS.md`](CUSTOMER_CONVERSATIONS.md) | Fill-in template for three real customer conversations — none invented              |
| [`LANDING_COPY.md`](LANDING_COPY.md)                     | Landing page copy and messaging variants                                            |
| [`METRICS.md`](METRICS.md)                               | Metric definitions, funnel, guardrails, instrumentation plan                        |

## Remaining user actions

These items require accounts, credentials, or the candidate's own input and were intentionally **not** fabricated:

1. **Re-authenticate Vercel and deploy the latest working tree:** the saved Vercel CLI login expired (`login_required`), so the responsive catalogue/PWA changes are not committed/pushed or yet deployed. Run `npx vercel login` (or set `VERCEL_TOKEN`), then deploy from a no-Git copy; the previous Option A build remains live. Earlier CI run `51263546028` and earlier Supabase/Gemini/Resend/deployment smoke tests cover earlier commits.
2. **Verify email domain setup:** verify a custom Resend sending domain if email must reach arbitrary recipients (the sandbox sender delivered only to the account owner).
3. **Run and record Lighthouse** mobile metrics on the deployed URL (targets: Performance ≥ 85, Accessibility ≥ 90, Best Practices ≥ 90).
4. **Record a demo video** (or provide a link) and replace the placeholder in [Demo video](#demo-video).
5. **Conduct three real 10–15 minute customer conversations** and complete [`CUSTOMER_CONVERSATIONS.md`](CUSTOMER_CONVERSATIONS.md) with real notes/quotes/permissions.
6. **Complete candidate-owned reflection** in [`RETRO.md`](RETRO.md) (actual hours, decisions, what you would change) and the personal review section of [`BUILD_LOG.md`](BUILD_LOG.md).
7. **Confirm assignment commit-day requirements:** actual commits were created on 2026-12-23 from the real implementation timeline; if the assignment requires five distinct working days of commits, satisfy that honestly without rewriting or backdating history.
8. **Replace the template privacy notice** with counsel-reviewed text and operator contact details before public launch.
