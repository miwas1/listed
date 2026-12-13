# Listed | Implementation plan

**Analytics, Data & Media · Solana × CoinGecko · December 2026**  
Build a repeatable research tool for a crypto journalist, a project analyst and a curious reader. All numerical examples in this plan and the supplied tests are synthetic. Public findings must come from completed, validated requests.

## 00 • Product and agent instructions

**The reader's question.** When a Solana token appears on CoinGecko, has the buying rush already happened? Which addresses buy again the following day?

**Deliverable.** A public web application that generates a dated study, lets a reader inspect individual mints, challenge the sample, compare against peers and export a shareable result. A reader should learn one real finding within 15 seconds and be able to audit it within three clicks. The product should still be useful when the study finds no consistent change.

**The first experience.** Show a single editorial headline computed from eligible events. For instance, “Buying activity rose for {higher} of {n} tokens during the day after activation.” Show the date, full denominator, inclusion rule and link to inspect. Just below, show where the actual activation falls on a token's chart and compare the before and after counts. The next action is “Try another token” or “Challenge this finding”. A text-only article cannot reproduce this interaction.

**Agent workflow.** The complete Markdown is the master spec. The ZIP also contains one short file per numbered step, a tested reference engine, SQL schema, fake responses and a progress log. Start with 01. Complete tickets in order unless the dependency line allows otherwise. Before editing, read START_HERE.md, STATUS.md, the current step and relevant tests. Write the next failing test, implement, run the stated check and update STATUS.md with filenames, exact command and output. Continue to the next step. For a blocked live call, keep progressing through independent work with labeled synthetic fixtures and record the specific outstanding probe. Never silently change an analytical rule to improve the outcome.

| Build milestone | Steps | Demonstrable output |
|---|---|---|
| Data proof | 01–04 | Live feed coverage report and exact mint mapping |
| Research engine | 05–07 | Reproducible window counts, cohort statistics and comparisons |
| Product | 08–09 | Public API, interactive study, evidence and weekly card |
| Quality and delivery | 10–12 | Audited release, clean installation and submission material |

**Boundary.** No private keys, trade recommendations, user wallet connection, arbitrary web scraping or predictive score. The blockchain data and transaction evidence are the Solana integration. A memo hash is optional only after the analytical product works. Keep Listed independent of the trading entry.

## 01 • Run the first data check

**Start here.** Use the extracted project root. The supplied Python code has no third-party dependencies. It is a reference implementation for the calculation layer and a bounded API probe. The production collector, API, UI and deployment are work items below. The live probe reads the process environment or prompts in the terminal. It does not automatically read a .env file.

```bash
python -m unittest discover -v
python -m engine.probe
python -m engine.probe --live
python -m engine.probe --live --id COIN_ID_FROM_CURRENT_FEED
```

Run the last line only after substituting a real ID. Use a secure local terminal or injected secret named `COINGECKO_API_KEY`. Each live run uses up to 26 CoinGecko requests. It selects the most recently activated Solana candidate with 48 hours of elapsed follow-up plus a buffer. It attempts three separate windows at eight pages each. Output is for technical feasibility. A page cap is common on busy assets. Do not report this diagnostic as the full study.

1. Inspect the count of recent events and mints. Check one in-progress listing through the application code, one fully mature token and one token with sparse history. Check the hour before and after activation in a chart. Keep the real data private and record only status, page counts and schema observations in the development report.
2. Check that `to_token_address` is the asset received on sample buys, that `tx_from_address` is populated, that distinct legs have distinct IDs, and that signatures resolve on the correct Solana network. Compare a representative buy with the transaction details. Check for aggregator addresses and round trips.
3. Run the fully paginated collector before selecting the public claim. If buyers cannot be verified, keep the working data-coverage explorer and generate a narrower study using asset-specific pool candles with explicit coverage labels. The buying-address research remains unfinished until its data is verified. If activation and launch coincide for much of the feed, give that group a separate descriptive view.

**Pass.** Tests run offline. Live access either returns a documented status for a real event or reports a concrete provider issue. Save no credentials. The previous standalone listed_check.py is optional background. This package can be used independently.

## 02 • Establish the application and persistence

**Depends on 01.** Build the application around the supplied Python code. The repository is one entry. Keep it independently runnable. The second project must have its own demo, repository, UI and results. The following are engineering defaults. They can be adapted to an existing workspace without changing the research rules.

**Stack.** Python 3.12, FastAPI with Pydantic v2, HTTPX, Uvicorn, SQLite on one persistent local volume, React + TypeScript + Vite, ECharts using the SVG renderer, Playwright. Use the Python standard library for the calculation code. Choose a supported Node LTS and compatible versions, lock the builds and prove them with a clean installation. Use the same origin for API and site. No wallet credentials, trading execution, accounts or LLM calls in the critical path.

| Path | Ownership |
|---|---|
| `engine/feed.py`, `engine/probe.py` | Supplied bounded smoke check. Keep runnable with just Python. |
| `engine/listed.py` | Supplied pure reference logic. Extend behind tests. Keep business calculations out of React. |
| `db/schema.sql` | Supplied idempotent starting schema. Use migrations for changes. |
| `app/config.py`, `db.py`, `cli.py` | Typed settings, connection factory, schema version and repeatable commands. |
| `app/providers/cg.py`, `solana.py` | Auth, validation, pagination, retries, clocks and access accounting. |
| `app/jobs.py`, `worker.py`, `publish.py` | One serial collector, durable jobs, publication and expiry. |
| `app/service.py`, `models.py`, `main.py` | API projections, Pydantic response types, static files and SPA fallback. |
| `web/src/{pages,components,api,styles}` | Routes, reusable components, typed API client and responsive design. |
| `tests/`, `tests/fixtures/`, `web/e2e/` | Existing unit tests, synthetic network adapters, API contracts and browser tests. |
| `var/` | Local private data only. Exclude from Git and Docker build context. |

**Bootstrap from the extracted root.** The first two commands work now. The remaining commands describe what to implement. With PowerShell use `py -3.12` if needed.

```bash
python -m unittest discover -v
python -m engine.probe
python -m venv .venv
# Activate the virtual environment in this terminal.
python -m pip install fastapi "pydantic>=2,<3" pydantic-settings httpx "uvicorn[standard]" pytest
python -m pip freeze > requirements.lock
npm create vite@latest web -- --template react-ts
cd web
npm install
npm install echarts react-router-dom
npm install --save-dev @playwright/test
npx playwright install chromium
cd ..
```

Create `app/__init__.py`. Support `python -m app.cli init`, `seed`, `collect --once`, `publish`, `verify` and `purge-expired`. Use `argparse` subcommands. Read the root .env in the application. Expose only public flags to the browser. Keep the live database separate from the fixture database. Refuse a live start with a missing production secret. In development, bind FastAPI to 8000, Vite to a free local port with `/api` proxied to FastAPI. In the final container use the host port 8000.

**Persistence.** Execute db/schema.sql with `executescript` once at init. On every connection set foreign keys ON and busy_timeout to 5000. Use WAL on local disk, never a shared network filesystem. All times in the DB are UTC integer Unix seconds. Decimal fields are canonical finite decimal strings. Keep JSON valid and free of nonfinite numbers. Never convert a token price to an SQLite REAL. Jobs and observations stay private. Published responses are a strict allowlist.

Implement `enqueue(kind, args, due)` with a unique dedup key from job type, canonical parameters, code version and refresh period. The worker uses a short `BEGIN IMMEDIATE` transaction to lease one due job for 120s. Renew every 30s, reclaim expired leases, and release the database lock before HTTP. A crashed refresh must leave the last valid publication readable until expiry. Build a new immutable publication and commit only after validation. Keep the publication ID, algorithm version, compact parameters, completion time and expiry in every response. Serve by ID to prevent mixing two runs. Use UUIDs for public IDs and input validation.

**Worker loop.** On startup run schema checks. Every 10 seconds reclaim stale leases, enqueue tasks for the current time bucket, claim one job, and dispatch by a fixed registry. Heartbeat even when idle. Mark success only after result persistence. For temporary provider failure store a sanitized reason and the next due time. On permanent failure preserve all other tasks. On invalid input quarantine the item and attach an exclusion reason. Every 15 minutes purge expired entries and build a replacement publication when any input has changed. Revalidation starts ahead of expiration. Do not extend the TTL of an old record simply because the newest fetch failed. Validate all public data through a separate output model. A scheduled collection runs through exactly the same code as a manual one.

**Exit check.** From a clean folder run init twice. Each yields schema version 1. Insert a duplicate job twice and claim it once. Kill the worker mid-job, reclaim the lease and confirm no duplicate measurements. `GET /api/v1/health` returns 200 with mode, version and worker status, with no keys or filesystem paths. Seed mode completes without an internet connection.

## 03 • Build the production collector

**Depends on 02.** Extend the probe's request contract. Use `https://pro-api.coingecko.com/api/v3` with the `x-cg-pro-api-key` header. Keep TLS on, redirects off and endpoints allowlisted. Keep the API key and credential-bearing RPC URLs out of browser bundles, error bodies, tracing, logs and screenshots. Only the worker can call providers. Treat token metadata as untrusted text. Limit metadata length, render text safely and avoid arbitrary remote images.

1. Implement one transport per provider. Set 5s connection and 30s read timeouts. Reserve each attempt in `usage` before sending. Pace CoinGecko at 100 requests/minute and cap at 6,000 attempts per UTC day per project initially. These are suggested local limits. Check account-wide usage, including other clients, before raising either value. A common credential across deployments consumes the same allowance. Use the actual remaining credit allowance from your dashboard as an additional hard limit. Do not request duplicate keys to bypass limits.
2. Parse numeric JSON directly into Decimal where needed. Validate required fields and ignore unrelated additions. Handle 401/403 as access failures. For 429 honor Retry-After, pause the queue and retry with a cap. For transient network errors or 5xx retry up to three times after 1, 2 and 4 seconds plus jitter. Record failed attempts. For 400/404/422 log a sanitized reason and review the request. Never interpret an error response as an empty market.
3. Use half-open windows `[lo,hi)` in UTC. For the inclusive trades API send `from=lo&to=hi-1&per_page=300&include_anomalous=false`. Use integer seconds, limit an interval to 30 days, and leave a 15-minute buffer after the window closes for indexing. This buffer is a project assumption. Verify received timestamps. Do not mix milliseconds and seconds.
4. Only the exact resource, address, bounds and variant may share a capture. Include network, token orientation, anomaly policy and schema version in the variant. Start without a cursor. Repeat every parameter and pass `meta.next_cursor` unchanged via the client's query encoder. Only explicit null ends pagination. A missing field, invalid cursor, recurring cursor, empty page with recurring continuation, page cap or conflict prevents a complete status. Never infer the end from fewer than 300 rows.
5. Store one leg per `(capture_id, data.id)`. Preserve distinct legs sharing a transaction signature. Hash a canonical tuple of the normalized fields for duplicate detection within the active capture. An identical duplicate is safe to skip. A conflicting duplicate quarantines the capture. Validate each row's UTC time is inside the requested interval. Validate mints and pool identities exactly. Use the exact network prefix when decoding relationship IDs. Never lowercase base58 addresses.
6. Commit normalized rows, page count, request cursor digest and next cursor in one transaction. On a crash resume from that cursor. A rejected or expired cursor requires a fresh capture starting from page one. Never combine pages across attempts. The current capture is consumable only after the terminal page. Record empty separately. Stop and requeue a capped request with a higher permitted limit or split into contiguous subwindows. Combine only after every piece finishes and agrees.
7. Keep raw bodies in memory. Use encrypted local storage for the private working cache, refresh or expire within 24 hours and expire a publication at the earliest expiry of any contributing input. Do not commit live data, provide a raw data mirror or expose a generic proxy. Use hand-written synthetic fixtures for offline tests. Operate within the actual plan and event terms. Check access before extending past the event, disable live mode on expiry, and implement removal of stored provider data on termination as specified by the terms. Separate secrets from backups.
8. Use a mainnet Solana RPC URL configured server-side. Send JSON-RPC 2.0 POSTs with unique request IDs, inspect both HTTP and JSON errors and use finalized commitment. Cache a lookup by signature. Use `getTransaction` with `encoding=json` and `maxSupportedTransactionVersion=0` initially. Handle unsupported versions explicitly, increasing to 1 only where supported. Validate signature and `meta.err == null`. Null results, unavailable history or rate limits remain unverified. Do not conflate estimated block time with exact execution time.

**Exit check.** Mock two pages in descending time order with a repeated boundary leg. Restart between them. Match a single uninterrupted run byte for byte on the normalized result. Fail tests for missing metadata, looping cursors, credential leakage, contradictory duplicate IDs and a timestamp at hi. Prove the usage cap prevents the next request. A browser refresh must cause zero provider requests.

## 04 • Build the listing register

**Depends on 03.** Add `app/activations.py`, `app/windows.py` and `config/categories.csv`. In this document “activation” means the Unix second returned by CoinGecko. It is distinct from the Solana mint creation time, a token launch, an exchange listing and a person's first exposure. Keep timestamps in UTC throughout.

| Request, relative to /api/v3 | Read | Decision |
|---|---|---|
| `GET /coins/list/new` | Array of id, name, symbol, activated_at | Rolling 200 for all networks. Save the current snapshot membership. Poll every 30 minutes. |
| `GET /coins/list?include_platform=true` | id and platforms.solana | Refresh every 6 hours and once for new unmatched IDs. Join by exact id. |
| `GET /coins/{id}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false` | platforms, categories, identity metadata | Only when classification or identity needs review. URL-encode id. |
| `GET /onchain/networks/solana/tokens/{mint}/pools?include=base_token,quote_token,dex&page=1` | data[].attributes.address, pool_created_at, relationships and included | Context for observed pool age and transitions. Today's top-pool ranking cannot supply historical market share. |
| `GET /onchain/networks/solana/tokens/{mint}/trades/range` | data[].id, attributes, meta.next_cursor | Primary buyer and volume measurements across reported pools. Apply step 03. |
| `GET /onchain/networks/solana/tokens/{mint}/ohlcv/hour` | data.attributes.ohlcv_list | Diagnostic price history of the selected pool. See 05. |
| `GET /onchain/networks/solana/tokens/{mint}/holders_chart?days=30` | data.attributes.token_holders_list | Optional beta daily series, stored as actual timestamp/count pairs. |

**Event identity and selection**

1. Create one event for each (coin ID, activated_at) with a stable opaque id. Record current list membership using `capture(resource='inventory')` and `observation(ts=fetch_second,value_json={event_ids:[...]})`. Maintain first_seen and last_seen. Do not refresh an old result's membership in place. Default study universe is the current rolling list at the run timestamp. State its actual earliest and latest dates. Never imply that it covers every historical listing.
2. Keep non-Solana, unmapped and conflicting rows in the funnel. Validate a Solana mint by base58 decoding to exactly 32 bytes and confirming its token identity when available. `getAccountInfo` with jsonParsed on mainnet may validate a current mint. A missing account today is not proof of a missing historical token. Quarantine conflicts. Record known other platforms. Never match by name or symbol. Group ticker collisions visually and show both full mint copy controls.
3. If several event rows refer to one mint, preserve all in the register. Canonicalize the earliest observed eligible activation within that snapshot by (t0, coin ID). Flag later duplicates and identity changes for review. Keep t0-correction history in the private working window. If an ID maps to a different mint, exclude the ambiguity pending verification.
4. Use versioned categories `community`, `protocol`, `stable`, `lending_receipt`, `tokenized_asset`, `wrapped` and `unknown`. Build an explicit category map from observed provider labels and reviewed overrides keyed by mint. Store source note, category, issuer if known, reviewer and revision. Never infer identity from symbol alone. Unknown stays visible in a separate tab. Primary study includes community and protocol by default, with tagged assets and multi-chain coins available for a separate sensitivity view. Keep a reason and count for every exclusion.
5. Set a fixed `as_of` for the entire run. Derive eligibility from it, never from a moving wall clock mid-run. Enqueue before, day one and day two independently as they mature. Round-robin mints to avoid spending all credits on one popular asset. Prefer complete primary pairs before later windows and controls. Set 40 pages per 24h slice initially. Above that, retry in six-hour slices with a maximum of 160 total pages per window per collection pass, subject to the global budget. Surface the count and pre-event activity of capped assets. No claim of full coverage from pagination alone.
6. Keep each window's distinct pseudonymous senders within the private cache. Compute HMAC-SHA256 of the exact sender with a project-only random secret of at least 32 bytes, generated once outside Git. Use the same secret across windows. Never put that digest in downloads. Preserve both buy and sell legs. For supplementary data store the normalized observation timestamp and value under its own capture. If combining time slices, keep their capture IDs in event_window.summary and expire on the earliest input expiry. If rotated, invalidate dependent windows and recompute together. Convert HMAC tags back to the kernel's `tx_from_address` input field internally. No raw wallet inventory is needed.

**Scheduling.** Re-enqueue eligible missing windows when a discovery sweep finishes. Prioritize A and B, then C, then the price and timing overlays, controls and longer follow-up. Every six hours revisit incomplete windows whose cause has cleared and refresh older inputs before expiry. Do not rerun an entire pilot on each poll. Publish incremental updates with the exact completeness funnel visible.

**Output.** A register view and a job summary with numbers for recent rows, Solana mappings, unique mints, classified primary candidates, mature pairs, complete pairs and available follow-up. Include a separate unmatched reason breakdown. The funnel must reconcile at every level. Test two different Solana mints with the same ticker, a duplicate mint, a missing mapping, and a not-yet-mature activation.

## 05 • Implement event-time calculations

**Depends on 04.** Use `engine/listed.py`. All day lengths are 86,400 seconds. A start is inclusive and an end exclusive. Keep the exact event second, including when it falls inside a clock hour.

| Label | Interval relative to T | Use |
|---|---|---|
| A | [−24h, 0) | Prior buying addresses |
| B | [0, +24h) | First-day buying addresses |
| C | [+24h, +48h) | Second-day buying addresses |
| D7, D14 | [+6d, +7d), [+13d, +14d) | Return on that specific day, optional, each with its own denominator |

**Window eligibility.** A window is pending until its end plus 900 seconds. A cutoff, missing page, bad sender on a buy or provider error makes the buyer metric unavailable. A fully paged window with sell legs and zero buys is a valid zero. With no reported legs at all, return `empty_review`. Refetch once and inspect the pool timeline. A lack of a positive candle cannot establish completeness. Keep ambiguous empty periods out of the primary estimate, list their count and provide a clearly labeled sensitivity treating plausible post-event empty periods as zero. If pre-event trading is absent, separate “no baseline” from “no data”. Do not require positive post-event buying. Record the distribution of oldest observed pre-event trades to show shortened baselines.

**Calculation contract**

- A buy is a reported swap leg whose `to_token_address` exactly equals the studied mint, with a different from mint. A sell goes the other way. Count distinct transaction senders buying per window across all recorded pools. Treat addresses as observable proxies. A router, bot, several wallets per person and intra-transaction round trips can distort this measure. Show those limitations.
- Keep the default leg measure simple and reproducible. Add a robustness switch that drops transaction signatures with both directions for the mint, recomputes all affected windows and discloses the count. For a dust filter, aggregate known USD buy volume within a signature and sender before applying the threshold of $1 or $10. Missing amounts make that sensitivity unavailable for that window. Do not drop missing prices from the default buyer metric.
- Use `measure(rows,mint,start)` on each eligible window. Within a window the dictionary key is the provider leg ID. For each 1h or 6h interval count distinct senders from scratch. Never sum per-hour uniques to obtain day totals. Render missing periods as gaps. A chart with [-72h,+72h) needs six consecutive day windows, with pending tails shown explicitly.
- `pair(A,B,C)` computes the primary metric **Δ = |B| − |A|**. The day-one addresses absent during the prior day are **F = B ∖ A**. Repeat buyers are **R = F ∩ C**. Return rate is **|R| / |F|** only for a valid C and positive |F|. A fully covered C with no returnees produces zero. C unavailable still permits a valid Δ. D7 and D14 use the same F with the indicated day. These are new within the lookback, not necessarily first-ever buyers. This measures repeat buying, not continuous ownership.
- For volume sum `volume_in_usd` across deduplicated swap legs, buys and sells, once per ID. Call it gross observed swap volume, as multi-hop trades may contribute more than one leg. Missing values suppress the total. Compare dollar changes per token. Display ratios only with a positive denominator.
- For price, select the event mint's own USD price leg, to-price on buys, from-price on sells. Compute the median valid trade price within [T−60m,T) and [T+23h,T+24h). The price change is later divided by earlier minus one. Require at least three valid prices per bucket as an editorial default. Show observation counts, both actual intervals, excluded-price counts and missing flags. Keep these estimates separate from the selected-pool candles.
- For chart context request hourly token OHLCV using `aggregate=1&limit=200&currency=usd&include_empty_intervals=false&include_inactive_source=true` with `before_timestamp=last_closed_UTC_hour_end-1` for the chart's actual end. Drop any incomplete candle and exclude a candle spanning T from comparisons. Show the pool-selection caveat. For a forced pool use the named pool endpoint with the correct mint orientation. A migrating pool must not masquerade as an asset-wide collapse.
- Holder data is secondary. Parse each actual observation. Compare the latest observation at or before T within 24 hours to the first observation at or after T+24h within the following 24 hours. Display both timestamps and elapsed hours. Never imply an exact 24-hour holder delta or interpolate missing samples. Display current authority and holder concentration only with a current timestamp if included at all.

**Worked test.** A = {a,b}, B = {a,c,c,d}, C = {a,d}. After deduplication A has 2, B has 3 and Δ is +1. F is {c,d}, R is {d} and the return rate is 50%. A second transaction by c during B must change no buyer count. With C missing the return rate is null. With B={a} the rate is null even when C exists.

**Exit check.** Implement the event detail output and verify the example, cutoff boundaries at T and T+24h, independent metric availability and no overcounting from multi-pool repetition. Add a parameterized test for a T of 10:17:02 UTC.

## 06 • Produce the study and uncertainty

**Depends on 05.** Add `app/study.py`. Each publication includes an event breakdown, an eligibility register, a set of contributing IDs for every metric and a frozen as-of. A metric invalid for one event must not erase that event's unrelated valid results.

1. Build the default group using canonical, reviewed community/protocol tokens with a documented prior trade, complete A and B, and only Solana reported as a platform. Report multi-chain and unclassified rows alongside. Exclude a launch coinciding with activation from the main before–after study when there is no usable pre-period. Include every eligible pair regardless of direction or magnitude.
2. Give each mint one vote. Compute median Δ, middle 50%, fraction Δ>0, ties, and N. The median of per-mint differences is essential. Subtracting separate cohort medians changes the quantity. Show absolute changes alongside percentage changes and display zero-baseline counts separately.
3. For repeat buying show the median of eligible per-mint rates, token count, and pooled sum of |R| divided by sum of |F| as a second measure explicitly labeled “weighted by address–token pairs”. A sender in two different mints contributes two pairs. Never imply a network-wide unique person count.
4. Use `summarize` on records `{mint,cluster,delta}`. Cluster by reviewed issuer where known, else by mint. For at least 20 tokens and 10 clusters use 2,000 cluster bootstrap draws, seed 1729 and linear quantiles 2.5% and 97.5%. The interval describes sample variability and cannot correct selection or measurement bias. Also run a date-cluster check when shared market shocks are plausible. Show leave-one-mint-out median range. Flag sensitivity if the sign flips.
5. Suggested editorial rules, separate from eligibility. N=0 shows the coverage funnel. N=1–4 uses individual case studies and suppresses group headlines. N=5–19 shows a descriptive pilot with N and no generalizations. N≥20 shows distribution and influence checks, with an interval only when cluster requirements hold. An interval spanning zero does not prove no change. State the counts plainly.
6. Support filters for event date, category, other platforms, minimum observed pre-buyers, exclusion of top five by **pre-event** gross volume, removal of round trips and dust threshold. Fix tie-breaks by mint. For removal of five, require at least ten eligible priced rows, otherwise disable and explain. Recompute every statistic, sample size, interval, comparison and export using the identical filtered IDs. Label the edited sample. Reset returns to the public default.
7. For the weekly card use the most recent seven complete UTC activation dates whose latest possible activation has had 48 hours plus buffer. With `H=floor_utc_day(as_of−48h−900s)` select `[H−7d,H)`. If inventory begins later, label partial coverage. Never fabricate a quiet week. Generate headline and supporting text from the returned numbers. Use explicit “observed around activation” wording.

**Exit check.** Event rows with Δ=[−10,0,1,2,1000] yield median 1, middle 50% [0,2], three increases, one tie and no interval. A chart, exported card, table and download must report the same N after each filter.

## 07 • Add comparisons, timing checks and Solana evidence

**Depends on 05–06.** Keep this a second layer, so unavailable peer history can never invalidate the narrower descriptive study.

Use `engine/peers.py` for rank and adjusted. Test matching on pre-period features in isolation before bringing in any outcomes.

**Comparisons.** Aim for up to three contemporaneous peers per event with a valid pre-period. A control gets the same T as its event. Its own activation must not occur within the measurement span. A coin missing from the last 200 is not proof it was unlisted.

1. Prefer candidates known from a contemporaneous inventory, or future activations with demonstrable trading history at T and a known later activation outside the study window. When using later activations label them “later listed peers”, disclosing selection on eventual listing. A present-day pool list is survivor-biased. Use it only as an explicitly exploratory alternative. A verified historical candidate universe may come from an additional dated source.
2. Discover candidates through `/onchain/pools/megafilter?networks=solana&sort=pool_created_at_desc&page=1&include=base_token,quote_token,dex`. Bound pool age as appropriate and page within budget. The returned sort and current liquidity are discovery aids only. Resolve mint and category, exclude the event, same issuer, duplicate mint, and pools starting after T. A pool creation date is a proxy for pool age. Require comparable known pre-existing pools with documented age source.
3. Compute a vector from pre-T data only. Use log1p of observed age in hours, log1p of pre-24h gross USD volume, log1p of distinct pre-buyers, and pre-event price return from first to last hourly median. Require the same asset class. Require each 1+age, 1+volume and 1+buyer ratio in [1/3,3] and absolute return difference ≤0.30. For ranking use the sum of squared log differences each divided by log(3) before squaring, plus squared return difference divided by 0.30 before squaring. Sort by score then mint. Store features and selected IDs before requesting their outcomes. Do not replace missing follow-up peers with convenient winners.
4. For each event with at least two valid selected peers compute `Δ_event − median(Δ_peers)`. Report its median and matched count. Show a comparison of the unmatched raw event changes for that exact matched subset too. Track peer reuse. No causal conclusion. If too few matches survive, say so and offer the timing check.
5. **Timing check.** Shift the same token's event back 72 hours. Recompute its prior and first-day windows over [T−96h,T−72h) and [T−72h,T−48h). These do not overlap the original A or B. Compare the actual change and shifted change only among tokens eligible for both. Keep the same inclusion rules. A similar jump there weakens the argument that the movement was unusual.

**Verification.** For each featured event sample one buy from A, one from B and a C buy by a repeat sender if present. Select deterministically by earliest timestamp then ID within qualifying records. Fetch the finalized transaction by signature. Confirm success, signature, account keys, relevant mint in token balances or a decoded transfer, and show the slot. Resolve loaded account addresses for versioned messages. Call this “transaction checked” only for facts actually confirmed. Directly attributing a purchase to a wallet additionally needs a matching owner and positive token delta. If ownership is ambiguous, show “sender proxy only”. Link to https://explorer.solana.com/tx/ followed by the validated signature. Never infer a human identity. Put sampled evidence in a drawer, with the full event formula and coverage notes. No wallet connection required.

**Exit check.** Matched peers with changes [−1,1,6] and event +4 yield adjusted +3. Permuting future prices may change outcomes but cannot change selected peers. A missing RPC response produces an unavailable badge. One RPC check never certifies the entire cohort.

## 08 • Expose a stable research API

**Depends on 06–07.** Keep all queries read-only with respect to the upstream APIs. Build the public projections under `/api/v1`. Generate TypeScript types from FastAPI's OpenAPI schema or test them against concrete contract fixtures. Every JSON result includes `mode`, `publication_id`, `as_of`, `expires`, `version` and `source`. Times are UTC integer seconds. Use ratios in [0,1], USD decimals as strings and explicit nulls with reason codes.

| Method and path | Response or work |
|---|---|
| `GET /studies/latest` | Current publication ID, coverage dates, default filter options and availability. |
| `GET /studies/{id}` | Headline, baseline, sensitivity, funnel, distribution, comparison count, weekly availability and exact normalized filter set. |
| `GET /studies/{id}/events` | Eligibility table with reason and sample inclusion. Search coin ID, ticker or mint. Cursor pagination by (T descending, event ID). |
| `GET /studies/{id}/events/{event_id}` | Identity, window statuses, hourly series, primary and supporting metrics, peers, shifted time check and sampled evidence. |
| `GET /studies/{id}/guess` | Blinded chart, challenge ID and x-axis integer slots. No token name, T or tooltip data that reveals the answer. |
| `GET /studies/{id}/guess/{challenge_id}/reveal?hour=…` | Actual activation slot, error in hours, event link and chart with axis relabeled. |
| `GET /studies/{id}/summary.csv` and `/card.png` | Same filtered aggregate results and caveats. The card endpoint is also under /studies/{id}. |

**Filter grammar.** `from_day` and `until_day` are UTC dates, lower inclusive and upper exclusive. `class` is a sorted comma list. `multi=0|1`, `min_before=0|5|20`, `drop5=0|1`, `roundtrips=keep|drop`, `dust=0|1|10`. Set explicit defaults. Validate ranges and return 422 for invalid combinations. Include dates, UI mode and filters in share links. Search changes the table only unless an explicit “Apply to study” action exists. Use a cached immutable data frame for each publication and server-side memoization of filter results. Compute aggregates in one service shared by screen, CSV and image.

**Synthetic response fragment.** This illustrates counts for the five-event example. Include metadata, eligibility counts and reasons in the real response.

```json
{
  "mode":"fixture",
  "metric":"change_in_distinct_buying_senders",
  "summary":{"n":5,"clusters":5,"median":1,"middle50":[0,2],"higher":3,"ci95":null,"leave_one_out":[0.5,1.5]},
  "interval_reason":"small_sample",
  "comparison":{"matched_n":0,"adjusted_median":null,"reason":"insufficient_peers"}
}
```

**Implementation details.** Render a 1200×630 PNG on the server with Pillow or an SVG template and an installed open font. Wrap long titles. Include dates, unit, denominator, coverage, source, as-of time, public link and an obvious synthetic label in test mode. Use UTF-8 CSV with a header, aggregation level, counts, ratios, exclusions, version and data credit. Export original calculations only. Prevent formula injection for text cells beginning with =, +, −, - or @. Return 404 for unknown IDs, 410 for expired runs and 503 if no eligible publication exists. Provide clear error messages and a safe request ID.

**Exit check.** Freeze a fixture, request one set of filters and compare API, share URL, SVG/PNG source values and CSV. Check guessed hour cannot leak via the challenge payload. Make 20 filter changes with zero provider requests.

## 09 • Build the reading and verification experience

**Depends on 08.** Use a data journalism layout with a warm paper background, ink-blue titles, green for activity after activation and muted violet for before. Pair a serif headline with a legible sans-serif interface and tabular numerals. Make the evidence easy to reach. No oversized hero, generic coin imagery or dense wall of metric tiles.

| Route | Main experience | Required interaction |
|---|---|---|
| `/` | Dated headline, cohort and before/after dot plot by mint, median line and coverage. | Select a mint to trace the result. Switch between buyers, gross volume, price and repeat buying. Show each denominator. |
| `/study/:id` | Filterable report with eligible and excluded tabs, distribution, comparison and timing check. | Change a filter, see previous and new N, then reset. Include a plain-language explanation of every change. |
| `/study/:id/event/:eventId` | Full mint, categories, T, chart, windows A/B/C, paired comparisons and evidence drawer. | Click a metric to see operands, denominator, endpoint name, UTC range and sampled Solana transactions. |
| `/guess/:id` | Blind chart with hourly activity and hidden activation line. | Click or keyboard-select a time and reveal. Offer a link to that mint's full chart. |
| `/method` | Methods, limitations, source links, cohort definitions, release version, privacy and corrections. | Link to the exact formula from a chart caption. |

**Meaningful interactions**

1. For the guessing exercise choose a fully covered token with at least [T−48h,T+48h) of hourly data. Take 48 consecutive event-aligned bins with T at a randomly seeded position from 12 through 36. Generate the challenge server-side per publication and event. Avoid a predictable middle. If unavailable, offer the regular event chart. Keep the reveal marker accessible without relying on color.
2. Show pre and post activity as connected dots per token on one scale. For skewed counts use a labeled log1p scale with raw units on ticks or a linear toggle. Label missing points. Show a horizontal median change marker with the number of observations. Avoid implying a volume change is an increase in people.
3. Explain repeat buying with three actual counts. “Of {B} buying addresses, {F} were absent during the prior day. {R} of those bought again the following day.” Substitute an availability message for missing C. Use words such as “addresses” throughout.
4. Keep date and sample size alongside every downloadable result. After filters change, cancel stale requests. Restore the state from the URL on reload, announce changes to assistive technology and offer a table for the graph. Use a persistent visible source and link to methodology.
5. Design explicit states for no Solana mint, repeated ticker, empty data, partial windows, stale snapshots, indexing, unavailable comparisons and live provider errors. Give preliminary results their own styling. No unsupported chart animation between disconnected intervals.

**Exit check.** On desktop and mobile, start with an unfamiliar token and trace the headline to an underlying transaction, filter out the biggest five and save the new study. Use keyboard only to reveal an activation. Confirm no overflow for a full mint or a long token name.

## 10 • Acceptance suite and release criteria

**Depends on 04–09.** Keep the shipped tests and add the cases below before recording. Use only synthetic data in the repository.

| Test | Expected invariant |
|---|---|
| Sender appears in three pools and six hours | One daily buyer, potentially six hourly appearances. |
| Trade timestamp equals T, T+24h or T+48h | B, C and outside C respectively. |
| A has sales only, B has two buyers | Δ=2, percentage growth unavailable, zero recognized as observed. |
| Window page 2 fails, C alone is incomplete | Failed A or B withholds Δ. Failed C alone withholds repeat rate. |
| Asset has no post-event records | Show empty-review status and possible-zero sensitivity. No unmarked survivor-only chart. |
| Two mints use HUSS | Two drilldowns. A ticker search never merges them. |
| Missing USD volume on a buy | Buyer still counts. Gross volume unavailable for that window. |
| Duplicate issuer across several tokens | Cluster resampling draws the whole issuer together. Identical inputs and seed give identical output. |
| Shift T by 72 hours | No event-window overlap. Match inputs use pre-event values only. |
| Cohort denominator changes | Chart, text, PNG, CSV and deep link agree. |
| Sparse or inaccessible feed | Honest coverage view. No fixture appears as real research. |
| Publication refreshed during drilldown | Original ID is retained until expiry, then 410 with an alternative. |

**End-to-end tests.** Build a fixture study with at least 25 distinct fake mints, one issuer batch, one very large observation, two duplicate symbols, a missing return window, an excluded receipt asset, a sell-only period, a partial capture, a missing control and an empty class. Exercise all routes. Verify all public sample figures by an independent SQL count of distinct sender tags over completed windows. Compare against `pair`. Have an audit script print contributing mint IDs, A/B/C counts, reason codes and discrepancies privately. Fail verify on disagreements.

**Ship criteria.** A scheduled fresh generation works. An eligible event can be opened from a real headline. The selected group has a visible denominator. A genuine source record is inspectable. A reader can reproduce the result, change one assumption, share it and see an exclusion. If data is sparse, narrow the public claim explicitly. Never use a hard-coded chart as a release fallback.

## 11 • Ship a reproducible deployment

**Depends on 08–10.** Build a Dockerfile with a Node build stage that runs `npm ci` and `npm run build`, then a non-root Python 3.12 runtime stage installing `requirements.lock`. Copy the compiled assets and Python packages. Use an explicit .dockerignore including .env*, var, .git, test outputs and private captures. Serve the assets from FastAPI. Register /api routes first. Route unknown API paths to JSON 404. Mount assets and use the SPA index only for known HTML routes. Serve on a single HTTPS origin. Do not cache private responses at a CDN.

Implement `compose.yaml` with three services using that image. `init` runs migrations and seeds only in fixture mode. `web` runs `uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1` on host 8000. `worker` runs `python -m app.worker`. Both depend on successful init. Share one private, writable local volume /data with DATA_DIR=/data. Configure secrets only for worker and server tasks that need them. No provider keys are needed by the read-only web path. Run a single worker replica. Do not run the SQLite collector on ephemeral serverless disk. Support these commands from a fresh clone after copying .env.example to .env.

```bash
docker compose up --build -d
docker compose run --rm worker python -m app.cli verify
docker compose logs --tail 40 worker
docker compose down
```

Use `APP_MODE=fixture` by default. Provide manual live commands in the README. For a live deployment configure secrets through the host, start a fresh live volume, run `python -m app.cli collect --once` through the normal queue and `python -m app.cli publish` after completed captures. It must also run on schedule. Use a persistent host with HTTPS, non-root access, restart policies, restricted data directory and private database path. Configure distinct Compose project names and ports for simultaneous use. Document a Windows setup with `Copy-Item .env.example .env` and a POSIX setup with `cp .env.example .env`.

**Operational checks**

- `GET /api/v1/health` reports whether the process works. `GET /api/v1/ready` returns 503 until an unexpired publication exists for the configured mode. Show an honest loading, partial or degraded state with a retry button. Never silently switch a live page to a fixture.
- Test an interrupted collector, rejected credentials, an expired snapshot, a cold start and offline RPC. Never replace a usable result with a broken refresh. Roll back the image and select the previous valid compatible publication if needed.
- A scheduled purge removes expired normalized records, private evidence, orphaned captures, cursor storage, volumes and associated caches as applicable. Manage foreign keys in dependency order. Do not keep old snapshots through backups after termination. A saved research link to expired data explains the expiry, offers the current study or rerun and never relabels new data as the old result.
- Use a short public privacy notice, user terms, risk and data limitations. Keep scope aligned with the actual [API terms](https://www.coingecko.com/en/api_terms) and [attribution guide](https://brand.coingecko.com/resources/attribution-guide). The event asks for clear attribution wherever values appear. Include a legible linked “Data by CoinGecko API” credit beside plots and on exports, with “Powered by Coingecko” in the persistent footer. Avoid any suggestion of endorsement.
- CI runs Python tests, API integration tests, TypeScript checks, the web production build, browser tests and a secret scan without live credentials. Add a separate opt-in live smoke check. Test keyboard controls, small screens at 390 px and desktop at 1440 px. Do not rely on color alone. Ship text equivalents to every important graph.

**Exit check.** Another person can run the synthetic example from a fresh clone without a key. Open the deployment in a private window on a second device, inspect a real result and follow a valid evidence link. Check that the browser never contacts CoinGecko Pro or the RPC host directly. Confirm backup demo screenshots come from the working release.

## 12 • Prepare the submission

**Demo script, 165 seconds**

| Time | Action and narration |
|---|---|
| 0–18s | Open a covered token without its activation marker. “Where on this chart would you put the listing?” Select a point. |
| 18–40s | Reveal T and inspect what happened before it. Explain what an activation is. Use a real double-symbol example only if present. |
| 40–70s | Zoom out to all eligible events. Read the measured median change and exact coverage. Show the distribution, then change to repeat buying. |
| 70–102s | Open one mint, follow the A/B/C counts and inspect one on-chain transaction. Explain why addresses differ from people. |
| 102–136s | Show the peer or shifted comparison. Remove the five biggest pre-event tokens. State how much the answer moved, even if it barely changed. |
| 136–165s | Show an excluded case, generate the weekly card and reopen the exact shared report. Close on what a journalist can use next week. |

**Suggested description.** Listed measures buying activity around CoinGecko activation on Solana. Readers can inspect the observations, change the sample, compare similar tokens and regenerate a dated report. Add a single verified finding and its denominator after the first successful live run.

**Submission checklist**  
The [hackathon](https://superteam.fun/earn/hackathon/long-tail/) and [Builder Kit](https://faint-thicket-5vqq.here.now/start/index.html) set the build window and submission process. Review the [Analytics, Data & Media listing](https://superteam.fun/earn/listing/long-tail-analytics-data-and-media-with-coingecko-data/) before publishing. For the December 2026 event, submit before 15 December at 23:59 UTC, or Wednesday 16 December at 00:59 in Lagos. Set an internal target several hours earlier. Complimentary Analyst access is scheduled through 31 December 2026. Check account terms and usage separately.

- Supply a working public demo URL, public GitHub repository and a video anyone with the link can watch. Target 165 seconds. Prepare a backup recording of the actual release.
- In README include purpose, who uses it, live link, video, two to four screenshots or GIFs, install and run commands, fixture versus live instructions, limitations, test commands, methodology and sample output. Include sections headed “How Coingecko API is used” and “How Solana is used”. List work built since 1 December if extending an existing project.
- Commit a blank .env.example and lockfiles. Check Git history, compiled JS, source maps, demo footage and screenshots for secrets. Check all credits. No fabricated findings, disguised fixtures or paid response dumps.
- Prepare a project-specific X post tagging @coingecko_api and @superteam per the kit. Use only demonstrated findings and permitted assets. The owner handles posting and submission unless separately authorized. Each product enters its own track. Keep the real person's account responsible for the entry.
- Store the tested commit ID, public links, release version, video duration, timestamp and remaining limitations in `RELEASE.md`. Reopen all public links signed out. An agent cannot mark a manual posting, deployment or submission complete without evidence.

### Reference links for the implementer

- [Recent activations](https://docs.coingecko.com/reference/coins-list-new), [coin IDs and platform map](https://docs.coingecko.com/reference/coins-list), [coin details](https://docs.coingecko.com/reference/coins-id).
- [Token trade range](https://docs.coingecko.com/reference/token-trades-contract-address-range), [token OHLCV](https://docs.coingecko.com/reference/token-ohlcv-token-address), [holder series](https://docs.coingecko.com/reference/token-holders-chart-token-address).
- [Pool discovery](https://docs.coingecko.com/reference/pools-megafilter), [pools per mint](https://docs.coingecko.com/reference/top-pools-contract-address), [current Solana account state](https://solana.com/developers/docs/rpc/http/getaccountinfo).
- [Listing selection and prior trading](https://support.coingecko.com/articles/3623992280-why-are-newer-projects-listed-before-mine) and [preview listings](https://support.coingecko.com/articles/2654097937-how-to-list-an-upcoming-token-preview-mode).

- [Solana transaction lookup](https://solana.com/developers/docs/rpc/http/gettransaction) and [block lookup](https://solana.com/developers/docs/rpc/http/getblock).
- [CoinGecko attribution](https://brand.coingecko.com/resources/attribution-guide) and [API terms](https://www.coingecko.com/en/api_terms). If an example and live schema disagree, keep the event incomplete and add a failing contract test before adapting the parser.
