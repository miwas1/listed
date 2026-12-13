"""Run python -m engine.probe --live. Data stays in memory. No live calls by default."""
import argparse
from datetime import datetime, timezone
import json
from .feed import Client, Incomplete, get_trades
from .listed import DAY, measure, pair


def run(api, now, only=""):
    events = api.get("/coins/list/new")
    listings = api.get("/coins/list", include_platform="true")
    mapping = {r["id"]: (r.get("platforms") or {}).get("solana") for r in listings}
    eligible = sorted((int(e["activated_at"]),e["id"],mapping[e["id"]])
                      for e in events if mapping.get(e["id"]) and
                      int(e["activated_at"])+2*DAY <= now-900 and
                      (not only or e["id"] == only))
    result = {"mode":"connectivity_check", "recent":len(events), "mature_candidates":len(eligible),
              "source":"Data by CoinGecko API | https://www.coingecko.com/en/api"}
    if not eligible:
        return dict(result, status="no_candidate")
    t, coin, mint = eligible[-1]
    result.update(id=coin, mint=mint, event=t)
    windows = []
    for label, start in zip("ABC", (t-DAY, t, t+DAY)):
        try:
            rows, n = get_trades(api, "tokens", mint, start, start+DAY)
            w = measure(rows, mint, start)
            result[label] = {"status":"complete" if rows else "empty_review", "pages":n,
                             "legs":w.legs, "buyers":len(w.buyers)}
            windows.append(w if rows else None)
        except Incomplete as e:
            result[label] = {"status":str(e)}
            if str(e).startswith("http_"):
                return dict(result, status="provider_error")
            windows.append(None)
    return dict(result, status="check_coverage_before_use", diagnostic=pair(*windows))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--live", action="store_true")
    p.add_argument("--id", default="", help="optional CoinGecko ID in current feed")
    args = p.parse_args()
    if not args.live:
        print("Offline. Run python -m unittest discover -v or add --live (up to 26 calls).")
        return
    try:
        api = Client(26)
        result = run(api, int(datetime.now(timezone.utc).timestamp()), args.id)
        print(json.dumps(dict(result,calls=api.calls), indent=2, ensure_ascii=True))
    except Incomplete as e:
        raise SystemExit("Stopped: "+str(e))
    except (TypeError, ValueError, KeyError, IndexError, AttributeError):
        raise SystemExit("Check provider schema and mint format.")


if __name__ == "__main__":
    main()
