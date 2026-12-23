# Architecture — Meterline LLM Cost Optimizer

## 1. Goals and constraints

- Manual workload analysis must work with no LLM key, no login, and no email.
- The only LLM feature is optional plain-English workload extraction. Cost calculations and recommendations are pure deterministic TypeScript.
- Every price is traceable to an official provider page and checked date. Missing prices are unavailable, never invented.
- Lever savings are incremental and cannot double-count. Assumptions (especially the 20% committed-capacity discount) are visible everywhere.
- Public reports, metadata, and OG images never contain email, company name, role, raw description, or lead ids.
- The LLM path is bounded (input, output, timeout), rate-limited per IP, and hard-capped at `$5.00/day` with atomic reservations. It fails closed whenever abuse protection or budget accounting cannot be verified.
- Secrets remain server-side.

## 2. System context

```mermaid
flowchart LR
  U[Visitor] --> L[Landing page /]
  U --> A[Analyzer /analyze]
  A -->|manual lines| CE[Deterministic cost engine - browser]
  A -->|description| API1[POST /api/intake]
  API1 --> RL[Supabase consume_rate_limit]
  API1 --> BUD[Supabase reserve_llm_budget - only if Gemini is in the chain]
  API1 --> PM[Central provider manager - ordered chain, retries, timeouts]
  PM --> GEM[Google Gemini API via @google/genai - structured JSON]
  PM --> EXT[Deterministic extractive fallback - explicit facts only]
  GEM --> Z[Zod validation + catalogue alias normalization]
  EXT --> Z
  Z --> A
  A -->|save| API2[POST /api/reports]
  API2 --> CE2[Deterministic cost engine - server]
  CE2 --> DB[(Supabase reports.public_payload)]
  API2 -->|reportId| R[/report/:id + OG/Twitter image/]
  A -->|email| API3[POST /api/leads]
  API3 --> DB
  API3 --> RS[Resend transactional email]
  API3 --> RL
  R --> DB
```

Runtime: Next.js 16.5.3 App Router, React 19.3.1, TypeScript 6.0.3, Tailwind CSS 4.3.5, Zod 4.6.7, Supabase JS 2.121.0, Resend 6.50.1, @google/genai 3.12.0, Recharts 3.11.3. Tests: Vitest 5.1.2 and Playwright 1.66.1. Exact versions are pinned in `package.json` / `package-lock.json`.

## 3. Module map

| Path                                                    | Responsibility                                                                                                                                                                                                               |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `domain/money.ts`                                       | Exact `bigint` money helpers: parse USD strings to micros, convert USD/M to pico-per-token, apply basis points, round once, format USD.                                                                                      |
| `domain/workload/schema.ts`                             | Workload line/collection Zod schemas, limits (1–8 lines), defaults, sample lines, draft parse/serialize.                                                                                                                     |
| `domain/pricing/types.ts`                               | Catalogue, model, pricing, cache, batch, tier, line scenario, and result types.                                                                                                                                              |
| `domain/tiers/model-tiers.ts`                           | Base tier labels, allowed tiers by quality requirement, task-specific tier builder (coding/agentic promotion for selected mid models).                                                                                       |
| `domain/pricing/catalogue.ts`                           | Versioned 19-model catalogue (6 providers) with official pricing URLs, model/docs URLs, checked date `2026-12-22`, pricing notes, tier evidence.                                                                             |
| `domain/engine/policy.ts`                               | Visible defaults: cache write share, routing easy share, committed-capacity discount, thresholds, lever keys.                                                                                                                |
| `domain/engine/calculate.ts`                            | Pure engine: `calculateLineScenario`, `calculateOptimization`, `validateLinesAgainstCatalogue`. No I/O, LLM, DB, or env access.                                                                                              |
| `domain/intake/schema.ts`                               | Strict LLM output schema, inferred-field enum, request/result/error schemas.                                                                                                                                                 |
| `domain/leads/schema.ts`                                | Lead request schema, spend bands, success/error shapes.                                                                                                                                                                      |
| `domain/reports/public-report.ts`                       | Allowlisted public report schema (Zod) + `buildPublicReport` + `sanitizePublicReport`.                                                                                                                                       |
| `domain/reports/from-public.ts`                         | Converts a sanitized public report back into the display result shape used by `ResultsDashboard`.                                                                                                                            |
| `server/config.ts`                                      | Server-only environment schema, cached config, app URL helper.                                                                                                                                                               |
| `server/db/supabase.ts`                                 | Server-only service-role Supabase client factory and public anon client.                                                                                                                                                     |
| `server/ai/prompts.ts`                                  | System prompt, user prompt builder, strict JSON schema derived from catalogue and inferred-field enum.                                                                                                                       |
| `server/ai/types.ts`                                    | Unified provider/request/response/error contracts (`generateResponse`, `streamResponse`, `isAvailable`), attempt metadata, and allowlisted client-safe error messages.                                                       |
| `server/ai/model-aliases.ts`                            | Catalogue-only model alias normalization and model mention extraction shared by Gemini and extractive paths.                                                                                                                 |
| `server/ai/gemini-provider.ts`                          | Server-only Gemini provider via official `@google/genai`: structured extraction, generation, streaming, system instructions, conversation history, configurable model/timeouts, safe error classification, usage accounting. |
| `server/ai/extractive-provider.ts`                      | Deterministic fallback: BM25-style passage ranking, entity/sentence extraction, grounded quotes with source references, explicit insufficient-context response, and explicit-fact intake parser with inferred-field flags.   |
| `server/ai/provider-manager.ts`                         | Central provider manager: env-configured ordered chain, deduplication, availability checks, bounded retries/backoff, per-call timeouts/abort, safe streaming errors, consistent response/attempt metadata.                   |
| `server/ai/intake.ts`                                   | Structured intake orchestration via provider routing, Zod normalization, model alias resolution, extractive parsing, and safe error mapping.                                                                                 |
| `server/security/client-ip.ts`                          | Trusted client IP resolution and salted hash rate-limit key generation.                                                                                                                                                      |
| `server/security/rate-limit.ts`                         | Shared Supabase rate limiter (`consume_rate_limit` RPC) + opt-in in-memory limiter for tests/local dev; fails closed.                                                                                                        |
| `server/security/daily-budget.ts`                       | Worst-case reservation math, actual cost reconciliation, atomic Supabase budget RPC wrapper; fails closed.                                                                                                                   |
| `server/reports/repository.ts`                          | `createReport`, `getPublicReportById`; validates stored payloads through the public schema.                                                                                                                                  |
| `server/leads/repository.ts`                            | `createLead`, `updateLeadEmailStatus`.                                                                                                                                                                                       |
| `server/email/resend.ts`                                | HTML/text transactional report email via Resend; never throws; returns `sent` / `failed` / `not_configured`.                                                                                                                 |
| `server/http.ts`                                        | Request ids, bounded JSON body parsing, safe structured logs, consistent JSON envelopes.                                                                                                                                     |
| `components/analyzer/*`                                 | `AnalyzerClient` (state, draft persistence, validation, results gating), `PlainEnglishIntake`, `WorkloadLineCard`, `ReportActions`, `LeadCaptureForm`.                                                                       |
| `components/results/*`                                  | Shared `ResultsDashboard` (app + public mode), Recharts `SavingsLeverChart`.                                                                                                                                                 |
| `app/page.tsx`, `app/privacy/page.tsx`                  | Landing and privacy notice.                                                                                                                                                                                                  |
| `app/analyze/page.tsx`                                  | Analyzer shell.                                                                                                                                                                                                              |
| `app/report/[reportId]/page.tsx`                        | Server-fetched public report page with dynamic metadata and safe not-found/unavailable states.                                                                                                                               |
| `app/report/[reportId]/opengraph-image.tsx`             | `next/og` `ImageResponse` using allowlisted public totals only.                                                                                                                                                              |
| `app/report/[reportId]/twitter-image.tsx`               | Twitter card image wrapper around the same renderer.                                                                                                                                                                         |
| `app/api/*`                                             | Intake, reports, report-by-id, and leads route handlers (`runtime = "nodejs"`, dynamic).                                                                                                                                     |
| `supabase/migrations/20261222000001_initial_schema.sql` | Tables, constraints, indexes, RLS, grants, and three PL/pgSQL functions.                                                                                                                                                     |

## 4. Cost engine design

### 4.1 Exact arithmetic

Canonical money is integer micro-dollars (`1 USD = 1,000,000 micros`). Token prices in USD per million tokens are converted to pico-dollars per token (`USD/M × 1,000,000`), so a rate like `$0.0375/M` is `37,500,000` pico-dollars per token exactly. Token counts are `bigint`. Each scenario cost is computed in pico-dollars, rounded once to micro-dollars with half-up rounding, and each lever's saving is `previousRounded - nextRounded`.

This guarantees:

```text
baseline - afterDowngrade = downgrade saving
afterDowngrade - afterCaching = caching saving
afterCaching - afterBatch = batch saving
afterBatch - afterRouting = routing saving
afterRouting - afterCommitted = committedCapacity saving
sum(leverSavings) = baseline - optimized = total monthly savings
```

Per-line lever savings are the differences of per-line rounded scenario totals, and the global result aggregates rounded line totals. Both levels telescope exactly; tests assert this for single lines and aggregates.

### 4.2 Inputs and validation

- `WorkloadLine`: `id`, `providerId`, `modelId`, `requestsPerMonth` (1..100,000,000), `inputTokensPerRequest` (1..2,000,000), `outputTokensPerRequest` (1..2,000,000), `taskType`, `qualityRequirement`, `repeatedPrefixShare` (0..1), `batchEligibleShare` (0..1).
- Max 8 lines. Client and server validate with the same Zod schema (`workloadSchema`). The server additionally validates model/provider/context against the catalogue (`validateLinesAgainstCatalogue`).
- The engine also accepts an injected catalogue and policy for deterministic tests (`tests/unit/fixtures.ts`).

### 4.3 Sequential algorithm

Let `R` = monthly requests, `I` = input tokens/request, `O` = output tokens/request, `in = R × I`, `out = R × O`, `p = repeatedPrefixShare`, `b = batchEligibleShare`, `r = routingEasyShare` (default 0.20), `w = cacheWriteShare` (default 0.10 of prefix), `c = committedCapacityDiscount` (default 0.20).

1. **Baseline** — current model at standard list prices:
   `baseline = in × inputPrice + out × outputPrice`.
2. **Eligible downgrade** — candidates are models whose task-specific tier for the line's `taskType` is allowed by the quality requirement (`must_stay_frontier`: flagship only; `good_enough`: flagship/mid; `cheapest_that_works`: all tiers) and whose effective context limit covers `I + O`. Pick the cheapest standard cost (ties broken deterministically by catalogue order). If none is cheaper than current, retain current and saving is zero. The chosen model is the **selected** model for all later levers.
3. **Provider-specific caching** — on the selected model only, when a published cache read price exists and the prefix share is positive:
   - Prefix tokens = `in × p`.
   - Where a published write price exists: write share pays write price, remaining prefix pays read price.
   - Where no write surcharge is documented: all prefix tokens pay read price.
   - Non-prefix input pays standard input price.
   - Cache saving is claimed only if the cached cost is strictly lower; otherwise the scenario is unchanged and the explanation says cache economics do not lower cost.
   - Gemini 3.5 Flash-Lite has no modelled cache rate because its explicit cache includes an hourly storage fee with unknown duration. Mistral Small 4 has no published cached rate.
4. **Batch** — applies only to the batch-eligible request share `b`, and only when the selected model has published batch prices:
   - Eligible share input = `in × b`, output = `out × b`.
   - Cost of eligible share uses batch input/output rates and, if published, batch cached-input rate for the cached prefix within the batch share. If batch cached read is not published (Anthropic, Mistral), eligible batch share pays batch standard input for its prefix rather than assuming a cached batch rate.
   - Non-batch share keeps its post-caching cost (with cache read/write treatment).
   - Batch saving = post-caching cost − resulting cost.
   - Models without verified batch prices (DeepSeek, Together) skip the lever.
5. **Explicit routing split** — only when the quality requirement is not `must_stay_frontier` and a cheaper eligible small-tier model exists for the task/context:
   - Easy share = `r` of requests is evaluated on the cheapest eligible small model using that model's own cache and batch eligibility and the same line shares; the remaining `1 − r` stays on the post-batch primary scenario.
   - Routing cost = `r × easyScenario + (1 − r) × primaryScenario`.
   - Saving is claimed only if routing cost is lower. The easy segment is not downgraded twice: the primary scenario already reflects the primary downgrade and prior levers, and the routing delta is computed exactly once on the easy share.
   - For `cheapest_that_works`, the selected model is already the cheapest small model, so routing is not claimed twice.
6. **Committed capacity (assignment assumption)** — flat 20% off the post-routing remaining spend, labelled everywhere as an assignment assumption for Meterline rather than a verified public offer.

All percentages are converted to integer basis points (`share × 10,000`) to avoid float drift. `globals` flatten per-line assumptions and warnings and deduplicate them.

### 4.4 Result shape and states

- Global: baseline, optimized, monthly/annual saving, savings percent, `savingsState` (`high` when savings > `$1,000/mo`; `low` when savings < `$50/mo` or savings < 5% of baseline; otherwise `medium`), five lever stages with incremental saving and spend after, per-line scenarios, assumptions, warnings, sources, pricing version/date.
- Per line: current/recommended model metadata, task/quality labels, lever explanations, routine assumptions/warnings, up to three cheapest eligible alternatives (excluding the selected model) each with tier, prices, estimated monthly cost, trade-off text, pricing URL/checked date, pricing sources used.
- `savingsState` is computed in `calculateOptimization` and drives the UI's honest low/medium/high callouts.

## 5. Request flows

### 5.1 Manual analysis

1. `/analyze` hydrates a versioned `localStorage` draft (`credex.workload-draft.v1`) through Zod; workload fields only, no email/company.
2. User edits rows or loads the sample. Edits after a calculation invalidate stale results and show a recalculate prompt.
3. `Calculate savings` validates the collection; on error an accessible validation summary appears and no result is rendered.
4. On success the client calls the pure `calculateOptimization` in-browser and renders `ResultsDashboard`. No network is required.

### 5.2 Plain-English intake

1. Client posts `{ description }` to `/api/intake`.
2. Route enforces content type/8 KB body limit, Zod request schema, and `LLM_MAX_INPUT_CHARS`.
3. Resolves client IP (Vercel headers or trusted `x-forwarded-for` when enabled), hashes it with `RATE_LIMIT_SALT` per scope, and consumes the shared limiter. Missing/failed limiter → `503` manual fallback.
4. Resolves the provider chain from `AI_PRIMARY_PROVIDER`, `AI_SECONDARY_PROVIDER`, `AI_FALLBACK_PROVIDER`, and `AI_ENABLE_AUTO_FALLBACK` (deduplicated; `existing` aliases Gemini; `none` is ignored). If the chain has no usable provider, returns `503 ai_not_configured` with manual fallback.
5. If Gemini is in the chain and `GEMINI_API_KEY` is set, requires the Supabase-backed budget service (else `budget_unavailable`, **no model call**). Computes worst-case reservation from token bounds and configured rates; calls `reserve_llm_budget` atomically. Refusal → `429` `budget_exhausted` manual fallback. Extractive-only requests make no paid call and need no reservation.
6. Tries providers in configured order. Gemini calls use `@google/genai` with structured JSON schema, bounded `maxOutputTokens`, `temperature: 0`, minimal thinking without thoughts, SDK timeout, and own `AbortController` race; retries use bounded exponential backoff and safe error classification (rate limits, timeouts, unavailable, invalid output). Thinking tokens are counted as output tokens for budget reconciliation. Truncated/blocked/error/empty/non-JSON outputs map to safe error codes.
7. If Gemini is unavailable or fails, the deterministic extractive provider parses only explicitly stated facts from the same description, flags every inferred field, and returns a normal schema-shaped draft. If essential facts are missing, it fails with `ai_insufficient_context` instead of guessing.
8. Parses and validates JSON with strict Zod schema (no extra keys), normalizes model alias only against the catalogue, flags remapped `modelId`/`providerId` and all model-reported inferred fields, validates ranges/context, regenerates duplicate ids.
9. Re-validates result schema; settles the Gemini budget reservation with actual token cost (capped at the reservation in SQL) and returns the draft plus `provider` metadata (`provider`, `providerLabel`, `fallbackUsed`, `model`).
10. Any failure releases the reservation (actual 0) and returns a safe error with `fallback: "manual"`. Client preserves the description, shows the provider used, and keeps the manual builder usable.

### 5.3 Save report

1. Client posts `{ lines }` to `/api/reports`.
2. Server validates Zod workload schema and catalogue consistency, re-runs `calculateOptimization` server-side (never trusts client totals), and builds a brand-new allowlisted public report with `buildPublicReport`.
3. Stores `public_payload` with pricing version and schema version in `reports`; returns `reportId`, `publicPath`, and report JSON.
4. Without Supabase, returns `503 persistence_unavailable`; the client keeps the on-screen calculation and explains that persistence is unavailable.

### 5.4 Public report, metadata, OG image

- `/report/[reportId]` validates UUID, reads through `getPublicReportById`, which re-validates the stored JSON with `publicReportSchema` and returns a sanitized object. Missing → `404` page; invalid id → `404`; unavailable → friendly unavailable page; both noindex.
- Metadata and Twitter card derive from allowlisted totals only (`safeReportTitle`), with `robots: { index: false, follow: true }` for found reports and `index: false, follow: false` for missing/unavailable.
- OG/Twitter image is generated with `next/og` from allowlisted totals (savings/month, percent lower, pricing version) and falls back to a generic card on failure.
- `publicReportToOptimizationResult` reconstructs the display shape from the sanitized payload only; the public UI shows a "Privacy-safe public report" badge and a "Run your own analysis" CTA.

### 5.5 Lead capture and email

1. Client posts `{ reportId, email, companyName?, role?, monthlySpendBand? }` to `/api/leads`.
2. Route validates body/Zod, applies the shared per-IP limiter (fails closed).
3. Confirms the report exists and is sanitized; returns 404 if not.
4. Stores a private lead row (`pending`) linked to the report.
5. Builds the public URL and sends the transactional email via Resend (escaped HTML/text).
6. Updates `email_status` to `sent` / `failed` / `not_configured`; email failures never roll back the lead/report. Returns lead id, report id, public path, status, and message. No PII in logs.

## 6. Persistence schema and RLS

Migration: `supabase/migrations/20261222000001_initial_schema.sql`.

| Table                     | Key columns                                                                                                                                                                          | Access                                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reports`                 | `id uuid pk`, `created_at`, `public_payload jsonb` (must be object), `pricing_version`, `schema_version`, `status` (`ready`/`archived`)                                              | RLS enabled. `anon` may `select` only `(id, public_payload, created_at, pricing_version, schema_version, status)` for `status = 'ready'`. `service_role` has all. |
| `leads`                   | `id uuid pk`, `report_id fk → reports on delete cascade`, `email` (3..254 with `@`), `company_name`, `role`, `monthly_spend_band`, `created_at`, `email_status`, `email_provider_id` | RLS enabled, no anon/authenticated grants/policies; service role only. Indexes on `report_id`, `created_at`.                                                      |
| `llm_budget_daily`        | `day_utc date pk`, `reserved_micros >= 0`, `spent_micros >= 0`, `updated_at`                                                                                                         | Service role only.                                                                                                                                                |
| `llm_budget_reservations` | `id uuid pk`, `day_utc fk`, `reserved_micros`, `actual_micros`, `status` (`reserved`/`settled`), timestamps                                                                          | Service role only. Indexes on `(day_utc, status)` and `created_at`.                                                                                               |
| `rate_limit_windows`      | `rate_key text pk`, `window_start`, `count >= 0`, `expires_at`                                                                                                                       | Service role only. Index on `expires_at`.                                                                                                                         |

### 6.1 Atomic RPCs

- `consume_rate_limit(p_key, p_limit, p_window_seconds)`: validates key/limit/window, upserts a row, locks it `for update`, resets expired windows, increments or denies with retry-after seconds. Only `service_role` may execute.
- `reserve_llm_budget(p_estimate_micros, p_cap_micros)`: creates the UTC day row if absent, locks it `for update`, denies if `spent + reserved + estimate > cap`, otherwise inserts a reservation and increments `reserved_micros`. Concurrent callers serialize on the day row, so the cap cannot be overspent by racing requests.
- `settle_llm_budget(p_reservation_id, p_actual_micros)`: locks a still-reserved reservation, releases its reserved amount, and books actual spend **capped at the reservation** (so a provider usage surprise cannot push booked spend past the worst-case amount that was already admitted under the cap), then marks it settled. Re-settling is a no-op.

## 7. Security model

- **Secrets:** `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, and `RATE_LIMIT_SALT` are read only in server modules (`server/*`, route handlers). They are never imported into client components or prefixed with `NEXT_PUBLIC_`.
- **Fail closed:** missing shared limiter, limiter RPC error, missing budget backend, budget RPC error, or malformed RPC response all block the action. Tests cover each case.
- **Input bounds:** body size limits, content type enforcement, Zod schemas, description/input char cap, output token cap, timeout + abort, max 8 workload lines, token/request limits.
- **Abuse resistance:** per-IP × scope fixed-window rate limits on intake and leads; hashed IP keys with server salt; prompt-injection framing tells the model to treat the description as data and ignore embedded instructions; strict JSON schema + Zod reject extra keys/enums and hallucinated models.
- **PII minimization:** logs contain request id, timings, counts, codes, token counts, and entity ids only. Raw descriptions are not persisted. Public payload builder is allowlist-based and strips unexpected keys by construction; stored payloads are re-validated on read.
- **Headers:** nosniff, strict-origin-when-cross-origin referrer, frame deny, restrictive permissions policy. No analytics/ad scripts.
- **Database:** RLS on all tables; private tables have no anon/authenticated privileges; RPCs are `security definer` with fixed `search_path` and execute granted only to `service_role`.

## 8. Failure behaviour

| Failure                                                          | Behaviour                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gemini key missing / provider chain disabled                     | With auto fallback enabled, `/api/intake` uses the deterministic extractive fallback and returns `200` for explicit facts or `422 ai_insufficient_context` when facts are missing; with fallback disabled it returns `503 ai_not_configured`. |
| Gemini unavailable / rate limited / failing                      | Provider manager skips or retries within bounds, then falls back to extractive; provider metadata shows `fallbackUsed: true`.                                                                                                                 |
| AI timeout                                                       | Abort signal fires; retries stop; `/api/intake` returns `504 ai_timeout` and releases any reservation; manual fallback.                                                                                                                       |
| AI invalid JSON / schema / hallucinated model / context overflow | `502 ai_invalid_output`; reservation released; manual fallback.                                                                                                                                                                               |
| Supabase unavailable (reports/leads)                             | Cost calculation stays on screen; save returns `503 persistence_unavailable`; lead capture returns `503 service_unavailable`.                                                                                                                 |
| Budget accounting unavailable                                    | Intake fails closed with `503 budget_unavailable`; **no LLM call**.                                                                                                                                                                           |
| Daily cap reached                                                | `429 budget_exhausted` with manual fallback; no LLM call.                                                                                                                                                                                     |
| Rate limit exceeded                                              | `429 rate_limited` with `Retry-After`; manual fallback.                                                                                                                                                                                       |
| Resend missing/failing                                           | Lead and report remain saved; `emailStatus` is `not_configured` or `failed`; public link shown.                                                                                                                                               |
| Stored public report malformed                                   | Repository throws `ReportDataError`; route returns safe `500` and noindex metadata; no raw data leaked.                                                                                                                                       |
| Public report not found / bad UUID                               | `404` page (metadata noindex, no OG).                                                                                                                                                                                                         |
| Unknown/invalid workload                                         | Inline validation; no calculation until corrected; stale results hidden on edit.                                                                                                                                                              |
| No eligible downgrade / cache not economical / no batch price    | Lever saving is zero with a specific explanation; no exaggeration.                                                                                                                                                                            |

## 9. UI and accessibility

- Responsive layouts (tested at 1440 px and 390 px viewports; screenshots in `docs/screenshots/`).
- Semantic structure: skip link, `header`/`nav`/`main`/`footer`, labeled form controls with help text and `aria-describedby`, fieldsets/legends, `aria-live` status regions, `role="img"` with labels on charts, captions on tables, focus-visible rings, reduced-motion media query.
- Dialogs use Radix Dialog with focus trapping and labelled close controls.
- Loading, empty, error, validation, low/medium/high savings, and unavailable-persistence states are all explicit.
- Axe (WCAG 2.1 A/AA) smoke tests on `/`, `/analyze`, and `/privacy` fail on serious/critical violations. Local run: 0 violations after fixing muted text contrast and a header link accessible-name mismatch.

## 10. Scaling to 10,000 reports/day

The current MVP is serverless-friendly: stateless engine and routes, atomic DB controls, immutable catalogue module. To scale:

1. Keep rate limiting and budget RPCs as the consistency boundary; partition `rate_limit_windows` cleanup and budget rows by day; add retention jobs for expired rate-limit rows and archived reports.
2. Move email and OG generation to background jobs/queues with idempotency keys (e.g., `lead_id` + attempt) so retries do not duplicate emails or block responses.
3. Cache the pricing catalogue and OG images at the CDN (`Cache-Control: immutable` per pricing version; report OG keyed by report id/pricing version).
4. Add connection pooling/pgBouncer for Postgres; indexes already cover report id and lead/report timestamps; add read replicas for public report reads.
5. Instrument endpoint latency/error rates, budget-reservation latency, LLM timeout rate, and email outcomes (no PII).
6. Add load tests for public report reads and concurrent budget reservations; consider per-user or per-IP LLM budget sub-caps for multi-tenant operation.

## 11. Key trade-offs

1. **Next.js full-stack** reduces deployment and integration complexity; route handlers colocate validation and server-only secrets. Trade-off: less separation than separate API service.
2. **Supabase** provides Postgres + RLS + RPCs without operating a database. Trade-off: relying on RPC correctness for atomic budget/rate limits; covered by SQL review, unit tests for pure math and RPC response parsing, and live migration/RLS/RPC smoke tests on the project used for this deployment.
3. **Exact `bigint`/pico-dollar arithmetic** makes results reproducible and audits exact; slight complexity cost in rate conversion and rounding.
4. **Sequential lever model** gives an explicit, auditable attribution order and telescoping sums; it is a modelling convention, not a claim that levers are independent. Per-line alternative costs and the committed-capacity line are shown separately so reviewers can decompose.
5. **Task-specific tiers with documented judgments** avoid pretending a single ranking is objective; coding/agentic promotions are analyst calls and may not match a customer's own evals.
6. **Allowlist public payloads** make PII leaks structurally unlikely; trade-off is that new result fields must be added to the public schema deliberately.
7. **Fail-closed AI path** means temporary DB/limiter issues disable plain-English intake; manual entry remains available and deterministic results are unaffected.
8. **Phase 1 live verification and scoped exceptions.** Supabase migration/RLS/RPCs, Gemini structured intake, saved public reports plus OG/Twitter images, Resend delivery to the Resend account owner, and the Vercel production deployment were smoke-tested live for the earlier commit. Phase 1 provider routing, Gemini streaming/error handling, and extractive fallback were verified locally on 2026-12-23; Phase 1 has not yet been pushed or redeployed. GitHub Actions CI passed on 2026-12-23 (run `51263546028` for commit `90eccf8`); Lighthouse and arbitrary-recipient Resend delivery (which requires a verified sending domain) were not verified.
