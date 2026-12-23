# Tests

All local test runs below were executed on **2026-12-22** with Node `v22.23.4` and npm `10.9.9` with no service credentials; Phase 1 verification was rerun on **2026-12-23**. Live integration smoke tests were run separately against the configured Supabase, Google Gemini, Resend, and Vercel deployment (see below). GitHub Actions CI passed on **2026-12-23** (run `51263546028` for commit `90eccf8`) for the earlier commit.

## Commands

```bash
npm run lint        # ESLint
npm run typecheck   # tsc --noEmit
npm test            # Vitest (unit + integration)
npm run build       # Next.js production build
npx playwright install chromium   # first time only
npm run test:e2e    # Playwright against next start (port 3100)
npm run format:check
```

The Playwright config starts `npm run start -- -p 3100` against the production build with `NODE_ENV=test` (which makes Next.js skip `.env.local`), `ALLOW_IN_MEMORY_RATE_LIMIT=false`, and `TRUST_PROXY_HEADERS=false`, so E2E runs with no secrets even on a machine that has a real `.env.local`, and exercises the fail-closed paths.

## Last actual local results

| Check                                     | Result                                                                                                                                         |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`                            | Passed — 0 errors, 0 warnings                                                                                                                  |
| `npm run typecheck`                       | Passed — no TypeScript errors                                                                                                                  |
| `npm test`                                | Passed — 11 test files, **99 tests** (Phase 1 rerun on 2026-12-23)                                                                             |
| `npm run build`                           | Passed — all pages and routes built (Phase 1 rerun on 2026-12-23)                                                                              |
| `npm run test:e2e`                        | Passed — 2 spec files, **12 tests** (Chromium)                                                                                                 |
| `npm run format:check`                    | Passed after formatting (see note below)                                                                                                       |
| Lighthouse                                | **Not run** (deployment exists; targets are Performance ≥ 85, Accessibility ≥ 90, Best Practices ≥ 90)                                         |
| Live local production-server intake smoke | **Verified** on 2026-12-23: Gemini primary `200` (`fallbackUsed: false`); simulated unavailable Gemini `200` extractive (`fallbackUsed: true`) |
| Live Supabase / Gemini / Resend / Vercel  | **Verified live** on 2026-12-22 for the earlier commit; Phase 1 redeploy pending                                                               |

> Formatting note: Prettier is run on the repository as part of final verification. Re-run `npm run format:check` and the checks above after any manual edits.

## Unit and integration tests (Vitest)

### `tests/unit/cost-engine.test.ts` — 12 tests

Uses the real sample lines and injected fixture catalogues/policies from `tests/unit/fixtures.ts`.

1. Calculates baseline input and output token cost exactly (`$1,600.00` fixture).
2. Selects the cheapest eligible model for `good_enough` (mid) and `cheapest_that_works` (small).
3. Includes provider cache write and read pricing for the repeated prefix (10% write share at write rate, 90% at read rate).
4. Claims no caching saving when cache economics are not positive.
5. Applies batch pricing only to the eligible traffic fraction (0%, 25%, 100% cases).
6. Weights the routing split (20% easy to small model, 80% primary) against the remaining traffic.
7. Does not claim routing for `must_stay_frontier` workloads.
8. **No double-counting:** lever savings telescope to total savings for a line and for the aggregate; each scenario is monotone; each lever equals the adjacent difference; committed capacity is 20% off the post-routing result; routing is incremental versus all-small.
9. Retains the current model when no cheaper eligible model exists.
10. Aggregates multiple workload lines correctly and labels high vs low savings states (sample is `high`; tiny frontier-only fixture is `low`).
11. Supports real catalogue models across all six providers and validates provider/model consistency.
12. Formats/parses exact micro-dollar money without floating-point error.

### `tests/unit/gemini-adapter.test.ts` — 6 tests

Mocks the official `@google/genai` client and verifies the server-only adapter:

1. Fails closed with `ai_not_configured` and no API call when `GEMINI_API_KEY` is absent.
2. Calls `generateContent` with `systemInstruction`, `maxOutputTokens`, `temperature: 0`, `responseMimeType: "application/json"`, `responseJsonSchema`, minimal thinking, timeout with single attempt, and the abort signal; thinking tokens are added to output token usage.
3. Extracts and normalizes a valid Gemini structured response using the default model `gemini-3.5-flash-lite`.
4. Maps truncated (`MAX_TOKENS`) or empty Gemini responses to safe `ai_invalid_output` errors.
5. Maps Gemini API failures to a safe `ai_unavailable` error without leaking raw provider details.
6. Preserves allowlisted rate-limit Retry-After timing through the structured fallback path without leaking raw provider details.

### `tests/unit/intake-validation.test.ts` — 14 tests

**Strict Zod output schema and normalization (9):**

1. Accepts a valid strict output object.
2. Normalizes a model alias (`gpt-6.2-sol`) to `openai:gpt-6.2-sol` and adds `modelId` to `inferredFields`.
3. Corrects a mismatched provider from the canonical model and flags `providerId`.
4. Rejects unexpected extra keys (strict schema).
5. Rejects an unsupported/hallucinated model id with `ai_invalid_output` and a path-specific issue.
6. Rejects out-of-range numbers, missing required fields, and malformed shares (0 requests, >100M requests, share > 1, 0 input tokens, negative prefix share, missing taskType).
7. Rejects input + output tokens exceeding the model context limit.
8. Rejects more than eight lines.
9. Regenerates duplicate line ids so aggregation stays unique.

**Model-call handling with injected caller (5):**

10. Parses JSON output from an injected model caller, reports usage/model, passes `maxOutputTokens` and an unaborted signal.
11. Rejects non-JSON model output with a safe `ai_invalid_output` error.
12. Rejects JSON violating the strict schema (bad enum + invented model).
13. Times out a hanging model call (40 ms test timeout), aborts its signal, and maps to `ai_timeout`.
14. Maps unexpected provider failures to a safe `ai_unavailable` error that does not leak raw provider details.

### `tests/unit/gemini-provider.test.ts` — 8 tests

Mocks the official `@google/genai` SDK and covers:

1. Availability and fail-closed non-configuration without a key.
2. Configurable model, system instructions, conversation history, bounded output tokens, temperature, thinking config, timeout, and abort signal.
3. Default model fallback when `GEMINI_MODEL` is omitted.
4. Streaming deltas, completion metadata, usage accounting, and stop reason handling.
5. Rate-limit classification with bounded Retry-After parsing and no raw error leakage.
6. Generation timeout abort.
7. Reports a safe stream interruption when Gemini fails after emitting text.
8. Times out a hanging stream without waiting forever.

### `tests/unit/provider-routing.test.ts` — 16 tests

Covers the provider manager and chain resolution:

1. De-duplicated chain resolution from env vars, `existing` aliasing, reordering, and disabling fallback.
2. Bounded retry backoff and Retry-After delays.
3. Primary provider success.
4. Unavailable primary skipped with fallback.
5. Gemini as configured secondary/fallback provider.
6. Deterministic extractive success with citations.
7. Extractive insufficient-context response that does not invent an answer.
8. Empty message rejected before any provider call.
9. Large conversation history truncated without mutating input.
10. Rate-limited provider retries with backoff then falls back.
11. Hanging provider timeout aborts and falls back.
12. All providers unavailable/failing returns safe `AIManagerError`.
13. Streaming provider metadata and deltas.
14. Surfaces a safe streaming interruption without splicing a fallback mid-stream.
15. Falls back when a stream fails before emitting any content.
16. Retry backoff/Retry-After delay bounds are covered alongside chain resolution.

### `tests/unit/extractive-fallback.test.ts` — 15 tests

Covers tokenization/sentence splitting, entity extraction, BM25-style ranking, grounded citations, extraction-only labeling, insufficient context, empty messages, explicit-fact intake parsing, inferred-field flags, vague descriptions, partial facts, route fallback without a key, retry failure fallback without raw errors, insufficient-context mapping, disabled auto fallback, and extractive-primary behavior.

1. Builds an allowlisted report that validates against `publicReportSchema` (line count, 5 lever stages, sources, ≤ 3 alternatives per line, savings identity).
2. Injects email, company, role, description, lead id, and PII-shaped line fields; `sanitizePublicReport` strips them, output keys equal the clean report keys, and serialized JSON contains none of the PII markers or private keys.
3. Rejects malformed or PII-shaped payloads (`null`, non-integer savings string, empty leverStages, invalid savingsState) rather than passing them through.
4. Round-trips the public report to the display result without loss; lever savings still sum to total; per-line pricing sources present.

### `tests/unit/metadata-privacy.test.ts` — 3 tests

Mocks the report repository and tests `generateMetadata` for `/report/[reportId]`.

1. Builds Open Graph/Twitter metadata without email, company, description, lead id, or private keys (even when stored object is polluted); checks title, OG image URL/size, Twitter card, and `robots: noindex, follow`.
2. Returns noindex not-found metadata when the report does not exist (no OG object).
3. Returns safe unavailable metadata when persistence fails, without leaking the underlying error message.

### `tests/unit/security.test.ts` — 9 tests

**Hard daily LLM budget cap (5):**

1. Allows a reservation only when `spent + reserved + estimate ≤ cap`; rejects over-cap and negative estimates.
2. Serialises concurrent worst-case reservations at the default `$5.00` cap: default estimate is `$0.00447`; 1,118 concurrent reservations allowed (`$4.99746`), 382 of 1,500 denied, total ≤ cap.
3. Computes reservation from configured rates and token bounds (input chars × 2 + 2,500 overhead; output max tokens).
4. Reconciles actual token usage in exact micro-dollars and ignores negative usage (never reduces spend).
5. Fails closed (`BudgetUnavailableError`) when the Supabase budget RPC errors or returns a malformed row.

**Per-IP rate limiting and key privacy (4):**

6. Allows up to the limit in a window, denies excess with retry-after, isolates scopes, resets after the window.
7. Handles concurrent requests atomically within a single process (8 concurrent → exactly 3 allowed for limit 3).
8. Fails closed (`RateLimiterUnavailableError`) when the Supabase rate-limit RPC errors.
9. Uses trusted proxy headers only and hashes raw IPs out of storage keys (prefix + 64 hex chars; deterministic per IP+salt; differs by scope and salt).

### `tests/integration/api-fallback.test.ts` — 8 tests

Calls route handlers directly with managed environment variables and no credentials.

1. Rejects an invalid intake request (`400`, fallback manual) before checking services.
2. Fails closed with manual fallback when no shared rate limiter is configured (`503`).
3. Reports AI intake as not configured when Gemini is missing and auto fallback is disabled (`503 ai_not_configured`).
4. Uses the deterministic extractive fallback for explicit facts when Gemini is missing and auto fallback is enabled, returns provider metadata (`provider: "extractive"`, `fallbackUsed: true`), and flags inferred fields.
5. Returns `422 ai_insufficient_context` when the fallback cannot find explicit workload facts.
6. Fails closed before any LLM call when Supabase budget accounting is unavailable (`503 budget_unavailable`, message says no AI request was made).
7. Rate-limits repeated intake requests per IP, returns `Retry-After` and `429 rate_limited` with manual fallback; another IP has its own bucket.
8. Returns `422 invalid_request` for invalid report payloads and `503 persistence_unavailable` for a valid workload when Supabase is absent.

### `tests/integration/lead-and-report-routes.test.ts` — 4 tests

1. Rejects invalid lead payloads (bad email, reportId, spend band) with `422` before rate limiting/persistence.
2. Fails closed when no shared rate limiter is configured (`503`).
3. Rate-limits repeated lead submissions per IP before checking the report (`503` for first two when Supabase absent, then `429` with `Retry-After`); response never echoes submitted email/company; another IP has its own bucket.
4. `GET /api/reports/[reportId]` returns `404 report_not_found` for a malformed id and `503 persistence_unavailable` for a valid id when persistence is not configured.

## End-to-end tests (Playwright)

### `tests/e2e/manual-flow.spec.ts` — 9 tests

1. **Landing page:** H1 value proposition, five-lever heading, six-provider heading, honest committed-capacity assumption label, all six provider headings, CTA navigates to `/analyze`.
2. **Privacy + 404:** privacy H1 and PII statement; unknown path renders custom 404 page.
3. **Manual sample flow (no LLM key):** empty results state → load sample → calculate → results heading, Today/Optimized/Monthly/Annual savings, high-savings Meterline callout, Recharts chart has accessible img role/name, lever table has header + baseline + 5 levers (7 rows) and "assumption" label, per-line explanations, top eligible alternatives, official pricing sources, assumptions; saving a report without Supabase shows a clear "Public report not saved" / persistence-unavailable state.
4. **Validation and stale results:** requests = 0 shows validation summary and no results; fix to 120000 calculates; editing to 130000 hides results and shows "Inputs changed — recalculate"; recalculate restores results.
5. **Honest low-savings state:** tiny frontier-only workload shows low-savings heading and "under $50/month or below 5%" explanation.
6. **Draft persistence without PII:** entered request count appears in `credex.workload-draft.v1`, draft contains no `email`/`company` keys, survives reload.
7. **Plain-English intake fallback:** without AI/budget config, submitting a description shows a safe intake error, preserves the description, **Continue with the manual form** reveals the builder, and sample calculation still reaches results.
8. **Public report invalid id:** `/report/not-a-valid-report-id` returns HTTP 404 and the not-found page.
9. **Public report unavailable:** valid UUID without Supabase shows "temporarily unavailable" and "Run a new analysis".

### `tests/e2e/accessibility.spec.ts` — 3 tests

Runs axe-core (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`) on `/`, `/analyze`, and `/privacy`, failing on any `serious` or `critical` violation. Local result: 3 passed (0 serious/critical violations).

## LLD test requirement mapping

| LLD required test                                  | Covered by                                                                                 |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 1. Baseline input/output token cost                | `cost-engine.test.ts` #1                                                                   |
| 2. Multiple workload lines aggregate               | `cost-engine.test.ts` #10                                                                  |
| 3. Cheapest eligible model for a quality tier      | `cost-engine.test.ts` #2                                                                   |
| 4. Cache economics include write/read pricing      | `cost-engine.test.ts` #3, #4                                                               |
| 5. Batch applies only to eligible traffic          | `cost-engine.test.ts` #5                                                                   |
| 6. Routing split weighted correctly                | `cost-engine.test.ts` #6, #7                                                               |
| 7. Lever savings incremental, no double-counting   | `cost-engine.test.ts` #8; `public-report.test.ts` #4                                       |
| 8. No eligible downgrade retains current model     | `cost-engine.test.ts` #9                                                                   |
| 9. Invalid LLM output rejected by schema           | `intake-validation.test.ts` #4–#8, #11–#12                                                 |
| 10. LLM timeout/failure returns manual fallback    | `intake-validation.test.ts` #13–#14; `api-fallback.test.ts` #2–#5; E2E intake fallback #10 |
| 11. Public report DTO strips email/company         | `public-report.test.ts` #1–#3; `metadata-privacy.test.ts` #1–#3                            |
| 12. Daily budget reservation refuses > $5          | `security.test.ts` #1–#5; `api-fallback.test.ts` #6                                        |
| 13. Lead endpoint rate-limits repeated submissions | `lead-and-report-routes.test.ts` #2–#3; `security.test.ts` #6–#9                           |
| 14. E2E manual flow reaches results without AI key | `manual-flow.spec.ts` #3                                                                   |

Additional requirements beyond LLD:

| Requirement                                               | Covered by                                                                                                                                                                        |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Strict extra-key rejection / hallucinated model rejection | `intake-validation.test.ts` #4–#5                                                                                                                                                 |
| Mismatched provider normalization + inferred flags        | `intake-validation.test.ts` #2–#3                                                                                                                                                 |
| Context overflow rejection                                | `intake-validation.test.ts` #7                                                                                                                                                    |
| Duplicate line id regeneration                            | `intake-validation.test.ts` #9                                                                                                                                                    |
| No PII in public metadata                                 | `metadata-privacy.test.ts` #1–#3                                                                                                                                                  |
| Fail-closed missing limiter/persistence                   | `api-fallback.test.ts` #2, #3, #6; `lead-and-report-routes.test.ts` #2, #4                                                                                                        |
| Lead route input validation and no PII echo               | `lead-and-report-routes.test.ts` #1, #3                                                                                                                                           |
| Real catalogue coverage across six providers              | `cost-engine.test.ts` #11                                                                                                                                                         |
| Exact money formatting/parsing                            | `cost-engine.test.ts` #12                                                                                                                                                         |
| Accessibility (automated)                                 | `accessibility.spec.ts` (3 tests)                                                                                                                                                 |
| Landing content + honest assumptions + CTA                | `manual-flow.spec.ts` #1                                                                                                                                                          |
| Low-savings honesty                                       | `manual-flow.spec.ts` #5                                                                                                                                                          |
| Draft persistence without PII                             | `manual-flow.spec.ts` #6                                                                                                                                                          |
| Public report 404 / unavailable                           | `manual-flow.spec.ts` #8–#9                                                                                                                                                       |
| Security headers / no secret leakage in client            | Manually reviewed (`next.config.ts`, server-only imports); no automated bundle-secret scanner                                                                                     |
| Live service integrations (Supabase/Gemini/Resend/Vercel) | **Smoke-tested live** on 2026-12-22 for the earlier commit; Phase 1 local production smoke passed on 2026-12-23; arbitrary-recipient email and Phase 1 redeploy remain unverified |

## Test design notes and gaps

- **Live DB smoke tests (completed 2026-12-22).** The migration was applied to the Supabase project; anonymous requests to `leads` and private budget tables were denied; rate-limit, budget reservation/settlement, and concurrent cap smoke tests passed (with the applied `#variable_conflict use_column` fix, 4 concurrent reservations were admitted out of 5 requested against the remaining cap).
- **Live LLM integration test (completed 2026-12-22).** A real Gemini structured-output intake request passed through the local production server and the deployed production endpoint, returned Zod-validated fields, and settled its budget reservation in Supabase. `gemini-3.5-flash-lite` was selected after `gemini-helium` returned 503/timeouts. Latency was observed but not benchmarked.
- **Phase 1 provider-routing smoke test (completed 2026-12-23).** A local production server (using the configured local `.env.local`, without printing secrets) returned a Gemini-primary draft with `provider: "gemini"` and `fallbackUsed: false`; a second local server with an intentionally invalid Gemini test key and `AI_MAX_RETRIES=0` returned an extractive draft with `provider: "extractive"` and `fallbackUsed: true`. No real quota was exhausted by the mocked unit tests, and no raw provider errors were exposed.
- **Live email test (completed 2026-12-22).** Resend sandbox delivery succeeded to the Resend account owner address (`emailStatus: "sent"`); arbitrary-recipient delivery requires a verified sending domain and DNS records.
- **Live deployment smoke tests (completed 2026-12-22).** Production `/`, `/analyze`, `/privacy`, saved report API/page, OG/Twitter images, intake, and lead routes returned expected content/statuses. Synthetic smoke-test rows were removed from Supabase after verification.
- **GitHub Actions CI (completed 2026-12-23).** The push of `main` triggered `.github/workflows/ci.yml`; run `51263546028` for commit `90eccf8` completed with conclusion `success`. Every step passed: install, lint, type-check, unit/integration tests, production build, Playwright Chromium install, and E2E tests against the production server with no secrets.
- **No visual regression snapshots.** Screenshots are captured manually via Playwright for the README; responsive layout was checked at 1440 px and 390 px viewports.
- **No bundle analysis.** Client/server separation is by module placement and Next.js server/client boundaries; no secret-prefixed env vars are used in client code.
- **Accessibility scope.** Axe covers landing, analyzer initial state, and privacy page; results state, dialogs, focus management, and screen-reader flows merit manual testing.
