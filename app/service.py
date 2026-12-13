"""Read-only public projections of a publication. No provider is ever called from here.
One aggregate service feeds the screen, the CSV and the card so they always agree."""
import csv
import hashlib
import hmac
import io
import json
from functools import lru_cache
from . import study
from .config import VERSION, settings
from .db import connect, now

SOURCE = {"text": "Data by CoinGecko API", "url": "https://www.coingecko.com/en/api",
          "onchain": "On-chain data powered by GeckoTerminal", "onchain_url": "https://www.geckoterminal.com",
          "note": "Counts, labels and comparisons are computed by Listed. They are not CoinGecko fields."}


class NotFound(Exception):
    pass


class Gone(Exception):
    def __init__(self, alternative):
        self.alternative = alternative


class Unavailable(Exception):
    pass


_db = None


def db():
    global _db
    if _db is None:
        _db = connect()
    return _db


def reset():
    global _db
    _db = None
    _frame.cache_clear()
    _agg.cache_clear()


def latest_id(t=None):
    r = db().execute("SELECT id FROM publication WHERE mode=? AND expires>? ORDER BY created DESC LIMIT 1",
                     (settings().app_mode, t or now())).fetchone()
    return r["id"] if r else None


@lru_cache(maxsize=6)
def _frame(pid):
    r = db().execute("SELECT * FROM publication WHERE id=? AND mode=?", (pid, settings().app_mode)).fetchone()
    if not r:
        return None
    return {"row": {k: r[k] for k in ("id", "mode", "as_of", "expires", "version", "created")}, "frame": json.loads(r["body"])}


def load(pid, t=None):
    got = _frame(pid)
    if got is None:
        _frame.cache_clear()
        raise NotFound()
    if got["row"]["expires"] <= (t or now()):
        raise Gone(latest_id(t))
    return got


def envelope(got):
    r = got["row"]
    return {"mode": r["mode"], "publication_id": r["id"], "as_of": r["as_of"], "expires": r["expires"],
            "version": r["version"], "source": SOURCE}


@lru_cache(maxsize=256)
def _agg(pid, fkey):
    return study.aggregate(_frame(pid)["frame"], json.loads(fkey))


def summary(pid, raw_filters=None, t=None):
    got = load(pid, t)
    f = study.normalize_filters(raw_filters)
    s = _agg(pid, json.dumps(f, sort_keys=True))
    return got, f, s


def study_view(pid, raw_filters=None, t=None):
    got, f, s = summary(pid, raw_filters, t)
    base = _agg(pid, json.dumps(study.normalize_filters(), sort_keys=True))
    w = study.weekly(got["frame"])
    out = dict(envelope(got), summary=s, baseline={"n": base["n"], "median": base["median"], "higher": base["higher"],
                                                  "lower": base["lower"], "ties": base["ties"]},
               filter_options={"class": study.CATEGORIES, "min_before": [0, 5, 20], "dust": [0, 1, 10],
                               "roundtrips": list(study.RT), "multi": [0, 1], "drop5": [0, 1]},
               weekly={"from_day": w["from_day"], "until_day": w["until_day"], "partial_coverage": w["partial_coverage"],
                       "available": w["summary"]["n"] > 0, "n": w["summary"]["n"]})
    return out


def public_event_row(e, reason, vk="keep|0"):
    v = e["variants"].get(vk) if e.get("variants") else None
    return {"event_id": e["id"], "coin_id": e["coin_id"], "symbol": e["symbol"], "name": e["name"], "mint": e["mint"],
            "t0": e["t0"], "category": e["category"], "status": e["status"], "platforms": e["platforms"],
            "included": reason is None, "reason": reason,
            "before": v["before"] if v else None, "after": v["after"] if v else None, "delta": v["delta"] if v else None,
            "window_states": {k: w["state"] for k, w in e["windows"].items()}, "pending": e["pending"]}


def events_view(pid, raw_filters=None, q="", cursor=None, limit=50, tab="all", t=None):
    got, f, s = summary(pid, raw_filters, t)
    _, reasons, _ = study.select(got["frame"], f)
    rows = sorted(got["frame"]["events"], key=lambda e: (-e["t0"], e["id"]))
    ql = (q or "").strip()
    if ql:
        low = ql.lower()
        # exact-case mint match, case-insensitive ticker/name/id; a ticker search never merges two mints
        rows = [e for e in rows if (e["mint"] and ql in e["mint"]) or low in e["symbol"].lower()
                or low in e["name"].lower() or low in e["coin_id"].lower()]
    if tab == "eligible":
        rows = [e for e in rows if e["id"] not in reasons]
    elif tab == "excluded":
        rows = [e for e in rows if e["id"] in reasons]
    if cursor:
        try:
            ct, cid = cursor.split("|", 1)
            ct = int(ct)
        except ValueError:
            raise ValueError("cursor") from None
        rows = [e for e in rows if (-e["t0"], e["id"]) > (-ct, cid)]
    limit = max(1, min(int(limit), 200))
    page = rows[:limit]
    nxt = f"{page[-1]['t0']}|{page[-1]['id']}" if len(rows) > limit else None
    return dict(envelope(got), filters=f, total=len(rows), next_cursor=nxt,
                events=[public_event_row(e, reasons.get(e["id"]), study.vkey(f["roundtrips"], f["dust"])) for e in page])


EVENT_KEYS = ("id", "coin_id", "symbol", "name", "mint", "category", "issuer", "t0", "status", "platforms", "labels",
              "category_source", "windows", "pending", "variants", "shifted", "volume", "price", "series", "candles",
              "peers", "peer_reason", "adjusted", "evidence", "pool_age_hours", "earliest_pool", "pools", "first_seen", "last_seen")


def event_view(pid, event_id, t=None):
    got = load(pid, t)
    e = next((x for x in got["frame"]["events"] if x["id"] == event_id), None)
    if e is None:
        raise NotFound()
    f = study.normalize_filters()
    _, reasons, _ = study.select(got["frame"], f)
    ev = {k: e.get(k) for k in EVENT_KEYS}
    ev["event_id"] = ev.pop("id")
    ev["windows_utc"] = {l: list(__import__("app.windows", fromlist=["bounds"]).bounds(e["t0"], l)) for l in ("S0", "S1", "P", "A", "B", "C", "D7", "D14")}
    ev["explorer"] = "https://explorer.solana.com/tx/"
    ev["endpoints"] = {"buyers": "/onchain/networks/solana/tokens/{mint}/trades/range", "activation": "/coins/list/new",
                       "mint": "/coins/list?include_platform=true", "candles": "/onchain/networks/solana/tokens/{mint}/ohlcv/hour",
                       "pools": "/onchain/networks/solana/tokens/{mint}/pools", "evidence": "Solana RPC getTransaction (finalized)"}
    return dict(envelope(got), event=ev, included=event_id not in reasons, reason=reasons.get(event_id))


# ------------------------------------------------------------------ guess

def _hm(pid, eid):
    return hmac.new(settings().hmac_key(), f"guess|{pid}|{eid}".encode(), hashlib.sha256).hexdigest()


def _guessable(frame):
    return [e for e in frame["events"] if e["status"] == "ok" and e.get("series")
            and all(x is not None for x in e["series"]["buyers"]) and sum(e["series"]["buyers"]) > 0]


def _challenge(pid, e):
    h = _hm(pid, e["id"])
    pos = 12 + int(h[:8], 16) % 25                     # T sits at a seeded slot from 12 through 36
    start = 48 - pos
    return h[8:24], pos, e["series"]["buyers"][start:start + 48], start


def guess_view(pid, skip=0, t=None):
    got = load(pid, t)
    pool = sorted(_guessable(got["frame"]), key=lambda e: _hm(pid, e["id"]))
    if not pool:
        return dict(envelope(got), available=False, reason="no_fully_covered_token")
    e = pool[int(skip) % len(pool)]
    cid, _, bins, _ = _challenge(pid, e)
    # no token name, no T, no timestamps: integer slots only
    return dict(envelope(got), available=True, challenge_id=cid, slots=48, bins=bins, total=len(pool),
                unit="distinct buying addresses per hour")


def reveal_view(pid, challenge_id, hour, t=None):
    got = load(pid, t)
    if not 0 <= hour <= 47:
        raise ValueError("hour")
    for e in _guessable(got["frame"]):
        cid, pos, bins, start = _challenge(pid, e)
        if hmac.compare_digest(cid, challenge_id):
            return dict(envelope(got), challenge_id=cid, actual_slot=pos, guess=hour, error_hours=abs(hour - pos),
                        event_id=e["id"], symbol=e["symbol"], name=e["name"], mint=e["mint"], t0=e["t0"],
                        first_slot_utc=e["series"]["start"] + start * 3600, bins=bins)
    raise NotFound()


# ------------------------------------------------------------------ exports

def _safe(cell):
    """Prevent spreadsheet formula injection for text cells."""
    s = "" if cell is None else str(cell)
    return "'" + s if isinstance(cell, str) and s[:1] in ("=", "+", "-", "−", "@", "\t", "\r") else s


def csv_export(pid, raw_filters=None, t=None):
    got, f, s = summary(pid, raw_filters, t)
    env = envelope(got)
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(["level", "key", "value", "n", "detail"])
    rows = [("meta", "publication_id", env["publication_id"], "", ""), ("meta", "mode", env["mode"], "", "SYNTHETIC FIXTURE" if env["mode"] == "fixture" else ""),
            ("meta", "as_of_utc", env["as_of"], "", ""), ("meta", "version", env["version"], "", ""),
            ("meta", "filters", json.dumps(f, sort_keys=True), "", "default" if s["is_default"] else "edited sample"),
            ("meta", "source", SOURCE["text"], "", SOURCE["url"]), ("meta", "note", SOURCE["note"], "", ""),
            ("study", "median_change_distinct_buying_addresses", s["median"], s["n"], "per token; observed around activation"),
            ("study", "tokens_higher", s["higher"], s["n"], ""), ("study", "tokens_lower", s["lower"], s["n"], ""),
            ("study", "tokens_tied", s["ties"], s["n"], ""),
            ("study", "middle50_low", s["middle50"][0] if s["middle50"] else None, s["n"], ""),
            ("study", "middle50_high", s["middle50"][1] if s["middle50"] else None, s["n"], ""),
            ("study", "ci95_low", s["ci95"][0] if s["ci95"] else None, s["n"], s["interval_reason"] or "cluster bootstrap, seed 1729"),
            ("study", "ci95_high", s["ci95"][1] if s["ci95"] else None, s["n"], ""),
            ("study", "repeat_median_rate", s["repeat"]["median_rate"], s["repeat"]["tokens"], "share of new day-one addresses buying again on day two"),
            ("study", "repeat_pooled_rate", s["repeat"]["pooled"]["rate"], s["repeat"]["pooled"]["appeared"], "weighted by address-token pairs"),
            ("study", "timing_median_shifted", s["timing"]["median_shifted"], s["timing"]["n"], "same tokens 72h earlier"),
            ("study", "comparison_adjusted_median", s["comparison"]["adjusted_median"], s["comparison"]["matched_n"], s["comparison"]["reason"] or s["comparison"]["label"])]
    rows += [("exclusion", k, v, "", "") for k, v in s["reasons"].items()]
    rows += [("funnel", x["stage"], x["count"], "", x["label"]) for x in s["funnel"]]
    for p in s["points"]:
        rows.append(("token", p["mint"], p["delta"], "", f"symbol={p['symbol']};before={p['before']};after={p['after']};appeared={p['appeared']};returned={p['returned']}"))
    for r in rows:
        w.writerow([_safe(c) for c in r])
    return buf.getvalue()


def health():
    from .worker import last_heartbeat
    hb = last_heartbeat(db())
    t = now()
    return {"status": "ok", "mode": settings().app_mode, "version": VERSION,
            "worker": {"last_heartbeat": hb, "alive": bool(hb and t - hb < 120)}, "time": t}
