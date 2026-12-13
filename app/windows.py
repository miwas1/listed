"""Event windows. Half-open [lo,hi) in UTC seconds; all day lengths are 86,400 seconds."""
import json
from decimal import Decimal
from statistics import median
from engine.feed import Incomplete
from engine.listed import DAY, measure
from . import jobs
from .collector import BUFFER, capture_trades, find_usable, legs_as_rows
from .db import dumps, tx

OFFSETS = {"S0": -4 * DAY, "S1": -3 * DAY, "P": -2 * DAY, "A": -DAY, "B": 0, "C": DAY,
           "D7": 6 * DAY, "D14": 13 * DAY}
PRIORITY = {"A": 0, "B": 0, "C": 1, "S1": 2, "S0": 2, "P": 3, "D7": 4, "D14": 4}
REFRESH_AFTER = 14 * 3600


def bounds(t0, label):
    lo = t0 + OFFSETS[label]
    return lo, lo + DAY


def mature(t0, label, as_of):
    """A window is pending until its end plus 900 seconds."""
    return bounds(t0, label)[1] + BUFFER <= as_of


def summarize_capture(db, cap, mint, lo):
    """Private per-window summary. Buyer sets stay in the leg table as HMAC tags."""
    base = {"capture": cap["id"], "pages": cap["pages"], "expires": cap["expires"]}
    if cap["state"] == "empty":
        return "empty_review", base
    if cap["state"] == "partial":
        n = db.execute("SELECT COUNT(*),MIN(sec) FROM leg WHERE capture_id=?", (cap["id"],)).fetchone()
        return "capped", dict(base, reason=cap["reason"], legs_seen=n[0], oldest_seen=n[1])
    if cap["state"] != "complete":
        return "error", dict(base, reason=cap["reason"])
    rows = legs_as_rows(db, cap["id"])
    try:
        w = measure(rows, mint, lo)
    except Incomplete as e:
        return "unavailable", dict(base, reason=str(e), legs=len(rows))
    hours_usd = [Decimal(0)] * 24
    priced = True
    buys = sells = 0
    for r in db.execute("SELECT sec,to_mint,volume_usd FROM leg WHERE capture_id=?", (cap["id"],)):
        buys += r["to_mint"] == mint
        sells += r["to_mint"] != mint
        if r["volume_usd"] is None:
            priced = False
        else:
            hours_usd[(r["sec"] - lo) // 3600] += Decimal(r["volume_usd"])
    rt = db.execute("SELECT COUNT(*) FROM (SELECT sig FROM leg WHERE capture_id=? GROUP BY sig "
                    "HAVING SUM(to_mint=?)>0 AND SUM(from_mint=?)>0)", (cap["id"], mint, mint)).fetchone()[0]
    oldest = db.execute("SELECT MIN(sec),MAX(sec) FROM leg WHERE capture_id=?", (cap["id"],)).fetchone()
    struct = window_structure(db, cap["id"], mint)
    return "complete", dict(base, buyers=len(w.buyers), sellers=struct["sellers"], legs=w.legs, buys=buys, sells=sells,
                            gross_usd=format(w.gross_usd, "f") if w.gross_usd is not None else None,
                            buy_usd=struct["buy_usd"], top1_buyer_share=struct["top1_buyer_share"],
                            top5_buyer_share=struct["top5_buyer_share"], pool_breakdown=struct["pool_breakdown"],
                            hours=list(w.hours), hours_usd=[format(x, "f") for x in hours_usd] if priced else None,
                            roundtrip_sigs=rt, oldest=oldest[0], newest=oldest[1])


def window_structure(db, capture_id, mint):
    """Per-window seller count, buyer USD concentration, and per-pool counts. No sender tags returned."""
    sellers, buyer_usd, pools = set(), {}, {}
    buy_priced, total_buy_usd = True, Decimal(0)
    for r in db.execute("SELECT pool,to_mint,from_mint,sender_tag,volume_usd FROM leg WHERE capture_id=?", (capture_id,)):
        is_buy = r["to_mint"] == mint
        is_sell = r["from_mint"] == mint
        p = pools.setdefault(r["pool"], {"legs": 0, "buys": 0, "sells": 0, "usd": Decimal(0), "priced": True})
        p["legs"] += 1
        if is_buy:
            p["buys"] += 1
            if r["volume_usd"] is None:
                buy_priced = False
            else:
                v = Decimal(r["volume_usd"])
                total_buy_usd += v
                buyer_usd[r["sender_tag"]] = buyer_usd.get(r["sender_tag"], Decimal(0)) + v
        if is_sell:
            p["sells"] += 1
            sellers.add(r["sender_tag"])
        if r["volume_usd"] is None:
            p["priced"] = False
        else:
            p["usd"] += Decimal(r["volume_usd"])
    top1 = top5 = buy_usd_str = None
    if buy_priced and total_buy_usd > 0 and buyer_usd:
        ranked = sorted(buyer_usd.values(), reverse=True)
        top1 = round(float(ranked[0] / total_buy_usd), 4)
        top5 = round(float(sum(ranked[:5]) / total_buy_usd), 4) if len(ranked) >= 5 else None
        buy_usd_str = format(total_buy_usd, "f")
    pool_list = [
        {"pool": k, "legs": v["legs"], "buys": v["buys"], "sells": v["sells"],
         "usd": format(v["usd"], "f") if v["priced"] else None}
        for k, v in sorted(pools.items(), key=lambda kv: (-kv[1]["buys"], -kv[1]["legs"], kv[0]))[:8]
    ]
    return {"sellers": len(sellers), "top1_buyer_share": top1, "top5_buyer_share": top5,
            "buy_usd": buy_usd_str, "pool_breakdown": pool_list}


def run_window(db, cg, tag, event_id, subject, anchor, label, max_pages, on_page=None, fresh=False):
    lo, hi = bounds(anchor, label)
    cap = capture_trades(db, cg, subject, lo, hi, tag, max_pages=max_pages, on_page=on_page, fresh=fresh)
    state, summary = summarize_capture(db, cap, subject, lo)
    if state == "empty_review" and not fresh:
        # refetch once before accepting an empty period
        cap = capture_trades(db, cg, subject, lo, hi, tag, max_pages=max_pages, fresh=True)
        state, summary = summarize_capture(db, cap, subject, lo)
        summary["refetched"] = True
    with tx(db):
        db.execute("INSERT INTO event_window(event_id,subject,anchor,label,capture_id,state,summary) VALUES(?,?,?,?,?,?,?) "
                   "ON CONFLICT(event_id,subject,anchor,label) DO UPDATE SET capture_id=excluded.capture_id,"
                   "state=excluded.state,summary=excluded.summary",
                   (event_id, subject, anchor, label, cap["id"], state, dumps(summary)))
    return state


def plan(db, as_of, labels=("A", "B", "C", "S1", "S0", "P", "D7", "D14")):
    """Enqueue missing or soon-to-expire mature windows, round-robin across mints so one busy
    asset cannot consume the budget. Returns the number of jobs added."""
    added = 0
    events = db.execute("SELECT id,mint,t0 FROM activation WHERE status='ok' AND mint IS NOT NULL ORDER BY t0 DESC").fetchall()
    for i, e in enumerate(events):
        for label in labels:
            if not mature(e["t0"], label, as_of):
                continue
            w = db.execute("SELECT w.state,c.expires,c.finished FROM event_window w LEFT JOIN capture c ON c.id=w.capture_id "
                           "WHERE w.event_id=? AND w.subject=? AND w.anchor=? AND w.label=?",
                           (e["id"], e["mint"], e["t0"], label)).fetchone()
            if w and w["expires"] and w["finished"] and as_of - w["finished"] < REFRESH_AFTER:
                continue
            bucket = str(as_of // REFRESH_AFTER)
            args = {"event": e["id"], "subject": e["mint"], "anchor": e["t0"], "label": label,
                    "fresh": bool(w)}
            if jobs.enqueue(db, "window", args, due=as_of + PRIORITY[label] * 600 + i, bucket=bucket):
                added += 1
    return added


def buyer_set(db, capture_id, mint, roundtrips="keep", dust=0):
    """Distinct sender tags on incoming legs. dust aggregates known USD buy volume per
    (signature, sender); a missing amount makes that sensitivity unavailable (None)."""
    where = "capture_id=? AND to_mint=?"
    params = [capture_id, mint]
    if roundtrips == "drop":
        where += (" AND sig NOT IN (SELECT sig FROM leg WHERE capture_id=? GROUP BY sig "
                  "HAVING SUM(to_mint=?)>0 AND SUM(from_mint=?)>0)")
        params += [capture_id, mint, mint]
    if not dust:
        return frozenset(r[0] for r in db.execute(f"SELECT DISTINCT sender_tag FROM leg WHERE {where}", params))
    out, agg = set(), {}
    for r in db.execute(f"SELECT sig,sender_tag,volume_usd FROM leg WHERE {where}", params):
        if r["volume_usd"] is None:
            return None
        k = (r["sig"], r["sender_tag"])
        agg[k] = agg.get(k, Decimal(0)) + Decimal(r["volume_usd"])
    for (sig, tag), v in agg.items():
        if v >= dust:
            out.add(tag)
    return frozenset(out)


def seller_set(db, capture_id, mint, roundtrips="keep", dust=0):
    """Distinct sender tags on outgoing legs (sells). Mirrors buyer_set for sell-the-news checks."""
    where = "capture_id=? AND from_mint=?"
    params = [capture_id, mint]
    if roundtrips == "drop":
        where += (" AND sig NOT IN (SELECT sig FROM leg WHERE capture_id=? GROUP BY sig "
                  "HAVING SUM(to_mint=?)>0 AND SUM(from_mint=?)>0)")
        params += [capture_id, mint, mint]
    if not dust:
        return frozenset(r[0] for r in db.execute(f"SELECT DISTINCT sender_tag FROM leg WHERE {where}", params))
    out, agg = set(), {}
    for r in db.execute(f"SELECT sig,sender_tag,volume_usd FROM leg WHERE {where}", params):
        if r["volume_usd"] is None:
            return None
        k = (r["sig"], r["sender_tag"])
        agg[k] = agg.get(k, Decimal(0)) + Decimal(r["volume_usd"])
    for (sig, tag), v in agg.items():
        if v >= dust:
            out.add(tag)
    return frozenset(out)


def price_median(db, capture_id, mint, lo, hi):
    """Median valid trade price of the event mint's own USD leg: to-price on buys, from-price on sells."""
    vals, excluded = [], 0
    for r in db.execute("SELECT to_mint,from_usd,to_usd FROM leg WHERE capture_id=? AND sec>=? AND sec<?", (capture_id, lo, hi)):
        p = r["to_usd"] if r["to_mint"] == mint else r["from_usd"]
        try:
            d = Decimal(p)
            if d.is_finite() and d > 0:
                vals.append(d)
                continue
        except Exception:
            pass
        excluded += 1
    return (median(vals) if vals else None), len(vals), excluded


def hourly_price_medians(db, capture_id, mint, lo):
    out = []
    for h in range(24):
        m, n, _ = price_median(db, capture_id, mint, lo + h * 3600, lo + (h + 1) * 3600)
        if m is not None:
            out.append(m)
    return out
