# Go-to-Market Plan

> **Status:** Planning document only. No campaigns, outreach, customers, or metrics exist yet. Every market size, conversion rate, and channel assumption below is an explicit hypothesis to test — not a measured result.

## 1. Product summary

Meterline LLM Cost Optimizer is a free, no-login web tool that turns a rough description of LLM API workloads into an auditable cost-reduction plan using officially published list prices and a deterministic five-lever engine. Optional plain-English intake drafts workload fields with strict structured output; users review and edit every inferred value before calculating. Sharing/saving reports is privacy-safe by construction (no email or company in public payloads).

## 2. Ideal customer profile (hypothesis)

| Segment                                                        | Trigger                                                                 | Buyer / user                                       | Pain                                                                                                                                     |
| -------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Seed–Series B startups shipping AI features                    | Monthly LLM bill crosses roughly $1k–$25k and grows faster than revenue | Founding engineer, CTO, AI/platform lead           | Cannot tell which workloads need frontier models, where caching/batch/routing would pay off, or whether a provider switch is defensible. |
| Mid-market product/engineering teams with multiple AI features | Finance asks for a cost-reduction plan before renewal/budget season     | Engineering manager, platform lead, FinOps partner | Bills are split across providers and teams; internal estimates use blended numbers and hidden assumptions.                               |
| AI consultancies / fractional CTOs                             | Need a fast, credible diagnostic artifact for clients                   | Principal consultant, fractional CTO               | Manual spreadsheet audits are slow, inconsistent, and hard to defend line by line.                                                       |

**Primary wedge:** teams spending **more than $1,000/month** on LLM APIs, where even a 20–40% operational saving is meaningful and where the product's high-savings CTA routes to a Meterline committed-capacity conversation.

## 3. Positioning

- **Category:** LLM cost observability/optimization — specifically a _pre-invoice workload modeller_, not a live billing dashboard.
- **One-liner:** “Find the defensible savings in your LLM bill — with every assumption on the page.”
- **Differentiators:**
  1. Deterministic, exact-math engine; no LLM is used in any cost calculation.
  2. Sequential five-lever attribution that telescopes exactly — no double-counting between downgrade, caching, batch, routing, and committed capacity.
  3. Official pricing sources with real checked dates; missing prices are treated as unavailable rather than guessed.
  4. Task-specific tiers with judgment calls explicitly separated from evidence.
  5. Privacy-safe public reports and no-login manual mode.
- **What it is not:** not a live billing integration, not a benchmark leaderboard, not an automated switch/router, and not a claim that list-price estimates equal a vendor quote.

## 4. Messaging by persona

| Persona                  | Lead message                                                                   | Proof point to show                                                                     | Objection to pre-empt                                                                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Founding engineer        | “See where your LLM bill can defensibly drop before you renegotiate anything.” | Per-line reasons, top-three alternatives, lever chart summing exactly to total savings. | “Will this recommend a worse model?” → Quality requirement controls eligibility; `must_stay_frontier` restricts to flagship; inspect alternatives and run your own evals. |
| FinOps / finance partner | “Replace blended-spreadsheet estimates with an audit trail.”                   | Official source URLs + checked dates; labelled 20% committed-capacity assumption.       | “Is the 20% discount real?” → Labelled as an assignment assumption, separable from operational levers.                                                                    |
| Consultancy              | “A credible diagnostic you can complete with a client in 10 minutes.”          | No login, sample workload, shareable privacy-safe public report.                        | “Will client data leak?” → Public payload allowlist; email/company excluded from report, metadata, and OG image.                                                          |

## 5. Channels and tactics (hypotheses)

1. **Launch posts / communities (owned):** Show HN, r/LocalLLaMA (open-weight angle), r/ExperiencedDevs or r/startups (where allowed), X/Twitter thread with the no-double-counting proof and a real screenshot. Message: free tool, no login, transparent math. Goal: collect feedback and real usage, not just upvotes.
2. **Technical content (SEO + credibility):**
   - “Five LLM cost levers, applied in order so they don’t double-count”
   - “Prompt caching math by provider: where published prices disagree with assumptions”
   - “How we cap optional LLM spend at $5/day with atomic Postgres reservations”
   - “Why public LLM cost reports should be allowlisted, not scrubbed”
     Each post links to `ARCHITECTURE.md`/`PRICING_SOURCES.md` concepts and the live tool.
3. **Founder/engineer communities:** direct, non-spammy participation in AI engineering Slacks/Discords and newsletters where cost optimization comes up; offer the artifact, not a pitch.
4. **Partnerships with consultancies:** give fractional CTOs/consultancies the tool as a free diagnostic; the saved public report carries a “Run your own analysis” CTA.
5. **High-intent CTA path:** on reports where modelled savings exceed $1,000/month, show the Meterline capacity-review CTA. When `NEXT_PUBLIC_METERLINE_CTA_URL` is unset it scrolls to the save/email panel so the user can keep the report; when set, it points to the operator's booking/destination. Measure click-through only after analytics instrumentation exists (see `METRICS.md`; none is installed today).
6. **Email capture (optional):** users can request a link to their saved public report. Email is optional and not required to see results. Use the list only for report delivery and (with consent as required by law) occasional cost-optimization notes; do not bundle consent.

## 6. Launch sequence (proposed)

| Phase                     | Timing            | Actions                                                                                                                                                                                             | Exit criteria (self-defined)                                                    |
| ------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 0. Candidate verification | Before any launch | Deployment, Supabase migration, Gemini intake, Resend owner delivery, and smoke tests are done; still run Lighthouse, record demo video, verify CI, and complete three real customer conversations. | All external flows smoke-tested; README/demo accurate; no fabricated claims.    |
| 1. Soft launch            | Week 1            | Share with 10–15 friendly engineers/operators; ask each to run the sample and one real workload; fix top usability/schema issues.                                                                   | At least 5 completed real analyses and qualitative feedback notes.              |
| 2. Public launch          | Week 2            | Publish technical posts + Show HN/community posts; include demo video and verified deployment link.                                                                                                 | Stable 5xx/4xx monitoring, budget cap holding, no privacy incidents.            |
| 3. Conversion learning    | Weeks 3–6         | Interview teams who hit high-savings CTA; test CTA copy/destination; test email capture value proposition.                                                                                          | Documented funnel numbers and at least one validated high-savings conversation. |

## 7. Pricing and monetization (assumption)

- **Free tool:** calculation, results, and privacy-safe public report link.
- **Optional Meterline conversation:** for high-savings users, positioned as a capacity-planning discussion around the 20% committed-capacity assumption. No prices, guarantees, or contract terms are defined in this repository; do not advertise an offer until Meterline confirms commercial terms.
- **Future options to validate (not built):** paid white-label reports for consultancies, monitoring/alerts on price changes, team workspaces. Out of MVP scope.

## 8. Launch assets checklist

- [x] Live local-build screenshots (`docs/screenshots/`)
- [x] Landing page copy and variants (`LANDING_COPY.md`)
- [x] Deployed URL and verified production smoke-tests (`https://credex-llm-cost-optimizer-drab.vercel.app`; smoke-tested 2026-12-22)
- [x] GitHub Actions CI run verified on GitHub (run `51263546028`, 2026-12-23)
- [ ] Verified Resend custom domain for arbitrary-recipient email delivery
- [ ] Demo video (placeholder in README)
- [ ] Three real customer conversation notes (`CUSTOMER_CONVERSATIONS.md`)
- [ ] Verified Lighthouse scores (`METRICS.md`)
- [ ] Final pricing re-check immediately before launch (`PRICING_SOURCES.md`)

## 9. Risks and guardrails

- **Pricing/model churn:** catalogue is point-in-time; warn users and show checked dates. Re-check before launch and periodically.
- **Over-claiming savings:** keep the 20% committed-capacity assumption visibly labelled; show low-savings messages honestly; never present estimates as quotes.
- **Model quality risk:** tiers are judgment-assisted; encourage user evaluation and make `must_stay_frontier` restrictive.
- **Privacy/trust:** never add third-party analytics without updating the privacy notice; keep public payload allowlisted and noindex.
- **LLM cost/abuse:** keep the hard daily cap, per-IP limits, and fail-closed behaviour; monitor budget exhaustion rate.
- **Spam lead submissions:** lead endpoint is rate-limited per IP; emails are transactional only; no marketing without consent.
- **Regulatory:** privacy notice is a template; obtain appropriate review and add operator identity/contact/retention before public launch. Respect anti-spam law for any email.

## 10. What success looks like (to be measured, not claimed)

- Users can go from landing page to an auditable result without an account or AI key.
- High-savings reports lead to real conversations (tracked after instrumentation).
- Reports are shared without leaking identity.
- Optional AI intake stays within the `$5/day` cap and never blocks manual use when unavailable.
