# Listed

**When CoinGecko lists a Solana token, has the rush of buying already happened? And are the people buying afterwards the same ones as before?**

Listed is a research tool for a crypto journalist, a project analyst or a curious reader. It takes the 200 coins CoinGecko added most recently, ties each Solana one to its exact token address, counts how many different wallets bought it in the 24 hours before the listing and the 24 hours after, and publishes a dated study you can check token by token, re-run with your own rules, verify against Solana itself and share.

- **Live app:** https://136-111-144-40.sslip.io
- **Demo video:** [Youtube](https://youtu.be/bd9aN-4JVlY)
- **Track:** Long Tail hackathon · Analytics, Data & Media
- **Built:** entirely during the hackathon, from 13 Dec 2026 (see [STATUS.md](STATUS.md) for the step log)

![Study home](docs/home.png)

| One token, with proof | Test the result yourself | Look up any token | Guess the listing |
|---|---|---|---|
| ![Token](docs/event.png) | ![Report](docs/study.png) | ![Lookup](docs/search.png) | ![Guess](docs/guess.png) |

## What the live study shows (14 Dec 2026)

Snapshot of the hosted study; it republishes every 15 minutes, so the site may show slightly different numbers.

- **35 of 45** tokens had fewer buying wallets in the day after CoinGecko listed them than in the day before. The typical token lost 176 buying wallets (95% margin of error −355 to −85).
- For **34 of 45** tokens the busiest buying hour came before the listing; the typical busiest hour was 8 hours before.
- **Yet the buyers changed:** for 28 of the 35 tokens that lost buyers, most wallets buying after the listing had not bought the day before (typical share of new buyers: 60%).
- An ordinary day three days earlier shows almost no change (+7 against −124 at the listing, same 29 tokens), so listing day does stand out.
- Only about 13% of new listing-day buyers bought again the next day, and about 4% a week later.

None of this says the listing caused anything: tokens often get listed because they are already busy. Wallets are not people.

## What a reader can do

1. Read one dated headline with its full count, for example "35 of 45 tokens had fewer buying wallets in the day after CoinGecko listed them than in the day before."
2. **Look up any token** by name, ticker or Solana address, from the search box on every page, and get the study's answer for that one token: did its rush come before or after the listing? Tokens left out of the study are found too, with the reason.
3. See the hours around one token's listing, then the same hour-by-hour picture for all tokens.
4. Open any token and click a number to see exactly how it was worked out: the formula, the inputs, the CoinGecko endpoint and the time range. This covers buyers before and after, new buyers who came back on day 2, 7 and 14, earlier buyers who sold on listing day, the share of buying from the five biggest buyers, trading by exchange and the number of holders. Sample trades are checked on Solana mainnet and link to Solana Explorer.
5. Change the rules (token type, other blockchains, tokens that started trading less than a day before listing, minimum buyers, removing the five most-traded, ignoring trades that buy and sell at once, ignoring tiny buys, dates), compare kinds of token side by side, and watch the count and the result move. The page address keeps the exact settings.
6. Compare with the same tokens three days earlier and with similar tokens CoinGecko listed later.
7. Play "guess the listing" on a chart with the name hidden: five tokens, scored against always picking the tallest bar.
8. Download a summary CSV, one row per token CSV, everything as JSON, or a 1200×630 share image for the study or one token (link previews included). Quote or embed it, browse earlier studies (`/history`) or follow new ones by feed (`/feed.xml`).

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
python -m unittest discover -v                 # 94 unit, API-contract, acceptance, review-regression and lookup tests, offline
python -m engine.probe --live                  # optional bounded live smoke check (up to 26 requests)
cd web && npx playwright install chromium && npx playwright test   # 10 browser tests at desktop 1440 px and mobile 390 px, needs the fixture server on :8001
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
| `/onchain/networks/solana/tokens/{mint}/holders_chart` | Optional beta daily holder counts around the listing. |

From those legs Listed computes, per token, `Δ = |B| − |A|` (different buying wallets, day after minus day before), the busiest buying hour relative to the listing, new buyers who came back `|F ∩ C| / |F|` (and on days 7 and 14), earlier buyers who sold on listing day `|Buyers_A ∩ Sellers_B| / |Buyers_A|`, the five-biggest-buyer share, trading by exchange, dollars traded and median trade price. At study level it reports the median with a cluster-bootstrap margin of error, a check three days earlier, matched later-listed tokens and subgroup splits. Listed's own read-only API (`/api/v1/studies/{id}`, `/events`, `/search`, CSV and JSON exports) serves only these derived counts. The collector is resumable, validates every row, refuses to treat an error or a page cap as an empty market, and budgets its own usage. Data is attributed beside every chart and on every export ("Data by CoinGecko API", on-chain data via GeckoTerminal). Scores, labels and comparisons are Listed's own and are marked as such.

## How Solana is used

- **Solana on-chain data is the subject.** Every number is built from Solana DEX swap legs for a specific SPL mint, validated as case-sensitive base58 that decodes to 32 bytes.
- **Transactions are checked on Solana mainnet.** For each token, one buy from the day before, one from the day after and one by a repeat sender are picked deterministically and fetched with `getTransaction` at finalized commitment. Listed confirms the transaction succeeded, the signature matches and the mint appears in the token balances, and reports honestly whether the sender received the token or is only a fee-payer proxy. Each links to Solana Explorer.
- No wallet connection is needed, by design: the reader audits public data.

## Method and honesty rules

- Wallets are not people; the study describes what happened around a listing, never an effect of it.
- The days compared are half-open UTC intervals on the exact listing second (CoinGecko's `activated_at`). A day counts only if every trade was read to the provider's final cursor.
- Every token gets one vote. Below 5 tokens only cases are shown; 5–19 is a labelled pilot; the interval needs 20 tokens and 10 clusters.
- Every exclusion has a reason and a count, and the funnel reconciles at every level.
- A token whose oldest visible pool is under 24 hours old at listing has no full "day before" and is excluded by default (one click includes it).
- Buyer turnover is reported beside the headline: the share of day-after buying wallets that did not buy the day before.
- The token lookup's "rush before or after" verdict uses the same busiest-hour rule as the study's own count, and a test checks they agree.
- A published study holds derived counts only and stays readable for 7 days so shared links survive; the raw trades behind it still expire within 24 hours.
- Sender addresses are stored only as keyed HMAC tags in a private cache that expires within 24 hours; they never leave the server.
- The in-app [Methodology page](https://136-111-144-40.sslip.io/method) has the full definitions and limitations in plain language.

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

- The sample is the rolling latest-200 list at run time, not every historical listing. The lookup can only find tokens in that list.
- Very busy tokens whose history exceeds the page budget are excluded and counted, which tilts the sample toward smaller tokens.
- Wallet counts are a proxy; routers and bots distort them. Robustness switches are provided, not a cure.
- Later-listed peers are selected on eventually being listed. Pool age comes from pools visible today.
- The hackathon API key expires on 31 Dec 2026; live mode disables itself after that date.

Listed is independent and not endorsed by CoinGecko. Nothing here is financial advice.
