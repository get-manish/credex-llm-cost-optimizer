# Metrics

> **Status:** Definitions and an instrumentation plan only. **No analytics or metrics backend is installed in the MVP.** No usage, conversion, performance, or satisfaction numbers below are measured; targets are goals, not results. Local test/build outcomes are in `TESTS.md`; Lighthouse has not been run.

## 1. North-star and guardrail metrics

- **North-star metric:** completed analyses that reach a reviewable savings result (especially high-savings results), and — for Meterline — qualified conversations started from high-savings reports.
- **Value metric for users:** modelled monthly savings in dollars and percent, with the 20% committed-capacity assumption shown separately so users can see operational-only savings.
- **Guardrail metrics:** privacy incidents (target: 0), daily LLM spend vs. `$5/day` cap, AI invalid-output/timeout rate, lead/email failure rate, 5xx rate, accessibility violations.

## 2. Funnel events

| Event                                  | When                               | Key properties (no PII)                                                                                                                                                                                                                                    | Purpose                                                                                                         |
| -------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `landing_view`                         | Landing page loaded                | `referrer_group` (optional), `utm_*` if added                                                                                                                                                                                                              | Top of funnel.                                                                                                  |
| `analyzer_open`                        | `/analyze` loaded                  | `has_draft` (bool)                                                                                                                                                                                                                                         | Intent to calculate.                                                                                            |
| `intake_requested`                     | Plain-English submit               | `input_chars_bucket` (e.g., <400, 400–800, >800)                                                                                                                                                                                                           | Adoption of optional AI intake.                                                                                 |
| `intake_result`                        | Intake response                    | `outcome` (`ok`, `invalid_request`, `rate_limited`, `ai_not_configured`, `budget_unavailable`, `budget_exhausted`, `ai_timeout`, `ai_invalid_output`, `ai_insufficient_context`, `ai_unavailable`, `internal_error`), `latency_ms`, `inferred_field_count` | Reliability + fallback behaviour; never log description text.                                                   |
| `calculation_completed`                | Manual calculate succeeds          | `line_count` (1–8), `savings_state` (`high`/`medium`/`low`), `savings_percent_bucket`, `has_intake_draft` (bool), `committed_capacity_share_of_savings_bucket`                                                                                             | Core product usage. Never include raw inputs or model details that could identify a customer unless aggregated. |
| `report_save_attempt` / `report_saved` | Save clicked / server success      | `outcome` (`saved`, `invalid_request`, `rate_limited`, `persistence_unavailable`)                                                                                                                                                                          | Sharing intent + failure rate.                                                                                  |
| `report_viewed`                        | Public report page viewed          | `report_age_days_bucket`                                                                                                                                                                                                                                   | Sharing effectiveness.                                                                                          |
| `cta_clicked`                          | High-savings Meterline CTA clicked | `destination` (`external`/`in_page`), `savings_band`                                                                                                                                                                                                       | Commercial intent.                                                                                              |
| `lead_submitted`                       | Email form submitted               | `email_status` (`sent`, `failed`, `not_configured`), `monthly_spend_band` (if provided)                                                                                                                                                                    | Conversion + deliverability. Never log the email address in analytics.                                          |
| `web_vital`                            | Page load/route change             | metric name/value, route                                                                                                                                                                                                                                   | Performance monitoring.                                                                                         |

**Not collected:** plain-English descriptions, email addresses, company names, roles, raw IP addresses, exact workload inputs, saved report IDs tied to a person. If an analytics tool is added, update the privacy notice and cookie/consent behaviour first (and ensure no analytics script runs without consent where required by law).

## 3. Server-side operational metrics (aggregate, PII-free)

These can be derived from structured logs and database tables without adding client analytics:

| Metric                                                          | Source                       | Why                                                         |
| --------------------------------------------------------------- | ---------------------------- | ----------------------------------------------------------- |
| LLM spend per UTC day / cap (`spent_micros`, `reserved_micros`) | `llm_budget_daily`           | Cap adherence; headroom/utilisation.                        |
| Reservation count and booked utilizations                       | `llm_budget_reservations`    | How much worst-case reservation overestimates actual usage. |
| Intake outcome counts + latency percentiles (p50/p95)           | `intake.*` structured logs   | Error/timeout rate and model performance.                   |
| Token counts (input/output) per successful intake               | `intake.*` logs              | Real cost per call and reservation calibration.             |
| Rate-limit rejections by scope (`intake`, `lead`)               | structured logs / 429 counts | Abuse vs. legitimate demand.                                |
| Report save outcomes                                            | route logs                   | Persistence reliability.                                    |
| Email outcomes (`sent`, `failed`, `not_configured`)             | `leads.email_status` + logs  | Deliverability and config gaps.                             |
| Route 5xx/4xx counts and latency                                | hosting logs (Vercel)        | Reliability.                                                |

Log entries must keep the existing safe fields only (request id, route, status, durations, counts, entity ids without PII). Do not add raw descriptions, emails, or IPs.

## 4. Targets / quality bars

| Area                             | Target                                                                                         | Status                                                                                                     |
| -------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Manual calculation availability  | Works with all env vars empty; no network required                                             | Verified locally (`tests/e2e/manual-flow.spec.ts`).                                                        |
| Public privacy                   | 0 occurrences of email/company/role/description/lead id in public payload, metadata, OG images | Covered by unit tests + allowlist design.                                                                  |
| LLM daily budget                 | Booked spend ≤ `$5.00/day`; 0 calls when accounting unavailable                                | Pure math + route fail-closed tests; live Supabase concurrency/RPC smoke-tested 2026-12-22.                |
| Lead/intake abuse protection     | Rate limited per IP; fails closed if limiter unavailable                                       | Unit + integration tests.                                                                                  |
| Intake input/output bounds       | ≤ 1,200 chars input, ≤ 1,200 output tokens, 20s timeout                                        | Implemented + tested; live Gemini call succeeded 2026-12-22; provider latency not benchmarked.             |
| Lighthouse mobile (deployed URL) | Performance ≥ 85, Accessibility ≥ 90, Best Practices ≥ 90                                      | **Not run** — deployment exists (`https://credex-llm-cost-optimizer-rho.vercel.app`); scores not recorded. |
| Accessibility                    | Axe WCAG 2.1 A/AA: 0 serious/critical on `/`, `/analyze`, `/privacy`                           | Passed locally (3 tests). Results/dialog states need manual testing.                                       |
| Uptime                           | Best-effort; no SLA in MVP                                                                     | Not measured; no monitoring configured.                                                                    |
| High-savings CTA → conversation  | Baseline to be set after launch                                                                | No data.                                                                                                   |

## 5. Measurement plan (when candidate deploys)

1. **Pick a privacy-respecting analytics option** (e.g., hosted Plausible/Fathom or Vercel Web Analytics) or start with server-side logs only. Review privacy/consent implications and update `app/privacy/page.tsx` and `README.md`.
2. Instrument the funnel events above, sending only the allowlisted aggregate properties. Do **not** send email, company, description, or exact workload inputs.
3. Add dashboards/alerts for: daily LLM spend approaching $5 cap, budget exhaustion rate, intake timeout/invalid-output rate, 5xx rate on `/api/reports` and `/api/leads`, email failure rate.
4. Run Lighthouse mobile on the deployed production URL and record actual scores/date in this file and `BUILD_LOG.md`.
5. After 2–4 weeks of real traffic, replace funnel assumptions in `UNIT_ECONOMICS.md` and targets here with measured values.
6. Review pricing catalogue monthly and before any launch push; track `PRICING_CHECKED_DATE`.

## 6. Review cadence

- **Weekly (early):** errors, budget usage, emails, conversion funnel, qualitative feedback.
- **Monthly:** pricing re-check, unit economics calibration, accessibility/performance spot-check.
- **Before any public push:** verify privacy notice, demo video, deployment, Lighthouse, no stale pricing claims.

## 7. How to report honestly

- Label targets as targets and measured values with date/source.
- Never extrapolate from the sample workload or three customer conversations as market data.
- Report the 20% committed-capacity assumption separately from operational savings when discussing savings impact.
- If a metric is not instrumented, write “not measured” rather than estimating it as fact.
