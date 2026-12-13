"""Read-only public projections of a publication. No provider is ever called from here.
One aggregate service feeds the screen, the CSV and the card so they always agree."""
import csv
import hashlib
import hmac
import io
import json
import re
from datetime import datetime, timezone
from functools import lru_cache
from urllib.parse import urlencode
from xml.sax.saxutils import escape as xml_escape
from . import card, study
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


@lru_cache(maxsize=12)
def _frame(pid):
    r = db().execute("SELECT * FROM publication WHERE id=? AND mode=?", (pid, settings().app_mode)).fetchone()
    if not r:
        return None
    meta_f = json.loads(r["filters"] or "{}")
    row = {k: r[k] for k in ("id", "mode", "as_of", "expires", "version", "created")}
    row["digest"] = meta_f.get("digest")
    return {"row": row, "frame": json.loads(r["body"])}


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
    digest = got["row"].get("digest") or study.frame_digest(got["frame"])
    out = dict(envelope(got), digest=digest, summary=s,
               baseline={"n": base["n"], "median": base["median"], "higher": base["higher"],
                         "lower": base["lower"], "ties": base["ties"]},
               filter_options={"class": study.CATEGORIES, "min_before": [0, 5, 20], "dust": [0, 1, 10],
                               "roundtrips": list(study.RT), "multi": [0, 1], "drop5": [0, 1], "short": [0, 1]},
               weekly={"from_day": w["from_day"], "until_day": w["until_day"], "partial_coverage": w["partial_coverage"],
                       "available": w["summary"]["n"] > 0, "n": w["summary"]["n"]})
    return out


def studies_view(t=None):
    """Archive of unexpired immutable publications for the current mode, newest first."""
    t = t or now()
    mode = settings().app_mode
    rows = db().execute(
        "SELECT id FROM publication WHERE mode=? AND expires>? ORDER BY created DESC LIMIT 12",
        (mode, t)).fetchall()
    default_key = json.dumps(study.normalize_filters(), sort_keys=True)
    items = []
    for r in rows:
        got = _frame(r["id"])
        if not got:
            continue
        s = _agg(r["id"], default_key)
        row = got["row"]
        digest = row.get("digest") or study.frame_digest(got["frame"])
        items.append({
            "publication_id": row["id"], "as_of": row["as_of"], "expires": row["expires"],
            "created": row["created"], "version": row["version"], "digest": digest,
            "headline": s["headline"], "subhead": s["subhead"], "tier": s["tier"],
            "n": s["n"], "higher": s["higher"], "lower": s["lower"], "ties": s["ties"], "median": s["median"],
            "repeat_pooled_rate": s["repeat"]["pooled"]["rate"], "repeat_median_rate": s["repeat"]["median_rate"],
            "turnover_median_new_share": s["turnover"]["median_new_share"],
            "exit_median_rate": (s.get("selling") or {}).get("median_exit_rate"),
            "sample_earliest": s["coverage"]["sample_earliest"], "sample_latest": s["coverage"]["sample_latest"],
        })
    return {"mode": mode, "version": VERSION, "source": SOURCE, "count": len(items), "studies": items}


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


def _match(e, ql, low):
    """How a listing matches a lookup, best first; None when it does not. Token addresses are case-sensitive."""
    sym, name, cid, mint = e["symbol"].lower(), e["name"].lower(), e["coin_id"].lower(), e["mint"] or ""
    if mint and ql == mint:
        return 0, "address"
    if low == sym:
        return 1, "ticker"
    if sym.startswith(low):
        return 2, "ticker"
    if name.startswith(low) or any(w.startswith(low) for w in name.replace("-", " ").split()):
        return 3, "name"
    if mint and len(ql) >= 4 and mint.startswith(ql):
        return 4, "address"
    if low in name or low in sym:
        return 5, "name"
    if low in cid:
        return 6, "coin_id"
    if mint and len(ql) >= 6 and ql in mint:
        return 7, "address"
    return None


def search_view(pid, q="", limit=8, t=None):
    """Look up any listing in a study. Each result carries the study's answer for that one token:
    how its buying wallets changed and whether its busiest hour came before or after the listing.
    Always uses the standard rules, so a token's answer here matches its own page."""
    got, f, _ = summary(pid, None, t)
    _, reasons, _ = study.select(got["frame"], f)
    events = got["frame"]["events"]
    ql = (q or "").strip()
    low = ql.lower()
    out = dict(envelope(got), query=ql, searched=len(events), total=0, measured=0, rush_before=0, hint=None, results=[])
    if len(ql) < 2:
        out["hint"] = "type_more"
        return out
    hits = []
    for e in events:
        m = _match(e, ql, low)
        if m:
            hits.append((m[0], e["id"] in reasons, -e["t0"], e["id"], m[1], e))
    hits.sort(key=lambda h: h[:4])
    rows = []
    for _, _, _, _, kind, e in hits:
        v = (e.get("variants") or {}).get("keep|0")
        ph = study.peak_hour(e) if v else None
        rows.append({
            "event_id": e["id"], "coin_id": e["coin_id"], "symbol": e["symbol"], "name": e["name"], "mint": e["mint"],
            "t0": e["t0"], "category": e["category"], "included": e["id"] not in reasons, "reason": reasons.get(e["id"]),
            "before": v["before"] if v else None, "after": v["after"] if v else None, "delta": v["delta"] if v else None,
            "new_share": (v["appeared"] / v["after"]) if v and v["after"] else None,
            "peak_hour": ph, "timing": None if ph is None else "before" if ph < 0 else "after", "match": kind})
    out.update(total=len(rows), measured=sum(r["timing"] is not None for r in rows),
               rush_before=sum(r["timing"] == "before" for r in rows),
               hint=None if rows else "no_match", results=rows[:max(1, min(int(limit), 50))])
    return out


EVENT_KEYS = ("id", "coin_id", "symbol", "name", "mint", "category", "issuer", "t0", "status", "platforms", "labels",
              "category_source", "windows", "pending", "variants", "shifted", "volume", "price", "series", "candles",
              "peers", "peer_reason", "adjusted", "evidence", "pool_age_hours", "earliest_pool", "pools", "first_seen", "last_seen",
              "concentration", "dex_breakdown", "holders")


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
                       "pools": "/onchain/networks/solana/tokens/{mint}/pools",
                       "holders": "/onchain/networks/solana/tokens/{mint}/holders_chart",
                       "evidence": "Solana RPC getTransaction (finalized)"}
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
    digest = got["row"].get("digest") or study.frame_digest(got["frame"])
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(["level", "key", "value", "n", "detail"])
    selling = s.get("selling") or {}
    rows = [("meta", "publication_id", env["publication_id"], "", ""), ("meta", "study_digest_sha256", digest, "", ""),
            ("meta", "mode", env["mode"], "", "SYNTHETIC FIXTURE" if env["mode"] == "fixture" else ""),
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
            ("study", "repeat_d7_median_rate", (s["repeat"].get("d7") or {}).get("median_rate"), (s["repeat"].get("d7") or {}).get("tokens"), "day 7 repeat buying"),
            ("study", "repeat_d14_median_rate", (s["repeat"].get("d14") or {}).get("median_rate"), (s["repeat"].get("d14") or {}).get("tokens"), "day 14 repeat buying"),
            ("study", "sell_the_news_median_exit_rate", selling.get("median_exit_rate"), selling.get("exit_tokens"), "share of day-before buyers selling on listing day"),
            ("study", "timing_median_shifted", s["timing"]["median_shifted"], s["timing"]["n"], "same tokens 72h earlier"),
            ("study", "comparison_adjusted_median", s["comparison"]["adjusted_median"], s["comparison"]["matched_n"], s["comparison"]["reason"] or s["comparison"]["label"])]
    rows += [("exclusion", k, v, "", "") for k, v in s["reasons"].items()]
    rows += [("funnel", x["stage"], x["count"], "", x["label"]) for x in s["funnel"]]
    for p in s["points"]:
        rows.append(("token", p["mint"], p["delta"], "", f"symbol={p['symbol']};before={p['before']};after={p['after']};appeared={p['appeared']};returned={p['returned']}"))
    for r in rows:
        w.writerow([_safe(c) for c in r])
    return buf.getvalue()


def tokens_csv_export(pid, raw_filters=None, t=None):
    """Flat tidy per-token CSV for Excel, Pandas, and R workflows."""
    got, f, s = summary(pid, raw_filters, t)
    by_id = {e["id"]: e for e in got["frame"]["events"]}
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    cols = [
        "event_id", "coin_id", "symbol", "name", "mint", "category", "t0_utc", "pool_age_hours",
        "before", "after", "delta", "appeared", "returned", "repeat_ratio", "d7_returned", "d14_returned",
        "sellers_before", "sellers_after", "sellers_delta", "pre_buyers_exited", "exit_ratio",
        "volume_before_usd", "volume_after_usd", "price_change", "shifted_delta", "adjusted_delta",
        "top5_buyer_share_after", "holders_change", "holders_pct", "evidence_checked",
    ]
    w.writerow(cols)
    for p in s["points"]:
        ev = by_id.get(p["event_id"]) or {}
        t0_iso = datetime.fromtimestamp(p["t0"], timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        row = [
            p["event_id"], ev.get("coin_id", ""), p["symbol"], p["name"], p["mint"], p["category"], t0_iso, p.get("pool_age_hours"),
            p["before"], p["after"], p["delta"], p["appeared"], p["returned"], p["repeat_ratio"],
            p.get("d7_returned"), p.get("d14_returned"),
            p.get("sellers_before"), p.get("sellers_after"), p.get("sellers_delta"),
            p.get("pre_buyers_exited"), p.get("exit_ratio"),
            p.get("volume_before"), p.get("volume_after"), p.get("price_change"),
            p.get("shifted_delta"), p.get("adjusted"),
            p.get("top5_buyer_share_after"), p.get("holders_change"), p.get("holders_pct"),
            p.get("evidence_checked"),
        ]
        w.writerow([_safe(c) for c in row])
    return buf.getvalue()


def _iso_utc(ts):
    return datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def feed_xml(origin, t=None):
    """Atom 1.0 feed of published studies for journalists and research desks."""
    origin = origin.rstrip("/")
    arch = studies_view(t)
    items = arch["studies"]
    updated = _iso_utc(items[0]["as_of"]) if items else _iso_utc(t or now())
    lines = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<feed xmlns="http://www.w3.org/2005/Atom">',
        f'  <id>{xml_escape(origin)}/feed.xml</id>',
        '  <title>Listed · Solana CoinGecko Activation Studies</title>',
        '  <subtitle>Repeatable on-chain studies of Solana buying addresses around CoinGecko activations. Data by CoinGecko API.</subtitle>',
        f'  <link href="{xml_escape(origin)}/feed.xml" rel="self" type="application/atom+xml"/>',
        f'  <link href="{xml_escape(origin)}/" rel="alternate" type="text/html"/>',
        f'  <updated>{updated}</updated>',
    ]
    for it in items:
        link = f"{origin}/study/{it['publication_id']}"
        tag = "[SYNTHETIC] " if arch["mode"] == "fixture" else ""
        title = f"{tag}{it['headline']}"
        summary_txt = (
            f"{it['subhead']} "
            f"{it['higher']} tokens had more buying wallets, {it['ties']} the same and {it['lower']} fewer ({it['n']} tokens in all). "
            f"Fingerprint (SHA-256): {it['digest'][:16]}."
        )
        lines += [
            '  <entry>',
            f'    <id>urn:listed:study:{xml_escape(it["publication_id"])}</id>',
            f'    <title>{xml_escape(title)}</title>',
            f'    <link href="{xml_escape(link)}" rel="alternate" type="text/html"/>',
            f'    <updated>{_iso_utc(it["as_of"])}</updated>',
            f'    <summary>{xml_escape(summary_txt)}</summary>',
            '  </entry>',
        ]
    lines.append('</feed>\n')
    return "\n".join(lines)


_STUDY_RE = re.compile(r"^/(?:embed/)?study/([0-9a-f-]{36})$")
_EVENT_RE = re.compile(r"^/(?:embed/)?study/([0-9a-f-]{36})/event/([0-9a-f-]{36})$")


def og_meta(path, query_params, origin, t=None):
    """Dynamic Open Graph / Twitter Card metadata for HTML routes. Never calls external providers."""
    origin = origin.rstrip("/")
    default = {
        "title": "Listed · what happens to buying when a Solana token is listed",
        "description": "Listed counts the wallets buying a Solana token the day before and the day after CoinGecko lists it. Open any token, change the rules, and check the trades on Solana.",
        "image": None,
        "url": origin + path,
    }
    try:
        m_ev = _EVENT_RE.match(path)
        if m_ev:
            pid, eid = m_ev.group(1), m_ev.group(2)
            ev_v = event_view(pid, eid, t)
            f = card.event_card_fields(ev_v, ev_v, origin)
            chg = f"{f['delta']:+d}" if f["delta"] is not None else "n/a"
            return {
                "title": f"{f['title']} · Listed",
                "description": f"Before: {f['before']} · After: {f['after']} buying wallets (change {chg}). {f['activated']}. Sample trades checked on Solana.",
                "image": f"{origin}/api/v1/studies/{pid}/events/{eid}/card.png",
                "url": f"{origin}/study/{pid}/event/{eid}",
            }
        m_st = _STUDY_RE.match(path)
        pid = m_st.group(1) if m_st else (latest_id(t) if path in ("/", "/guess", "/history", "/search") else None)
        if pid:
            raw_f = {k: query_params[k] for k in study.DEFAULT_FILTERS if k in query_params}
            if query_params.get("week") == "1":
                got_w = load(pid, t)
                w = study.weekly(got_w["frame"])
                raw_f = {"from_day": w["from_day"], "until_day": w["until_day"]}
            got, f, s = summary(pid, raw_f, t)
            q_str = card._query(f)
            if path == "/guess":
                return {
                    "title": "Guess the listing · Listed",
                    "description": "A real Solana token with its name hidden: pick the hour CoinGecko listed it, then see if you beat always picking the tallest bar.",
                    "image": f"{origin}/api/v1/studies/{pid}/card.png",
                    "url": f"{origin}/guess",
                }
            if path == "/search":
                return {
                    "title": "Look up a token · Listed",
                    "description": "Did the buying rush come before the CoinGecko listing? Look up any recently listed Solana token by name, ticker or address.",
                    "url": f"{origin}/search",
                    "image": f"{origin}/api/v1/studies/{pid}/card.png" if pid else None,
                }
            if path == "/history":
                return {
                    "title": "Earlier studies · Listed",
                    "description": "Every published Listed study of buying around CoinGecko listings of Solana tokens. Studies are never edited after publishing.",
                    "image": f"{origin}/api/v1/studies/{pid}/card.png",
                    "url": f"{origin}/history",
                }
            return {
                "title": f"Listed · {s['headline']}",
                "description": s["subhead"],
                "image": f"{origin}/api/v1/studies/{pid}/card.png{q_str}",
                "url": f"{origin}/study/{pid}{q_str}" if m_st else f"{origin}/",
            }
    except (NotFound, Gone, Unavailable, ValueError):
        pass
    return default


def health():
    from .worker import last_heartbeat
    hb = last_heartbeat(db())
    t = now()
    return {"status": "ok", "mode": settings().app_mode, "version": VERSION,
            "worker": {"last_heartbeat": hb, "alive": bool(hb and t - hb < 120)}, "time": t}
