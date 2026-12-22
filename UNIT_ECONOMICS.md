# Unit Economics

> **Status:** Modelled from implemented configuration and stated assumptions. No live usage, billing, revenue, or conversion data exists yet. Figures marked **assumption** must be replaced with actuals after launch. This document does not claim that Meterline has a committed-capacity offer; the 20% discount is the assignment's modelling assumption.

## 1. Cost structure of the product

| Cost                                      | Where it comes from                                                                            | Current configuration / status                                                                            |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Static app hosting + serverless functions | Next.js on Vercel                                                                              | Free to modest plan cost at low volume; deployment exists, but actual plan/billing cost **not measured**. |
| Supabase (Postgres, RPCs, storage)        | Saved reports, private leads, budget reservations, rate-limit windows                          | Low write volume per analysis; free tier may suffice at MVP volume. Actual plan cost **unverified**.      |
| Resend (transactional email)              | One report-link email per lead                                                                 | Per-email pricing depends on plan; **not measured**.                                                      |
| Google Gemini (optional intake)           | One structured `generateContent` call per accepted plain-English request, bounded input/output | Hard-capped at `$5.00/day` by Supabase reservation before any call.                                       |
| Domain / DNS                              | Optional                                                                                       | **Not purchased**.                                                                                        |
| Analytics                                 | None installed                                                                                 | `$0`; metrics plan in `METRICS.md` is not implemented.                                                    |

**Costs that are deliberately zero in the MVP:** no ad spend, no paid analytics, no always-on LLM calls, no batch/background compute, no auth provider.

## 2. LLM budget cap math (implemented)

All figures come from the configured defaults and `server/security/daily-budget.ts` / `domain` math; see `tests/unit/security.test.ts`.

| Parameter                                    | Default                                                                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Daily cap (`LLM_DAILY_BUDGET_MICROS`)        | `5,000,000` micro-dollars = **$5.00/day** (UTC day)                                                                                   |
| Model pricing used for reservation           | `$0.30` / 1M input tokens, `$2.50` / 1M output tokens (matches catalogue Gemini 3.5 Flash-Lite; configurable to match `GEMINI_MODEL`) |
| Max input characters (`LLM_MAX_INPUT_CHARS`) | 1,200                                                                                                                                 |
| Input token estimate (worst case)            | `chars × 2 + 2,500` = 2,400 + 2,500 = **4,900 tokens**                                                                                |
| Max output tokens (`LLM_MAX_OUTPUT_TOKENS`)  | 1,200                                                                                                                                 |
| Worst-case reservation per intake call       | `4,900 × $0.30/M + 1,200 × $2.50/M = $0.00147 + $0.003 = $0.00447` (`4,470` micros)                                                   |
| Max worst-case calls per UTC day             | `floor($5.00 / $0.00447) = 1,118` calls (1,118 reservations = `$4.99746`; the 1,119th is refused)                                     |
| Settlement                                   | Actual reported input+output token cost is booked, capped at the reservation; unused reservation is released.                         |

### What that means

- **Absolute model ceiling:** no more than **1,118 LLM intake calls/day** under default settings, and never more than **$5.00/day** booked spend. Both are enforced before the model call by an atomic Postgres RPC (`reserve_llm_budget`).
- **Typical actual cost is lower than the reservation.** The reservation assumes 4,900 input tokens for a ≤1,200-character description plus 2,500 overhead; most requests will use fewer input tokens and often fewer than 1,200 output tokens. The cap is worst-case safe, not a forecast.
- **Why the ceiling is conservative:** a short 200-character description is still reserved at the worst-case estimate, so capacity is intentionally under-used to guarantee the cap cannot be breached by token-estimate error or concurrency.
- **Per-request cost examples (illustrative, using the same default rates):** 1,200 input + 400 output tokens = `$0.00036 + $0.00100 = $0.00136`; 4,900 input + 1,200 output = `$0.00447`. These are arithmetic examples, not observed averages.
- **If a different `GEMINI_MODEL` is configured**, set `LLM_INPUT_USD_PER_MILLION` and `LLM_OUTPUT_USD_PER_MILLION` to its rates; otherwise the reservation math no longer matches actual billing. At lower rates the same $5 buys more calls; the cap remains $5.

| Scenario (rate assumption)                                                                      | Max calls/day at $5 cap | Daily cap cost | Monthly (30-day) worst-case LLM cost |
| ----------------------------------------------------------------------------------------------- | ----------------------: | -------------: | -----------------------------------: |
| Default `$0.30/$2.50` per M (Gemini 3.5 Flash-Lite), 1,118 calls                                |                   1,118 |          $5.00 |                              $150.00 |
| Example model at `$1/$4` per M: reservation `(4,900×$1 + 1,200×$4)/1M = $0.0097`; max 515 calls |                     515 |          $5.00 |                              $150.00 |
| Cheaper model, actual low usage (example)                                                       |                       — | well below cap |            Depends on actual traffic |

The monthly worst-case LLM bill is **at most ~$150/month** (30 × $5) regardless of model, plus hosting/DB/email.

## 3. Cost per analysis (manual mode)

Manual calculations run **entirely in the browser** with static assets. There is no per-calculation server call, no LLM call, and no database write unless the user explicitly saves a report.

| Action                         | Server/LLM cost                                | Notes                                             |
| ------------------------------ | ---------------------------------------------- | ------------------------------------------------- |
| Load landing page / `/analyze` | Static/hosting request only                    | No LLM, no DB.                                    |
| Calculate manual workload      | **$0 marginal**                                | Pure client-side TypeScript.                      |
| Plain-English intake           | ≤ `$0.00447` reserved worst case; actual lower | Requires rate limit + budget RPC.                 |
| Save public report             | One DB insert (Supabase)                       | No LLM call; server re-runs deterministic engine. |
| Request email                  | DB lead insert + one Resend email              | No LLM call.                                      |
| View public report / OG image  | DB read + server render                        | No LLM call.                                      |

**Implication:** the dominant variable cost is optional intake, and it is hard-capped at $150/month worst case per deployment. Manual-mode usage scales at hosting/infrastructure cost only, which is not yet measured.

## 4. Funnel and conversion model (assumptions — to be replaced with real data)

The funnel below is illustrative arithmetic only; no analytics are installed and no user data was collected.

Hypothetical monthly cohort (e.g., 1,000 landing visitors — **assumption**):

| Stage                                   | Hypothetical rate (assumption) |       Visitors | Notes                                                                |
| --------------------------------------- | ------------------------------ | -------------: | -------------------------------------------------------------------- |
| Landing visitors                        | —                              |          1,000 | From launch posts/content/communities.                               |
| Open analyzer                           | 35%                            |            350 | Track as `analyzer_open`.                                            |
| Complete a calculation                  | 50% of opens                   |            175 | Manual mode has no key requirement.                                  |
| Reach high-savings state (`>$1,000/mo`) | 20% of calculations            |             35 | Depends on entering real workloads; sample is labelled illustrative. |
| Save report or request email            | 25% of high-savings            |             ~9 | Optional; privacy-safe link.                                         |
| Book/click Meterline CTA                | 20% of high-savings            |             ~7 | Destination and sales motion not yet defined.                        |
| Qualified conversations                 | To be defined                  | To be measured | No conversion rate should be claimed without data.                   |

The funnel assumption is deliberately conservative and clearly marked. Replace every percentage with measured values from `METRICS.md` once instrumentation exists.

## 5. Revenue and margin (not established)

No pricing or revenue has been agreed. Any of the following would need validation:

- **Committed-capacity / Meterline commercial deal:** value depends on actual customer volume and terms; the 20% discount in the tool is an assignment assumption, not a signed offer. Do not assume margin.
- **Paid report / white-label for consultancies:** pricing TBD; would add payment/billing scope not present in the MVP.
- **Subscription monitoring:** out of MVP scope; would require live billing imports or price feeds, a different cost model, and new privacy/security review.

**Contribution margin today (hypothetical):** with manual usage near $0 marginal cost and worst-case LLM cost capped at ~$150/month per deployment, the application can run at infrastructure + capped-LLM cost with no revenue; revenue durability depends entirely on future validated customer willingness to pay and Meterline's commercial terms. No margin figure is claimed as factual.

## 6. Sensitivity / break-even thinking

- **Worst case LLM:** 1,118 max-size calls/day → $5/day → $150/month. Abuse is constrained by the per-IP rate limit (default 10 requests per 600s per scope) and budget cap, so cost cannot grow with spam beyond $5/day; availability can still be exhausted (honest trade-off).
- **If cap is raised:** each additional $1/day adds at most ~$30/month per deployment and ~223 more worst-case calls/day under default rates. Keep the cap low until demand justifies it.
- **Infrastructure:** hosting/DB/email plan costs are unmeasured; at low traffic the free/entry tiers may cover them, but that must be confirmed on real bills after deployment.
- **Email deliverability:** failed emails keep the lead/report; no retry queue in the MVP, so support time may replace email cost.

## 7. What to measure after launch

1. Actual booked daily spend and reservation utilization (booked ÷ reserved) from `llm_budget_daily` / `llm_budget_reservations`.
2. Intake success, timeout, invalid-output, rate-limit, budget-exhausted counts.
3. Completed manual calculations, saved reports, emails sent/failed/not_configured.
4. High-savings CTA click-through and resulting conversations.
5. Actual monthly bills from Vercel, Supabase, Resend, and Google Gemini.

Do not report any unit-economics claim as verified until those measurements replace the assumptions above.
