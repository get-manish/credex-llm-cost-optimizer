# Pricing Sources

- **Catalogue version:** `2026-12-22.1`
- **All prices checked:** `2026-12-22` (the date the official provider pages listed below were checked during implementation)
- **Currency:** USD, standard list prices per 1,000,000 tokens unless noted
- **Code of record:** `domain/pricing/catalogue.ts`

> Prices change. Every result in the app displays the checked date and links to the official page for each model used. Confirm the live official page and your own contract/region/usage tier before acting. This catalogue is a point-in-time snapshot, not a live price feed or a quote.

## Official source pages

| Provider      | Pricing page                                             | Model / docs page                                                | Extra docs                                                                                                                                   | Checked    |
| ------------- | -------------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| OpenAI        | https://developers.openai.com/api/docs/pricing           | https://developers.openai.com/api/docs/models                    | —                                                                                                                                            | 2026-12-22 |
| Anthropic     | https://platform.claude.com/docs/en/about-claude/pricing | https://platform.claude.com/docs/en/about-claude/models/overview | —                                                                                                                                            | 2026-12-22 |
| Google Gemini | https://ai.google.dev/gemini-api/docs/pricing            | https://ai.google.dev/gemini-api/docs/models                     | —                                                                                                                                            | 2026-12-22 |
| Mistral       | https://docs.mistral.ai/inference/pricing                | https://docs.mistral.ai/models                                   | Caching: https://docs.mistral.ai/inference/conversations/advanced/prompt-caching · Batch: https://docs.mistral.ai/inference/batch-processing | 2026-12-22 |
| DeepSeek      | https://api-docs.deepseek.com/quick_start/pricing        | https://api-docs.deepseek.com/                                   | —                                                                                                                                            | 2026-12-22 |
| Together AI   | https://www.together.ai/pricing                          | https://docs.together.ai/docs/serverless-models                  | —                                                                                                                                            | 2026-12-22 |

Public leaderboard consulted for tier cross-checks (not a price source): https://artificialanalysis.ai/leaderboards/models.

## Model price table (19 models)

`Cache` columns are cache read / cache write per 1M tokens. "No write fee published" means the provider documents cached input pricing without a separate cache-write surcharge and the engine charges the read rate on cached prefix tokens. "Not modelled" means the engine treats caching as unavailable for that model and claims no caching saving.

### OpenAI — short-context standard rates (≤ 272k input tokens)

Official pricing: https://developers.openai.com/api/docs/pricing · Models: https://developers.openai.com/api/docs/models · Checked 2026-12-22

| Model (api id)                  | Base tier | Input | Output | Cache read | Cache write | Batch input / output / cached read | Effective context |
| ------------------------------- | --------- | ----: | -----: | ---------: | ----------: | ---------------------------------- | ----------------: |
| GPT-6.3 Astra (`gpt-6.3-astra`) | Flagship  | $8.00 | $40.00 |      $0.40 |      $10.00 | $4.00 / $20.00 / $0.20             |           272,000 |
| GPT-6.2 Sol (`gpt-6.2-sol`)     | Mid       | $2.00 | $10.00 |      $0.10 |       $2.50 | $1.00 / $5.00 / $0.05              |           272,000 |
| GPT-6 Luna (`gpt-6-luna`)       | Small     | $0.10 |  $0.50 |      $0.01 |      $0.125 | $0.05 / $0.25 / $0.005             |           272,000 |

Notes:

- Standard short-context rates apply up to 272k input tokens; higher long-context rates are **not** modelled, so long prompts above 272k tokens are rejected by the context check for these models.
- Batch rates are the published Batch API rates (50% of standard).
- Cache write is the 30-minute cache write rate; cached reads use the published read rate.

### Anthropic

Official pricing: https://platform.claude.com/docs/en/about-claude/pricing · Models: https://platform.claude.com/docs/en/about-claude/models/overview · Checked 2026-12-22

| Model (api id)                          | Base tier | Input | Output | Cache read | Cache write (5-min) | Batch input / output | Effective context |
| --------------------------------------- | --------- | ----: | -----: | ---------: | ------------------: | -------------------- | ----------------: |
| Claude Opus 5.6 (`claude-opus-5.6`)     | Flagship  | $4.00 | $20.00 |      $0.20 |               $5.00 | $2.00 / $10.00       |         1,000,000 |
| Claude Sonnet 5.6 (`claude-sonnet-5.6`) | Mid       | $2.00 | $10.00 |      $0.10 |               $2.50 | $1.00 / $5.00        |         1,000,000 |
| Claude Haiku 5.5 (`claude-haiku-5.5`)   | Small     | $0.10 |  $0.50 |      $0.01 |              $0.125 | $0.05 / $0.25        |           100,000 |

Notes:

- Anthropic publishes 5-minute and 1-hour cache write prices; the engine uses the 5-minute write price. No 1-hour write price or batch cached-input rate is assumed.
- Batch cached-input rates were not listed on the checked page, so the engine **does not** assume a cached batch rate; the batch share's prefix tokens pay the batch standard input price.
- Haiku 5.5 pricing applies to prompts up to 100k input tokens on the checked page; 100k is used as the effective pricing context limit.

### Google Gemini

Official pricing: https://ai.google.dev/gemini-api/docs/pricing · Models: https://ai.google.dev/gemini-api/docs/models · Checked 2026-12-22

| Model (api id)                                  | Base tier | Input | Output | Cache                                                                                         | Batch input / output / cached read | Effective context |
| ----------------------------------------------- | --------- | ----: | -----: | --------------------------------------------------------------------------------------------- | ---------------------------------- | ----------------: |
| Gemini 4 Carbon (`gemini-4-carbon`)             | Flagship  | $4.00 | $20.00 | Implicit cache read $0.20; no write fee published                                             | $2.00 / $10.00 / $0.10             |         1,048,576 |
| Gemini 4 Neon (`gemini-4-neon`)                 | Mid       | $3.00 | $15.00 | Implicit cache read $0.15; no write fee published                                             | $1.50 / $7.50 / $0.075             |         1,048,576 |
| Gemini 4 Helium (`gemini-4-helium`)             | Mid       | $1.50 |  $7.50 | Implicit cache read $0.075; no write fee published                                            | $0.75 / $3.75 / $0.0375            |         1,048,576 |
| Gemini 3.5 Flash-Lite (`gemini-3.5-flash-lite`) | Small     | $0.30 |  $2.50 | **Not modelled** — explicit cache $0.03/M + $1.00/M-tokens/hour storage fee; duration unknown | $0.15 / $1.25                      |         1,048,576 |

Notes:

- Gemini 4 models support implicit caching at the listed read price; no write surcharge is documented and none is assumed.
- Gemini 3.5 Flash-Lite explicit caching carries an hourly storage fee, so savings depend on cache lifetime and request rate. To avoid inventing assumptions, the engine treats caching as unavailable for this model.
- Google's official page states upcoming caching/pricing changes for **January 12, 2027**. The UI and results warn about this. Re-check and update the catalogue before that date.
- Model-specific pages: `https://ai.google.dev/gemini-api/docs/models/gemini-4-carbon`, `.../gemini-4-neon`, `.../gemini-4-helium`, `.../gemini-3.5-flash-lite`.

### Mistral

Official pricing: https://docs.mistral.ai/inference/pricing · Models: https://docs.mistral.ai/models · Caching: https://docs.mistral.ai/inference/conversations/advanced/prompt-caching · Batch: https://docs.mistral.ai/inference/batch-processing · Checked 2026-12-22

| Model (api id)                                         | Base tier |  Input | Output |                                                     Cache read |            Cache write | Batch input / output | Effective context |
| ------------------------------------------------------ | --------- | -----: | -----: | -------------------------------------------------------------: | ---------------------: | -------------------- | ----------------: |
| Mistral Large 4 (`mistral-large-4-0`)                  | Flagship  |  $0.70 |  $2.10 |                                                          $0.07 | No write fee published | $0.35 / $1.05        |         1,000,000 |
| Mistral Small 4 (`mistral-small-4-0-26-03`)            | Mid       |  $0.15 |  $0.60 | **Not modelled** — no cached-input price listed for this model |                      — | $0.075 / $0.30       |           262,144 |
| Mistral 5 Nano (`mistral-5-nano`) — **Public Preview** | Small     | $0.105 |  $0.30 |                                                        $0.0125 | No write fee published | $0.0525 / $0.15      |         1,000,000 |

Notes:

- Mistral documents a 50% batch discount; no separate batch cache rate is documented, so the batch share's cached prefix is charged standard batch input rather than an assumed cached rate.
- Mistral Small 4 has no cached-input price on the checked page, so caching is unavailable for it.
- Mistral 5 Nano is marked **Public Preview** on its model page; the UI displays this availability note and the engine emits a warning when it is recommended. Model URLs: `https://docs.mistral.ai/models/mistral-large-4-0`, `https://docs.mistral.ai/models/mistral-small-4-0-26-03`, `https://docs.mistral.ai/models/mistral-5-nano`.

### DeepSeek

Official pricing and docs: https://api-docs.deepseek.com/quick_start/pricing · Docs root: https://api-docs.deepseek.com/ · Checked 2026-12-22

| Model (api id)                         | Base tier | Input (peak) | Output (peak) | Cache hit (peak) | Cache write                              | Batch                        | Effective context |
| -------------------------------------- | --------- | -----------: | ------------: | ---------------: | ---------------------------------------- | ---------------------------- | ----------------: |
| DeepSeek V4 Pro (`deepseek-v4-pro`)    | Flagship  |        $1.32 |         $3.96 |           $0.044 | No write fee published (automatic cache) | No batch discount identified |         1,000,000 |
| DeepSeek V4.1 Flash (`deepseek-flash`) | Small     |        $0.30 |         $1.20 |           $0.006 | No write fee published (automatic cache) | No batch discount identified |         1,000,000 |

Notes:

- DeepSeek publishes peak and off-peak rates; off-peak is 50% lower. The engine conservatively uses **peak** rates and does not assume off-peak timing.
- The official page identifies the Flash model as `DeepSeek-V4.1-Flash-1214`; the catalogue api id is `deepseek-flash`.
- No batch discount was identified on the checked page, so batch is unavailable for DeepSeek models.
- Max output noted as 384K; context 1M tokens.

### Together AI — hosted open-weight models

Official pricing: https://www.together.ai/pricing · Serverless models: https://docs.together.ai/docs/serverless-models · Checked 2026-12-22

| Model (api id)                                      | Base tier | Input | Output | Cache read | Cache write                              | Batch                      | Effective context |
| --------------------------------------------------- | --------- | ----: | -----: | ---------: | ---------------------------------------- | -------------------------- | ----------------: |
| GLM-5.3 (`zai-org/GLM-5.3`)                         | Flagship  | $1.26 |  $3.96 |     $0.234 | No write fee published (automatic cache) | No batch discount verified |         1,048,575 |
| MiniMax M3.1 Flash (`MiniMaxAI/MiniMax-M3.1-Flash`) | Mid       | $0.15 |  $0.60 |     $0.015 | No write fee published (automatic cache) | No batch discount verified |         1,048,576 |
| GLM-5.3 Flash (`zai-org/GLM-5.3-Flash`)             | Small     | $0.15 |  $0.50 |      $0.03 | No write fee published (automatic cache) | No batch discount verified |         1,048,575 |

Notes:

- Together's standard serverless rates are used. US-only geo-pinned inference costs 25% more and is **not** assumed.
- No Together batch discount was verified, so batch is unavailable for Together models.
- The Artificial Analysis model page for GLM-5.3 notes deprecation in favour of GLM-5.4 (`https://artificialanalysis.ai/models/glm-5-3`). The model remains in the catalogue at the checked Together price, but availability should be re-checked before relying on a switch. (Public analysis URLs for the other open-weight models: `https://artificialanalysis.ai/models/minimax-m3-1-flash`, `https://artificialanalysis.ai/leaderboards/models`.)

## How prices are used in the engine

- **Baseline:** monthly input tokens × input rate + monthly output tokens × output rate.
- **Caching:** only repeated-prefix input tokens; uses published read/write prices. With a published write price, the cache-write share (default 10% of the prefix) is charged the write price and the rest the read price. Without a published write price, the full prefix is charged the read price. Non-prefix input stays at standard input.
- **Batch:** only the user-entered batch-eligible share, using published batch rates. If a provider publishes batch input/output but no batch cached rate, cached prefix tokens in the batch share use the batch standard input rate.
- **Missing data:** if a provider does not publish a required cache/batch price, that lever is unavailable for that model. The engine never substitutes a guess.
- **Context:** each model has an `effectiveContextTokens` value used to check `inputTokensPerRequest + outputTokensPerRequest`; tokens above the modelled short-context pricing tier are rejected rather than priced at an unmodelled rate.

## Re-checking and updating prices

1. Open each official pricing page above and confirm the model id, standard input/output, cache read/write, batch rates, context limit, and availability status.
2. Update `domain/pricing/catalogue.ts` (`pricing`, `pricingNotes`, `effectiveContextTokens`, `availabilityNote`) and bump `PRICING_VERSION`; update `PRICING_CHECKED_DATE` only to the actual date checked.
3. Update this file and rerun `npm test` (the engine/catalogue tests assert totals on fixtures and provider coverage; review the displayed results for the sample workload).
4. Never update the checked date without actually re-checking the pages, and never backdate.

## What was not verified live

The pricing pages above were checked on 2026-12-22 during research for this implementation. The app does not claim to verify your account's negotiated rates, region, usage tier, taxes, or future price changes. The Google Gemini API was exercised live for intake smoke tests, but provider billing statements were not audited.
