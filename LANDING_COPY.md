# Landing Page Copy

The live copy is implemented in `app/page.tsx` (landing) and `app/privacy/page.tsx` (privacy notice). This file records the shipped copy, its structure, and alternative test variants. Dynamic values (checked date, sample calculation, provider catalogue, sample savings) are rendered from the deterministic engine and `domain/pricing/catalogue.ts`.

## 1. Metadata

- **Title:** Find the defensible savings in your LLM bill
- **Description:** A free LLM cost optimizer: enter workloads manually or in plain English, review every assumption, and get deterministic savings scenarios from official provider prices.
- **Canonical:** `/`

## 2. Hero (shipped)

**Eyebrow pill:** `Free · No login to calculate · Prices checked 2026-12-22` (date is dynamic: `PRICING_CHECKED_DATE`).

**H1:** Find the defensible savings in your LLM bill.

**Subhead:** Enter one or more AI workloads manually — or describe them in plain English for a reviewable AI draft. Get a transparent, deterministic cost plan from officially published list prices, with every assumption on the page.

**Primary CTA:** Analyze my LLM spend → `/analyze`

**Secondary CTA:** See how the math works → `#how-it-works`

**Checklist:**

- No email required to see results
- Manual entry works without an AI key
- No LLM in any cost calculation

**Sample card (computed live from `createSampleLines()`):**

- Label: `Illustrative sample workload` — “Not a customer result. Computed by the live engine from two example lines and the current catalogue.”
- `% lower` badge (dynamic).
- `Today, modelled` / `Optimized, modelled` monthly figures (dynamic).
- `Modelled monthly savings` + annualised figure “before validating trade-offs”.
- Five lever bars with incremental savings.
- Footnote: “Includes the assignment's 20% committed-capacity assumption. Lever savings are applied in sequence, so they add up exactly to total savings.”

**Provider strip:** “Official list prices from” OpenAI · Anthropic · Google Gemini · Mistral · DeepSeek · Together AI.

> **Note:** The sample's savings percentage is large because the input is a deliberately expensive flagship baseline with aggressive quality/levers. The card explicitly labels it illustrative and not a customer result. See `RETRO.md` for a candidate review item about choosing a more conservative default sample in a future iteration.

## 3. “Built to be checked” section (shipped)

**Eyebrow:** Built to be checked

**H2:** A savings estimate you can audit — line by line.

**Body:** Most cost calculators hide a single blended number. This one shows the model switch, cache math, batch share, routing split, and committed-capacity assumption as separate, incremental steps.

**Three cards:**

1. **Deterministic math, not AI guesses** — A pure TypeScript engine uses exact integer currency arithmetic. The LLM is used only — optionally — to turn a plain-English description into editable workload fields.
2. **Inferred fields are flagged** — AI-extracted numbers carry visible inferred badges and notes. You review and edit every estimate before any cost calculation runs.
3. **Share the report, not your identity** — Public report pages, API payloads, metadata, and OG images are built from an allowlisted payload with no email, company name, or raw description.

## 4. How it works (shipped)

**Eyebrow:** How it works

**H2:** From a rough workload description to a reviewable cost plan in minutes.

**Body:** Two entry paths, one deterministic engine. Plain-English intake is optional and never required to get a result.

**CTA:** Start an analysis → `/analyze`

**Steps:**

1. **Describe it — or type the numbers yourself** — Enter provider/model, monthly requests, input/output tokens per request, task type, quality bar, repeated-prefix share, and batch-eligible share. Or paste a plain-English description and let strict structured output draft the fields. _Manual mode needs no AI key. Plain-English mode uses one bounded, budget-capped LLM call._
2. **Review every inferred field** — AI-drafted values arrive in an editable workload builder with an “Inferred” badge on each estimated field and the model's notes beside it. Fix anything that doesn't match your traffic. _Nothing is calculated until you press the button. Draft lines are kept in your browser only._
3. **Get an incremental savings plan** — See current vs. optimized monthly spend, annual savings, per-line reasoning, top-three alternatives, a lever chart, and every official source URL with its checked date. _Savings over $1,000/month unlock a Meterline conversation prompt; low-savings results say so honestly._

## 5. Five levers (shipped)

**Eyebrow:** The optimization stack

**H2:** Five levers, applied in one fixed order. No double-counting.

**Body:** Each lever is incremental: its saving is the difference between the scenario immediately before it and the scenario immediately after it. That makes every dollar traceable — and the lever contributions always add up to total savings.

| #   | Lever                    | Copy                                                                                                                                                                                                 |
| --- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01  | Eligible model downgrade | Filters the catalogue by task-specific quality tier, context limits, and your quality requirement, then picks the cheapest eligible model. If the current model is already cheapest, it stays.       |
| 02  | Prompt caching           | Applies the selected provider's published cache write and read prices only to the repeated-prefix share you enter. No write surcharge is invented, and storage fees are excluded where not modelled. |
| 03  | Batch pricing            | Uses each provider's published batch rates only on the share of requests you mark as batch-eligible. If a provider doesn't publish batch pricing we verified, the lever is skipped.                  |
| 04  | Easy-request routing     | Assumes 20% of non-frontier traffic can go to the cheapest capable small-tier model while 80% stays on the primary recommendation. Disabled entirely for frontier-only lines.                        |
| 05  | Committed capacity       | Applies a 20% discount to remaining spend — clearly labelled as an assignment assumption for Meterline, not a publicly verified offer. You can read the effect without it in the breakdown.          |

**Honest labelling callout:** “the final 20% committed-capacity lever is an assignment assumption for Meterline. It is not presented as a current public offer and can be separated from the operational savings in every result.”

## 6. Model catalogue & pricing sources (shipped)

**Eyebrow:** Model catalogue & pricing sources

**H2:** Six providers. Published prices. Real check dates.

**Body:** Every model in the engine is here with its standard USD list price per million tokens. Missing cache or batch prices are treated as unavailable, never guessed. Tiers are task-specific with judgment calls documented in the repository.

**Catalogue badge:** Catalogue `2026-12-22.1` / Checked `2026-12-22` (dynamic).

Provider cards show model name, API id, base tier, input/output price per 1M, preview badge where applicable, and an official pricing link. Footnote: “Prices exclude taxes, negotiated enterprise rates, and unmodelled fees. DeepSeek uses conservative peak rates; OpenAI uses short-context rates; Together uses standard (not US-only) serverless rates; Gemini 3.5 Flash-Lite caching is treated as unavailable because its explicit cache carries an hourly storage fee. Always confirm on the linked official page before acting.”

## 7. Privacy section (shipped)

**Eyebrow:** Privacy by construction

**H2:** Your report is public. Your identity is not.

**Body:** When you ask us to save or email a report, your email, optional company and role, and plain-English description are never copied into the public report payload. The public page is built from an allowlisted schema containing workload numbers, model recommendations, costs, assumptions, and source links only.

**Link:** Read the privacy notice → `/privacy`

**Four cards:**

- Public report payload — Allowlisted costs, models, assumptions, sources
- Open Graph & Twitter metadata — Savings totals and report title only
- Email, company, role — Stored in private lead rows only — never in report JSON
- Raw plain-English description — Sent to Google Gemini only when you use optional intake; never saved in a report

**Note:** Browser draft state stores only workload lines in localStorage — never email or company fields. Server secrets stay server-side.

## 8. FAQ (shipped)

1. **Is this an AI cost calculator?** Only the optional plain-English intake uses an LLM — to extract workload fields with strict structured output. Every price lookup, model selection, lever calculation, and total is deterministic TypeScript with exact integer money math.
2. **What happens if AI intake is unavailable?** Your description stays in the form, and the app points you to the manual workload builder, which has every field needed to calculate results. Manual entry never requires a Gemini key. Intake also enforces a per-IP rate limit and a hard $5/day LLM spend cap, failing closed when budget accounting cannot be verified.
3. **Are model tiers official rankings?** No. Base tiers reflect provider positioning and public price/lineup information; task-specific promotions are labelled judgment calls. MODEL_TIERS.md separates measured/public evidence from analyst judgment and links the sources so you can disagree.
4. **Why does the 20% committed-capacity lever look different?** Because it is an assignment assumption for Meterline, not a price we verified from a public offer. It is shown separately, labelled on every result, and excluded from any claim that operational model changes alone produce that saving.
5. **What data do you store?** If you only analyze manually without saving, your draft stays in your browser. If you save a report, the public-safe payload is stored in Supabase. If you request an email, your email and optional company, role, and spend band are stored privately and sent to Resend to deliver the link. No analytics scripts are included.

## 9. Final CTA (shipped)

**H2:** See what your workloads could cost — without handing over your email.

**Body:** Start with the sample workload, or enter your own numbers. You only share an email if you want the report saved or sent to you.

**CTA:** Open the workload analyzer → `/analyze`

## 10. Alternative headline/subhead variants (for future A/B tests — not deployed)

| Variant           | H1                                                 | Subhead                                                                                                                                                                                                                     | Hypothesis                                                                    |
| ----------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| A (shipped)       | Find the defensible savings in your LLM bill.      | Enter one or more AI workloads manually — or describe them in plain English for a reviewable AI draft. Get a transparent, deterministic cost plan from officially published list prices, with every assumption on the page. | Baseline. “Defensible” and audit trail resonate with careful engineers.       |
| B                 | Stop guessing which LLM costs can actually be cut. | Model each workload, see every lever in order, and get a savings plan you can defend — without an account or an AI key.                                                                                                     | Tests loss-aversion/pain framing against the shipped outcome framing.         |
| C                 | Your LLM bill, line by line.                       | Describe your AI workloads in plain English or type the numbers. Review every inferred field, see official prices and real check dates, and share a report that contains no email or company name.                          | Leads with transparency + privacy for teams worried about sharing spend data. |
| D (finance angle) | A cost-reduction plan your finance team can audit. | Deterministic math from official provider prices, five incremental levers, and a labelled committed-capacity assumption — no blended spreadsheets.                                                                          | Tests FinOps/consultancy audience.                                            |

CTAs to test: “Analyze my LLM spend” (shipped) vs. “Estimate my savings” vs. “Run a free cost audit”. Do not test copy that implies a guaranteed discount, live billing integration, or verified offer.

## 11. Copy rules (maintain when editing)

- Never claim a discount is a public Meterline offer; keep the 20% committed-capacity assumption labelled.
- Never claim automatic switching, live billing integration, or real-time price feeds.
- Keep “prices checked” date honest and synced to `PRICING_CHECKED_DATE`.
- Do not call tiers “official rankings” or imply benchmark equivalence for promoted mid-tier models.
- Keep “no email required to see results” true; do not gate results behind email.
- Describe plain-English intake as optional and reviewable; inferred fields must remain visible.
- Do not claim third-party analytics, tracking, or customer logos that do not exist.
- Keep the privacy claims aligned with the allowlisted public payload and actual Supabase/Resend/Google Gemini data flows.
