# Listed

**When a Solana token appears on CoinGecko, has the buying rush already happened? Which addresses buy again the next day?**

Listed is a repeatable research tool for a crypto journalist, a project analyst or a curious reader. It takes the 200 most recent CoinGecko activations, ties each Solana one to its exact mint, counts distinct buying addresses in the day before and the day after, and publishes a dated study you can inspect token by token, challenge with filters, check against Solana transactions and share.

- **Live app:** https://136-111-144-40.sslip.io
- **Demo video:** _added at submission_
- **Track:** Long Tail hackathon · Analytics, Data & Media
- **Built:** entirely during the hackathon, from 13 Dec 2026 (see [STATUS.md](STATUS.md) for the step log)

![Study home](docs/home.png)

| Token drilldown with evidence | Challenge the sample | Guess the listing |
|---|---|---|
| ![Token](docs/event.png) | ![Report](docs/study.png) | ![Guess](docs/guess.png) |

## What a reader can do

1. Read one dated headline with its full denominator, for example "Buying activity fell for X of N tokens during the day after activation."
2. See where the real activation falls on a token's hourly chart (buyers or USD volume) and across the full cohort event-time curve (T−48h to T+48h), then try another token.
3. Open any token and click a number to see its operands, formula, source endpoint and UTC range—including Day 2/7/14 repeat buying, pre-buyer exits ("sell-the-news"), top-5 buyer concentration, DEX venue breakdown, holder trajectory, and sampled Solana transactions.
4. Change the sample (token class, multi-chain, `<24h` pool age, minimum baseline, drop the five biggest, drop round trips, dust threshold, dates), compare subgroups side by side, and watch N and the result move. The URL carries the exact report.
5. Compare against the same tokens 72 hours earlier and against later-listed peers.
6. Play "guess the listing" on a blind chart with a 5-token challenge scorecard benchmarked against the naive "pick the biggest spike" strategy.
7. Download the summary CSV, flat per-token CSV, JSON bundle, or 1200×630 share cards (study and per-token, with dynamic Open Graph tags), embed via iframe, browse the study archive (`/history`), or subscribe via Atom (`/feed.xml`).

If the study finds no consistent change, that is the result it reports.

## Run it from a fresh clone (no key needed)

The default mode is a **synthetic fixture**: 28 invented tokens run through the real collector, statistics, peer matching, evidence and publication code with a fake transport. It is labelled as synthetic everywhere and never appears as real research.

With Docker:

```bash
cp .env.example .env
docker compose up --build -d
docker compose run --rm worker python -m app.cli verify
```

Open http://localhost:8000. Stop with `docker compose down`. On Windows PowerShell use `Copy-Item .env.example .env`.

Without Docker (Python 3.12 and Node 22):

```bash
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.lock
(cd web && npm ci && npm run build)
python -m app.cli init
python -m app.cli seed
uvicorn app.main:app --port 8000
```

### Live mode

Put your own keys in `.env` (never commit it):

```
APP_MODE=live
COINGECKO_API_KEY=your-key
SOLANA_RPC_URL=            # optional; defaults to the public mainnet endpoint
PUBLIC_ORIGIN=http://localhost:8000
```

```bash
docker compose up --build -d          # the worker discovers, collects and publishes on a schedule
docker compose logs --tail 40 worker
docker compose run --rm worker python -m app.cli verify
```

Manual equivalents: `python -m app.cli collect --once --drain`, `python -m app.cli publish`, `python -m app.cli purge-expired`. A scheduled collection runs through exactly the same code as a manual one. `/api/v1/ready` returns 503 until a real, validated study exists; a live page never falls back to the fixture.

## Tests

```bash
python -m unittest discover -v                 # 86 unit, API-contract, acceptance and review-regression tests, offline
python -m engine.probe --live                  # optional bounded live smoke check (up to 26 requests)
cd web && npx playwright install chromium && npx playwright test   # desktop 1440 px and mobile 390 px, needs the fixture server on :8001
```

## How Coingecko API is used

CoinGecko data is the whole product. Base URL `https://pro-api.coingecko.com/api/v3`, key sent only from the server-side worker.

| Endpoint | What Listed does with it |
|---|---|
| `/coins/list/new` | The event: each coin's `activated_at` second is T. Snapshot membership is stored per run. |
| `/coins/list?include_platform=true` | Exact coin ID → Solana mint mapping. Names and tickers are never used to match. |
| `/coins/{id}` | Category labels, mapped to versioned classes in [`config/categories.csv`](config/categories.csv). |
| `/onchain/networks/solana/tokens/{mint}/trades/range` | The core measurement: every swap leg in each 24-hour window, paged to the final cursor (Analyst endpoint). |
| `/onchain/networks/solana/tokens/{mint}/pools` | Observed pool age, used for the "trading history before T" rule and peer matching. |
| `/onchain/networks/solana/tokens/{mint}/ohlcv/hour` | Hourly price context on the token chart. |
| `/onchain/networks/solana/tokens/{mint}/holders_chart` | Optional beta daily holder count trajectory around activation. |

From those legs Listed computes, per token, `Δ = |B| − |A|` (distinct buying senders, day after minus day before), new-and-returning addresses `|F ∩ C| / |F|`, gross swap volume and median trade price, then a study-level median with a cluster-bootstrap interval, a 72-hour timing check and matched later-listed peers. The collector is resumable, validates every row, refuses to treat an error or a page cap as an empty market, and budgets its own usage. Data is attributed beside every chart and on every export ("Data by CoinGecko API", on-chain data via GeckoTerminal). Scores, labels and comparisons are Listed's own and are marked as such.

## How Solana is used

- **Solana on-chain data is the subject.** Every number is built from Solana DEX swap legs for a specific SPL mint, validated as case-sensitive base58 that decodes to 32 bytes.
- **Transactions are checked on Solana mainnet.** For each token, one buy from the day before, one from the day after and one by a repeat sender are picked deterministically and fetched with `getTransaction` at finalized commitment. Listed confirms the transaction succeeded, the signature matches and the mint appears in the token balances, and reports honestly whether the sender received the token or is only a fee-payer proxy. Each links to Solana Explorer.
- No wallet connection is needed, by design: the reader audits public data.

## Method and honesty rules

- Addresses are not people; activity is "observed around activation", never an effect of listing.
- Windows are half-open UTC intervals on the exact activation second. A window counts only if read to the provider's final cursor.
- Every token gets one vote. Below 5 tokens only cases are shown; 5–19 is a labelled pilot; the interval needs 20 tokens and 10 clusters.
- Every exclusion has a reason and a count, and the funnel reconciles at every level.
- A token whose oldest visible pool is under 24 hours old at listing has no full "day before" and is excluded by default (one click includes it).
- Buyer turnover is reported beside the headline: the share of day-after buying addresses that did not buy the day before.
- A published study holds derived counts only and stays readable for 7 days so shared links survive; the raw trades behind it still expire within 24 hours.
- Sender addresses are stored only as keyed HMAC tags in a private cache that expires within 24 hours; they never leave the server.
- The in-app [Method page](https://136-111-144-40.sslip.io/method) has the full definitions and limitations.

## Layout

```
engine/      reference kernel: window measures, pairing, bootstrap, peer ranking (stdlib only)
app/         collector, register, windows, study, peers, evidence, publication, API, card, fixture
db/          SQLite schema            config/   category map
web/         React + TypeScript + ECharts (SVG) site and Playwright tests
tests/       offline tests on synthetic data only
deploy/      Caddy HTTPS overlay used by the hosted demo
```

Stack: Python 3.12, FastAPI, HTTPX, SQLite (WAL, one local volume), React, Vite, ECharts. No LLM calls.

## Limitations

- The sample is the rolling latest-200 list at run time, not every historical listing.
- Very busy tokens whose history exceeds the page budget are excluded and counted, which tilts the sample toward smaller tokens.
- Sender counts are a proxy; routers and bots distort them. Robustness switches are provided, not a cure.
- Later-listed peers are selected on eventually being listed. Pool age comes from pools visible today.
- The hackathon API key expires on 31 Dec 2026; live mode disables itself after that date.

Listed is independent and not endorsed by CoinGecko. Nothing here is financial advice.
