# Execution log

| Step | Task | State | Evidence or blocker |
|---|---|---|---|
| 00 | [Product and agent instructions](steps/00.md) | done | Read; boundaries kept (no wallet, no LLM, no predictive score). |
| 01 | [Run the first data check](steps/01.md) | done | `python -m unittest discover` 15 OK; `python -m engine.probe --live` returned 200 recent, 66 mature candidates, page_cap on the sampled asset (26 calls). /key: 500k credits, 500 rpm. Feed spans 23.7 days, 70 Solana mints. |
| 02 | [Application and persistence](steps/02.md) | done | app/config.py db.py jobs.py cli.py worker.py; tests/test_jobs.py (init twice = v1, duplicate job claimed once, lease reclaim). |
| 03 | [Production collector](steps/03.md) | done | app/providers/cg.py app/collector.py; tests/test_collector.py (restart byte-identical, cursor loop, conflict, cap, 429, key never leaks, usage cap). |
| 04 | [Listing register](steps/04.md) | done | app/activations.py app/windows.py config/categories.csv; tests/test_register.py (same ticker two mints, duplicate mint, missing mapping, immature activation). |
| 05 | [Event-time calculations](steps/05.md) | done | app/study.py build_event; tests/test_study.py worked example A/B/C = 2/3/+1/50%, boundaries at T, T+24h. |
| 06 | [Study and uncertainty](steps/06.md) | done | app/study.py aggregate/weekly; exit check [-10,0,1,2,1000] -> median 1, middle50 [0,2], 3 higher, 1 tie, no interval. |
| 07 | [Comparisons, timing, Solana evidence](steps/07.md) | done | app/peers.py app/evidence.py app/providers/solana.py; tests/test_step07.py. Peers are later-listed feed tokens only; megafilter discovery not implemented (documented as exploratory in the plan). |
| 08 | [Research API](steps/08.md) | done | app/service.py main.py card.py; tests/test_api.py (API = CSV = card after a filter, guess does not leak, 404/410/422/503, 20 filter changes = 0 provider calls). |
| 09 | [Reading and verification UI](steps/09.md) | done | web/src pages Home, Study, Event, Guess, Method; screenshots checked at 1440 and 390 px. |
| 10 | [Acceptance suite](steps/10.md) | done | tests/test_acceptance.py + web/e2e/listed.spec.ts. `python -m unittest discover`: 70 OK. `npx playwright test`: 10 passed. `python -m app.cli verify`: OK on live data. |
| 11 | [Reproducible deployment](steps/11.md) | done | Dockerfile, compose.yaml, deploy/ overlay. GCP VM `listed` (e2-medium, us-central1-a, project doc-classifier-psd), static IP 136.111.144.40, Caddy HTTPS at https://136-111-144-40.sslip.io. Fresh clone + `docker compose up` in fixture mode reached /ready 200, `app.cli verify` OK, web runs as uid 10001. Hosted /health: worker alive, live study publishing incrementally (N=49 at last check). |
| 12 | [Submission](steps/12.md) | open | README written. Owner still to do: demo video, X post, Earn submission. |

## Deviations from PLAN.md (deliberate, documented)

- One capture pages a 24h window up to 160 pages instead of 40 then six-hour slices; coverage and budget are the same. Secondary windows (shifted, chart context, peers) cap at 40.
- The hosted VM runs seven collector processes at 65 requests/minute each (455 of the 500 limit); job leases make this safe. Follow-up and publish cycles are five minutes.
- The private cache is not separately encrypted; it relies on the VM's encrypted disk. Sender addresses are HMAC tags only.
- CG_RPM and CG_DAY_LIMIT were raised for the backfill after checking /key (500k credits, single project on this key).
- Peer candidates come from later activations in the same feed; megafilter-based discovery and holder series are not built.
- SOLANA_RPC_URL was not supplied, so the public mainnet endpoint is used at 30 requests/minute.

## External review of 13 Dec (tests/test_review.py)

All findings reproduced and fixed: register rows now use the filtered counting rules; weekly CSV and card use the weekly sample; a purged capture marks its window expired instead of breaking publication, and a shrunken refresh cannot replace a valid study; reseeding is idempotent; evidence is keyed by event so it survives capture refreshes; publications stay readable 7 days (PUBLICATION_TTL_HOURS) while raw inputs expire in 24h (deviation from PLAN.md step 03.7, which tied publication expiry to inputs); tokens with under 24h of pool history are excluded by default (`short=1` includes them); buyer turnover added. Hosted check after deploy: N=44, 34 fell, median -190.5, evidence on 44 of 44, weekly CSV rows = weekly N.

## Uncommitted on 13 Dec, not deployed

Two layers sit in the working tree on top of commit afc67ec. Neither is on the hosted site.

1. Extended analytics (not written in this session; reviewed only by running its tests): pre-listing buyers who sold, buyer concentration, day 7 and day 14 repeat buying, exchange breakdown, beta holder counts (new `holders` job and endpoint), hour-by-hour curve, subgroups, per-token CSV, JSON export, per-token share image, link previews, cite and embed, archive and feed, 5-token guessing scorecard. It adds an opt-in filter `short=1` that admits tokens with under 24 hours of trading before listing; the default sample is unchanged.
2. Plain-language pass and page reordering: wording only. "activation" is shown as "listing", "distinct buying addresses" as "buying wallets", "median" as "the typical token (the median)". Each page now leads with the result, then evidence, then checks, then downloads. The server headline, subhead, coverage labels and subgroup labels were reworded; no formula, window, filter default or eligibility rule changed.

Checks with both layers: 86 unit tests OK, web build OK, 16 browser tests passed (desktop and mobile) against a freshly seeded fixture, no console errors. Not checked against live data.

## Token lookup (13 Dec, uncommitted)

`GET /api/v1/studies/{id}/search?q=` plus a header search box, a `/search?q=` page and a block on the home page. Finds any listing by name, ticker or case-sensitive token address, including tokens left out of the study (with the reason). Each result states whether the token's busiest buying hour came before or after the listing, using `study.peak_hour`, the same rule the study's hour-by-hour count uses. Standard counting rules only; no new data is collected. Checks: tests/test_search.py (8 tests), 94 unit tests OK, 20 browser tests passed on the fixture. Not deployed.

## Resume here

- Backfill of second-day, shifted and peer windows is still running on the VM; the study republishes every 15 minutes.
- Re-take README screenshots from the hosted site once collection settles.
- Owner: record the video, post on X, submit on Earn (docs/SUBMISSION.md), then add the video link to README.
- Not yet done on the hosted site: `app.cli verify` after the backfill completes.
