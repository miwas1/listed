"""Study frame and aggregation. One vote per mint. Nothing here is causal: activity is
"observed around activation". A metric invalid for one event never erases its other results."""
import hashlib
import json
from datetime import datetime, timezone
from decimal import Decimal
from random import Random
from statistics import median
from engine.listed import DAY, Window, pair, q, summarize
from . import context, windows
from .activations import CATEGORIES, PRIMARY, current_inventory
from .config import ALGO

RT = ("keep", "drop")
DUST = (0, 1, 10)
DEFAULT_FILTERS = {"from_day": None, "until_day": None, "class": list(PRIMARY), "multi": 0,
                   "min_before": 0, "drop5": 0, "roundtrips": "keep", "dust": 0, "short": 0}
PUBLIC_WINDOW_KEYS = ("pages", "legs", "buys", "sells", "buyers", "sellers", "gross_usd", "buy_usd",
                      "top1_buyer_share", "top5_buyer_share", "reason", "oldest",
                      "roundtrip_sigs", "legs_seen", "refetched")


def vkey(rt, dust):
    return f"{rt}|{dust}"


def day_of(t):
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%d")


def day_start(day):
    return int(datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp())


def _f(x):
    return float(x) if x is not None else None


def build_event(db, e, as_of):
    note = json.loads(e["source_note"] or "{}")
    ev = {"id": e["id"], "coin_id": e["coin_id"], "symbol": e["symbol"], "name": e["name"], "mint": e["mint"],
          "category": e["category"], "issuer": e["issuer"], "cluster": e["issuer"] or e["mint"] or e["id"],
          "t0": e["t0"], "status": e["status"], "platforms": note.get("platforms", []),
          "labels": note.get("labels", []), "category_source": note.get("category_source"),
          "first_seen": e["first_seen"], "last_seen": e["last_seen"],
          "windows": {}, "pending": [], "variants": {}, "shifted": {}, "volume": None, "price": None,
          "series": None, "candles": [], "peers": [], "adjusted": None, "evidence": [], "expires": None,
          "pool_age_hours": None, "pre_gross": None, "concentration": None, "dex_breakdown": [], "holders": None}
    if e["status"] != "ok" or not e["mint"]:
        return ev
    mint, t0 = e["mint"], e["t0"]
    caps, expires = {}, []
    for label in windows.OFFSETS:
        if not windows.mature(t0, label, as_of):
            ev["pending"].append(label)
            continue
        w = db.execute("SELECT w.state,w.summary,w.capture_id,c.expires FROM event_window w LEFT JOIN capture c ON c.id=w.capture_id "
                       "WHERE w.event_id=? AND w.subject=? AND w.anchor=? AND w.label=?", (e["id"], mint, t0, label)).fetchone()
        if not w:
            ev["windows"][label] = {"state": "not_collected"}
            continue
        s = json.loads(w["summary"] or "{}")
        if w["capture_id"] is None or w["expires"] is None or w["expires"] <= as_of:
            # the cached input expired or was purged before its replacement arrived
            ev["windows"][label] = {"state": "expired"}
            continue
        ev["windows"][label] = dict({k: s[k] for k in PUBLIC_WINDOW_KEYS if k in s}, state=w["state"])
        if w["state"] == "complete":
            caps[label] = (w["capture_id"], s)
            expires.append(w["expires"])

    def win(label, rt, dust):
        if label not in caps:
            return None
        cid, s = caps[label]
        b = windows.buyer_set(db, cid, mint, rt, dust)
        if b is None:
            return None
        return Window(b, s["legs"], None, tuple(s["hours"]))

    def sel(label, rt, dust):
        if label not in caps:
            return None
        return windows.seller_set(db, caps[label][0], mint, rt, dust)

    for rt in RT:
        for dust in DUST:
            w = {l: win(l, rt, dust) for l in ("S0", "S1", "A", "B", "C", "D7", "D14")}
            p = pair(w["A"], w["B"], w["C"])
            if p:
                fresh = w["B"].buyers - w["A"].buyers
                for l in ("D7", "D14"):
                    p[l.lower() + "_returned"] = len(fresh & w[l].buyers) if w[l] is not None else None
                sa, sb = sel("A", rt, dust), sel("B", rt, dust)
                if sa is not None and sb is not None:
                    exited = len(w["A"].buyers & sb)
                    p["sellers_before"] = len(sa)
                    p["sellers_after"] = len(sb)
                    p["sellers_delta"] = len(sb) - len(sa)
                    p["pre_buyers_exited"] = exited
                    p["exit_ratio"] = exited / len(w["A"].buyers) if w["A"].buyers else None
                else:
                    p["sellers_before"] = p["sellers_after"] = p["sellers_delta"] = None
                    p["pre_buyers_exited"] = p["exit_ratio"] = None
            ev["variants"][vkey(rt, dust)] = p
            sp = pair(w["S0"], w["S1"])
            ev["shifted"][vkey(rt, dust)] = {k: sp[k] for k in ("before", "after", "delta")} if sp else None
    # gross observed swap volume: buys and sells, once per leg id; missing values suppress the total
    if "A" in caps and "B" in caps:
        ga, gb = caps["A"][1].get("gross_usd"), caps["B"][1].get("gross_usd")
        if ga is not None and gb is not None:
            ev["volume"] = {"before": ga, "after": gb, "change": format(Decimal(gb) - Decimal(ga), "f")}
        m1, n1, x1 = windows.price_median(db, caps["A"][0], mint, t0 - 3600, t0)
        m2, n2, x2 = windows.price_median(db, caps["B"][0], mint, t0 + 23 * 3600, t0 + DAY)
        ok = n1 >= 3 and n2 >= 3
        ev["price"] = {"before": format(m1, "f") if m1 is not None else None, "after": format(m2, "f") if m2 is not None else None,
                       "n_before": n1, "n_after": n2, "excluded": x1 + x2,
                       "change": float(m2 / m1 - 1) if ok else None,
                       "missing": None if ok else "fewer_than_3_prices",
                       "intervals": [[t0 - 3600, t0], [t0 + 23 * 3600, t0 + DAY]]}
    if "A" in caps:
        ev["pre_gross"] = caps["A"][1].get("gross_usd")
    if "A" in caps or "B" in caps:
        ca = caps["A"][1] if "A" in caps else {}
        cb = caps["B"][1] if "B" in caps else {}
        if any(x is not None for x in (ca.get("top1_buyer_share"), ca.get("top5_buyer_share"),
                                       cb.get("top1_buyer_share"), cb.get("top5_buyer_share"))):
            ev["concentration"] = {
                "before_top1": ca.get("top1_buyer_share"), "before_top5": ca.get("top5_buyer_share"),
                "after_top1": cb.get("top1_buyer_share"), "after_top5": cb.get("top5_buyer_share"),
            }
    # hourly series [T-48h, T+48h): distinct senders per hour counted from scratch; gaps stay gaps
    buyers, usd, states = [], [], []
    for label in ("P", "A", "B", "C"):
        st = ev["windows"].get(label, {}).get("state", "pending" if label in ev["pending"] else "not_collected")
        states.append(st)
        if label in caps:
            buyers += caps[label][1]["hours"]
            usd += caps[label][1].get("hours_usd") or [None] * 24
        else:
            buyers += [None] * 24
            usd += [None] * 24
    ev["series"] = {"start": t0 - 2 * DAY, "buyers": buyers, "usd": usd, "window_states": states}
    pools = context.latest(db, "pools", mint)
    if pools:
        ev["pools"] = len(pools["pools"])
        if pools.get("earliest"):
            ev["earliest_pool"] = pools["earliest"]
            ev["pool_age_hours"] = round((t0 - pools["earliest"]) / 3600, 2)
        expires.append(pools["_expires"])
    # DEX venue breakdown from observed trades in A and B mapped to today's known pools
    pool_dex = {x["address"]: (x.get("dex") or "other") for x in (pools.get("pools") if pools else [])}
    dex_agg = {}
    for label, side in (("A", "before"), ("B", "after")):
        if label not in caps:
            continue
        for row in caps[label][1].get("pool_breakdown") or []:
            dex = pool_dex.get(row["pool"]) or "other"
            d_rec = dex_agg.setdefault(dex, {"dex": dex, "pools": set(), "buys_before": 0, "buys_after": 0,
                                             "sells_before": 0, "sells_after": 0,
                                             "usd_before": Decimal(0), "usd_after": Decimal(0),
                                             "priced_before": True, "priced_after": True})
            d_rec["pools"].add(row["pool"])
            d_rec["buys_" + side] += row.get("buys", 0)
            d_rec["sells_" + side] += row.get("sells", 0)
            if row.get("usd") is None:
                d_rec["priced_" + side] = False
            else:
                d_rec["usd_" + side] += Decimal(row["usd"])
    ev["dex_breakdown"] = [
        {"dex": r["dex"], "pools": len(r["pools"]),
         "buys_before": r["buys_before"], "buys_after": r["buys_after"],
         "sells_before": r["sells_before"], "sells_after": r["sells_after"],
         "usd_before": format(r["usd_before"], "f") if r["priced_before"] and (r["buys_before"] + r["sells_before"]) > 0 else None,
         "usd_after": format(r["usd_after"], "f") if r["priced_after"] and (r["buys_after"] + r["sells_after"]) > 0 else None}
        for r in sorted(dex_agg.values(), key=lambda x: (-(x["buys_after"] + x["buys_before"]), x["dex"]))
    ]
    oh = context.latest(db, "ohlcv", mint, variant=f"t0={t0}")
    if oh:
        # a candle spanning T is excluded from comparisons; flag it for the chart
        ev["candles"] = [[c[0], c[4], c[0] <= t0 < c[0] + 3600] for c in oh["candles"] if t0 - 3 * DAY <= c[0] < t0 + 3 * DAY]
    hl = context.latest(db, "holders", mint)
    if hl and hl.get("series"):
        pts_h = hl["series"]
        bef = [x for x in pts_h if t0 - 2 * DAY <= x[0] <= t0]
        aft = [x for x in pts_h if t0 + DAY <= x[0] <= t0 + 3 * DAY]
        bpt = bef[-1] if bef else None
        apt = aft[0] if aft else None
        chg = (apt[1] - bpt[1]) if (bpt and apt) else None
        pct_chg = (chg / bpt[1]) if (chg is not None and bpt[1] > 0) else None
        near = [x for x in pts_h if t0 - 7 * DAY <= x[0] <= t0 + 14 * DAY]
        if near:
            ev["holders"] = {"before": bpt[1] if bpt else None, "before_ts": bpt[0] if bpt else None,
                             "after": apt[1] if apt else None, "after_ts": apt[0] if apt else None,
                             "change": chg, "pct_change": pct_chg, "series": near}
    for c in db.execute("SELECT * FROM comparison WHERE event_id=? AND version=? AND selected=1 ORDER BY distance,peer_mint",
                        (e["id"], ALGO)).fetchall():
        pre = json.loads(c["pre_json"])
        ev["peers"].append({"mint": c["peer_mint"], "distance": c["distance"], "delta": pre.get("outcome_delta"),
                            "symbol": pre.get("symbol"), "listed_at": pre.get("listed_at"),
                            "pre": {k: pre.get(k) for k in ("age_hours", "gross_usd", "buyers", "price_return")}})
    cmp_note = db.execute("SELECT reason FROM comparison WHERE event_id=? AND version=? AND selected=0 AND peer_mint='-'",
                          (e["id"], ALGO)).fetchone()
    ev["peer_reason"] = cmp_note[0] if cmp_note else None
    d = (ev["variants"].get("keep|0") or {}).get("delta")
    outs = [p["delta"] for p in ev["peers"] if p["delta"] is not None]
    if d is not None and len(outs) >= 2:
        ev["adjusted"] = d - median(outs)
    for label in ("A", "B", "C"):
        if label in caps:
            for pr in db.execute("SELECT p.* FROM proof p WHERE json_extract(p.detail,'$.event')=? AND json_extract(p.detail,'$.window')=? ORDER BY p.sig",
                                 (e["id"], label)).fetchall():
                det = json.loads(pr["detail"])
                ev["evidence"].append({"window": label, "signature": pr["sig"], "slot": pr["slot"], "status": pr["status"],
                                       "verified_at": pr["verified_at"], "sec": det.get("sec"), "role": det.get("role"),
                                       "checks": det.get("checks", {}), "pool": det.get("pool")})
    ev["expires"] = min(expires) if expires else None
    return ev


def build_frame(db, as_of, mode):
    snap_ts, members = current_inventory(db)
    rows = db.execute("SELECT * FROM activation ORDER BY t0 DESC, id").fetchall()
    events = [build_event(db, r, as_of) for r in rows if not members or r["id"] in members]
    exp = [e["expires"] for e in events if e["expires"]]
    return {"mode": mode, "as_of": as_of, "algo": ALGO, "inventory_ts": snap_ts, "events": events,
            "expires": min(exp) if exp else as_of + 3600}


def frame_digest(frame):
    body = frame
    s = json.dumps([[e["id"], e["status"], e["category"], e["windows"], e["variants"], e["shifted"], e["peers"],
                     [x["signature"] + x["status"] for x in e["evidence"]], e["pending"],
                     e.get("concentration"), e.get("holders")] for e in body["events"]],
                   sort_keys=True, default=str)
    return hashlib.sha256(s.encode()).hexdigest()


# ---------------------------------------------------------------- filters

def normalize_filters(raw=None):
    """Explicit defaults; raises ValueError for invalid combinations (API maps this to 422)."""
    f = dict(DEFAULT_FILTERS)
    raw = {k: v for k, v in (raw or {}).items() if v is not None and v != ""}
    unknown = set(raw) - set(f)
    if unknown:
        raise ValueError(f"unknown filter: {sorted(unknown)[0]}")
    for k in ("from_day", "until_day"):
        if k in raw:
            day_start(str(raw[k]))
            f[k] = str(raw[k])
    if f["from_day"] and f["until_day"] and f["from_day"] >= f["until_day"]:
        raise ValueError("from_day must be before until_day")
    if "class" in raw:
        cl = raw["class"].split(",") if isinstance(raw["class"], str) else list(raw["class"])
        if not cl or any(c not in CATEGORIES for c in cl):
            raise ValueError("class")
        f["class"] = sorted(set(cl))
    else:
        f["class"] = sorted(f["class"])
    for k, allowed in (("multi", (0, 1)), ("min_before", (0, 5, 20)), ("drop5", (0, 1)), ("dust", (0, 1, 10)), ("short", (0, 1))):
        if k in raw:
            try:
                v = int(raw[k])
            except (TypeError, ValueError):
                raise ValueError(k) from None
            if v not in allowed:
                raise ValueError(k)
            f[k] = v
    if "roundtrips" in raw:
        if raw["roundtrips"] not in RT:
            raise ValueError("roundtrips")
        f["roundtrips"] = raw["roundtrips"]
    return f


def is_default(f):
    return f == normalize_filters()


BAD = {"capped": "capped", "error": "incomplete", "unavailable": "incomplete", "not_collected": "not_collected",
       "expired": "expired"}


def base_reason(e, f):
    """First reason an event is outside the sample, or None. Order is fixed and documented."""
    if e["status"] != "ok":
        return e["status"]
    if e["category"] not in f["class"]:
        return "category_" + e["category"]
    if e["platforms"] and not f["multi"]:
        return "multi_chain"
    if f["from_day"] and e["t0"] < day_start(f["from_day"]):
        return "outside_dates"
    if f["until_day"] and e["t0"] >= day_start(f["until_day"]):
        return "outside_dates"
    if "B" in e["pending"]:
        return "pending"
    for label in ("A", "B"):
        st = e["windows"].get(label, {}).get("state", "not_collected")
        if st == "empty_review":
            return "no_baseline" if label == "A" else "empty_review"
        if st != "complete":
            return BAD.get(st, "incomplete")
    born = e.get("earliest_pool")
    if not f["short"] and born and born > e["t0"] - DAY:
        return "short_baseline"          # the oldest pool seen is under 24h old at T: the "day before" is not a full day
    v = e["variants"].get(vkey(f["roundtrips"], f["dust"]))
    if v is None:
        return "dust_unavailable"
    if v["before"] < f["min_before"]:
        return "below_min_before"
    return None


def select(frame, f):
    """Returns (included events, {event_id: reason}, notes). Tie-breaks are fixed by mint."""
    reasons, inc, notes = {}, [], {}
    for e in frame["events"]:
        r = base_reason(e, f)
        if r:
            reasons[e["id"]] = r
        else:
            inc.append(e)
    if f["drop5"]:
        priced = [e for e in inc if e["pre_gross"] is not None]
        if len(priced) < 10:
            notes["drop5"] = "the 'remove the five most-traded tokens' rule is off because fewer than ten tokens have a dollar value on every trade"
        else:
            top = sorted(priced, key=lambda e: (-Decimal(e["pre_gross"]), e["mint"]))[:5]
            for e in top:
                reasons[e["id"]] = "top5_pre_volume"
            ids = {e["id"] for e in top}
            inc = [e for e in inc if e["id"] not in ids]
    return sorted(inc, key=lambda e: e["mint"]), reasons, notes


def _dist(vals):
    return {"n": len(vals), "median": median(vals) if vals else None,
            "middle50": [q(vals, .25), q(vals, .75)] if vals else None,
            "higher": sum(v > 0 for v in vals), "lower": sum(v < 0 for v in vals), "ties": sum(v == 0 for v in vals)}


CLASS_LABELS = {
    "community": "Community", "protocol": "Protocol", "stable": "Stablecoin",
    "lending_receipt": "Lending / staking receipt", "tokenized_asset": "Tokenized asset",
    "wrapped": "Wrapped", "unknown": "Unclassified",
}


def _group_stats(items, vk, key, label):
    vs = [e["variants"][vk] for e in items]
    deltas = [v["delta"] for v in vs]
    pos = [v["delta"] / v["before"] for v in vs if v["before"] > 0]
    rep = [v["repeat_ratio"] for v in vs if v.get("repeat_ratio") is not None]
    ex = [v["exit_ratio"] for v in vs if v.get("exit_ratio") is not None]
    new_sh = [v["appeared"] / v["after"] for v in vs if v["after"] > 0]
    return {
        "key": key, "label": label, "n": len(items),
        "higher": sum(d > 0 for d in deltas), "lower": sum(d < 0 for d in deltas), "ties": sum(d == 0 for d in deltas),
        "median_delta": median(deltas) if deltas else None,
        "middle50": [q(deltas, 0.25), q(deltas, 0.75)] if deltas else None,
        "median_pct": median(pos) if pos else None,
        "repeat_n": len(rep), "median_repeat": median(rep) if rep else None,
        "exit_n": len(ex), "median_exit": median(ex) if ex else None,
        "median_new_share": median(new_sh) if new_sh else None,
    }


def _age_bucket(age_h):
    if age_h is None:
        return "unknown"
    if age_h < 72:
        return "lt3d"
    if age_h < 14 * 24:
        return "3_14d"
    if age_h < 30 * 24:
        return "14_30d"
    return "30d_plus"


def _size_bucket(before):
    if before < 25:
        return "lt25"
    if before < 150:
        return "25_149"
    return "ge150"


def _subgroups(inc, f, vk):
    by_class = []
    for c in f["class"]:
        grp = [e for e in inc if e["category"] == c]
        if grp or c in PRIMARY:
            by_class.append(_group_stats(grp, vk, c, CLASS_LABELS.get(c, c)))
    age_defs = [("lt3d", "Trading for under 3 days"), ("3_14d", "Trading for 3–14 days"), ("14_30d", "Trading for 14–30 days"), ("30d_plus", "Trading for 30+ days"), ("unknown", "Trading age unknown")]
    by_pool_age = []
    for key, label in age_defs:
        grp = [e for e in inc if _age_bucket(e.get("pool_age_hours")) == key]
        if key != "unknown" or grp:
            by_pool_age.append(_group_stats(grp, vk, key, label))
    size_defs = [("lt25", "Under 25 buyers the day before"), ("25_149", "25–149 buyers the day before"), ("ge150", "150+ buyers the day before")]
    by_prior_buyers = [_group_stats([e for e in inc if _size_bucket(e["variants"][vk]["before"]) == key], vk, key, label)
                       for key, label in size_defs]
    return {"by_class": by_class, "by_pool_age": by_pool_age, "by_prior_buyers": by_prior_buyers}


def date_cluster_interval(records, seed=1729, draws=2000):
    groups = {}
    for r in records:
        groups.setdefault(r["day"], []).append(r["delta"])
    blocks = [groups[k] for k in sorted(groups)]
    if len(records) < 20 or len(blocks) < 10:
        return None
    rng, samples = Random(seed), []
    for _ in range(draws):
        samples.append(median([v for _ in blocks for v in rng.choice(blocks)]))
    return [q(samples, .025), q(samples, .975)]


def tier(n):
    return "funnel" if n == 0 else "cases" if n < 5 else "pilot" if n < 20 else "distribution"


def peak_hour(e):
    """Busiest buying hour within 24h either side of the listing, as hours from the listing (-24..+23).

    Negative means before the listing. None unless every hour of the day before and the day after is
    complete and at least one wallet bought. Ties go to the earliest hour. Used by the study curve and by
    the per-token lookup, so both always agree.
    """
    ser = (e.get("series") or {}).get("buyers")
    if not ser or len(ser) != 96:
        return None
    win_ab = ser[24:72]
    if any(x is None for x in win_ab) or max(win_ab) <= 0:
        return None
    return win_ab.index(max(win_ab)) - 24


def headline(s):
    n, t = s["n"], s["tier"]
    if t == "funnel":
        return ("No listing in this sample has full data for the day before and the day after yet.",
                "The list below shows where each recent listing stands.")
    if t == "cases":
        return (f"Only {n} listing{'s' if n != 1 else ''} can be measured so far, so read {'them' if n != 1 else 'it'} one by one.",
                "Group results are held back until at least five tokens qualify.")
    d = s["median"]
    word = "more" if s["higher"] > s["lower"] else "fewer" if s["lower"] > s["higher"] else "split"
    count = s["higher"] if word == "more" else s["lower"]
    h = (f"{count} of {n} tokens had {word} buying wallets in the day after CoinGecko listed them than in the day before."
         if word != "split" else
         f"Of {n} tokens, {s['higher']} had more buying wallets and {s['lower']} had fewer in the day after CoinGecko listed them.")
    move = "did not change" if d == 0 else f"{'gained' if d > 0 else 'lost'} {abs(d):g} buying wallets"
    sub = (f"The typical token (the median) {move}. "
           f"The middle half of tokens changed by {s['middle50'][0]:+g} to {s['middle50'][1]:+g}.").replace("-", "\u2212")
    if t == "pilot":
        sub += f" This is a small sample of {n} tokens: a first look, not a general rule."
    return h, sub


def aggregate(frame, raw_filters=None):
    f = normalize_filters(raw_filters)
    vk = vkey(f["roundtrips"], f["dust"])
    inc, reasons, notes = select(frame, f)
    recs = [{"mint": e["mint"], "cluster": e["cluster"], "delta": e["variants"][vk]["delta"], "day": day_of(e["t0"])} for e in inc]
    core = summarize([{k: r[k] for k in ("mint", "cluster", "delta")} for r in recs])
    deltas = [r["delta"] for r in recs]
    out = dict(core)
    out.update(lower=sum(v < 0 for v in deltas), ties=sum(v == 0 for v in deltas), tier=tier(len(deltas)))
    out["interval_reason"] = None if core["ci95"] else ("small_sample" if core["n"] < 20 else "too_few_clusters") if core["n"] else "no_events"
    loo = core["leave_one_out"]
    med = core["median"]
    out["sign_flips"] = bool(loo and med and ((med > 0 and loo[0] <= 0) or (med < 0 and loo[1] >= 0)))
    out["date_cluster_ci95"] = date_cluster_interval(recs)
    pos = [e for e in inc if e["variants"][vk]["before"] > 0]
    out["pct"] = {"n": len(pos), "zero_baseline": len(inc) - len(pos),
                  "median": median([e["variants"][vk]["delta"] / e["variants"][vk]["before"] for e in pos]) if pos else None}
    # repeat buying: median of per-mint rates, plus a pooled address-token-pair measure
    rr = [e for e in inc if e["variants"][vk]["repeat_ratio"] is not None]
    F, R = sum(e["variants"][vk]["appeared"] for e in rr), sum(e["variants"][vk]["returned"] for e in rr)
    out["repeat"] = {"tokens": len(rr), "median_rate": median([e["variants"][vk]["repeat_ratio"] for e in rr]) if rr else None,
                     "pooled": {"returned": R, "appeared": F, "rate": R / F if F else None,
                                "label": "weighted by address-token pairs"},
                     "unavailable": len(inc) - len(rr)}
    # buyer turnover: how much of the day-after buying came from addresses absent the day before
    tv = [(e["variants"][vk]["appeared"] / e["variants"][vk]["after"], e["variants"][vk]["delta"]) for e in inc if e["variants"][vk]["after"] > 0]
    dec = [x for x in tv if x[1] < 0]
    out["turnover"] = {"tokens": len(tv), "median_new_share": median([x[0] for x in tv]) if tv else None,
                       "majority_new": sum(x[0] > 0.5 for x in tv), "decliners": len(dec),
                       "decliners_majority_new": sum(x[0] > 0.5 for x in dec),
                       "no_post_buyers": len(inc) - len(tv),
                       "definition": "share of day-after buying addresses that did not buy in the prior 24 hours"}
    for key in ("d7", "d14"):
        dd = [e for e in inc if e["variants"][vk].get(key + "_returned") is not None and e["variants"][vk]["appeared"] > 0]
        fd = sum(e["variants"][vk]["appeared"] for e in dd)
        rd = sum(e["variants"][vk][key + "_returned"] for e in dd)
        out["repeat"][key] = {
            "tokens": len(dd),
            "median_rate": median([e["variants"][vk][key + "_returned"] / e["variants"][vk]["appeared"] for e in dd]) if dd else None,
            "pooled": {"returned": rd, "appeared": fd, "rate": rd / fd if fd else None, "label": "weighted by address-token pairs"},
        }
    # selling activity & "sell-the-news" pre-buyer exit rate (distinct sellers and Buyers_A ∩ Sellers_B)
    sv = [e["variants"][vk] for e in inc if e["variants"][vk].get("sellers_delta") is not None]
    sd = [v["sellers_delta"] for v in sv]
    ex = [v for v in sv if v.get("exit_ratio") is not None]
    ex_num = sum(v["pre_buyers_exited"] for v in ex)
    ex_den = sum(v["before"] for v in ex)
    out["selling"] = {
        "tokens": len(sv),
        "median_sellers_delta": median(sd) if sd else None,
        "sellers_higher": sum(x > 0 for x in sd),
        "sellers_lower": sum(x < 0 for x in sd),
        "sellers_ties": sum(x == 0 for x in sd),
        "exit_tokens": len(ex),
        "median_exit_rate": median([v["exit_ratio"] for v in ex]) if ex else None,
        "pooled": {"exited": ex_num, "pre_buyers": ex_den, "rate": ex_num / ex_den if ex_den else None,
                   "label": "weighted by address-token pairs"},
        "definition": "share of day-before buying addresses that sold the token during the day after activation",
    }
    # buyer USD volume concentration (top-5 and top-1 buying address share, default variant context)
    c_bef = [e["concentration"]["before_top5"] for e in inc if (e.get("concentration") or {}).get("before_top5") is not None]
    c_aft = [e["concentration"]["after_top5"] for e in inc if (e.get("concentration") or {}).get("after_top5") is not None]
    c_top1 = [e["concentration"]["after_top1"] for e in inc if (e.get("concentration") or {}).get("after_top1") is not None]
    out["concentration"] = {
        "before_n": len(c_bef), "before_median_top5": median(c_bef) if c_bef else None,
        "after_n": len(c_aft), "after_median_top5": median(c_aft) if c_aft else None,
        "after_top1_n": len(c_top1), "after_median_top1": median(c_top1) if c_top1 else None,
        "definition": "share of priced buy USD volume coming from the top 5 distinct buying addresses (tokens with >=5 buyers and all buys priced)",
    }
    # DEX venue summary across eligible tokens
    dex_tot = {}
    for e in inc:
        for row in e.get("dex_breakdown") or []:
            dr = dex_tot.setdefault(row["dex"], {"dex": row["dex"], "tokens": 0, "buys_before": 0, "buys_after": 0})
            dr["tokens"] += 1
            dr["buys_before"] += row.get("buys_before", 0)
            dr["buys_after"] += row.get("buys_after", 0)
    out["dex_summary"] = sorted(dex_tot.values(), key=lambda x: (-x["buys_after"], -x["tokens"], x["dex"]))
    # daily holder count trajectory around T (optional beta CoinGecko series)
    hl_ok = [e["holders"] for e in inc if (e.get("holders") or {}).get("change") is not None]
    hl_chg = [h["change"] for h in hl_ok]
    hl_pct = [h["pct_change"] for h in hl_ok if h.get("pct_change") is not None]
    out["holders"] = dict(
        _dist(hl_chg),
        median_pct=median(hl_pct) if hl_pct else None,
        definition="change in daily holder count from last snapshot at/before T to first snapshot >=24h after T",
    )
    # cohort aggregate event-time curve across [T-48h, T+48h)
    base_means = {}
    peak_hours = []
    for e in inc:
        ser = (e.get("series") or {}).get("buyers")
        if not ser or len(ser) != 96:
            continue
        win_a = ser[24:48]
        if all(x is not None for x in win_a):
            s_a = sum(win_a)
            if s_a > 0:
                base_means[e["id"]] = s_a / 24.0
        ph = peak_hour(e)
        if ph is not None:
            peak_hours.append(ph)
    curve_hours = []
    for i in range(96):
        raw = [e["series"]["buyers"][i] for e in inc if (e.get("series") or {}).get("buyers") and len(e["series"]["buyers"]) == 96 and e["series"]["buyers"][i] is not None]
        idx = [e["series"]["buyers"][i] / base_means[e["id"]] for e in inc if e["id"] in base_means and e["series"]["buyers"][i] is not None]
        curve_hours.append({
            "hour": i - 48, "n": len(raw),
            "median": round(float(median(raw)), 2) if raw else None,
            "p25": round(float(q(raw, 0.25)), 2) if raw else None,
            "p75": round(float(q(raw, 0.75)), 2) if raw else None,
            "idx_n": len(idx),
            "idx_median": round(float(median(idx)), 3) if idx else None,
            "idx_p25": round(float(q(idx, 0.25)), 3) if idx else None,
            "idx_p75": round(float(q(idx, 0.75)), 3) if idx else None,
        })
    out["event_curve"] = {
        "hours": curve_hours,
        "peak_n": len(peak_hours),
        "peak_before": sum(h < 0 for h in peak_hours),
        "peak_after": sum(h >= 0 for h in peak_hours),
        "peak_median_hour": round(float(median(peak_hours)), 1) if peak_hours else None,
    }
    # side-by-side subgroup breakdowns (respecting active filters)
    out["subgroups"] = _subgroups(inc, f, vk)
    vol = [float(e["volume"]["change"]) for e in inc if e["volume"]]
    out["volume"] = dict(_dist(vol), unit="USD gross observed swap volume, per token")
    pr = [e["price"]["change"] for e in inc if e["price"] and e["price"]["change"] is not None]
    out["price"] = dict(_dist(pr), unit="ratio, later median trade price / earlier - 1")
    # timing check: same tokens, event shifted back 72 hours; windows do not overlap A or B
    both = [e for e in inc if e["shifted"].get(vk)]
    act = [e["variants"][vk]["delta"] for e in both]
    shf = [e["shifted"][vk]["delta"] for e in both]
    out["timing"] = {"n": len(both), "median_actual": median(act) if act else None,
                     "median_shifted": median(shf) if shf else None,
                     "median_difference": median([a - b for a, b in zip(act, shf)]) if act else None,
                     "actual_larger": sum(a > b for a, b in zip(act, shf)),
                     "shifted_higher": sum(b > 0 for b in shf),
                     "reason": None if len(both) >= 5 else "too_few_tokens_with_both_periods"}
    # matched later-listed peers (second layer; never invalidates the descriptive study)
    matched = [e for e in inc if e["adjusted"] is not None] if is_default_variant(f) else []
    reuse = {}
    for e in matched:
        for p in e["peers"]:
            reuse[p["mint"]] = reuse.get(p["mint"], 0) + 1
    out["comparison"] = {"matched_n": len(matched),
                         "adjusted_median": median([e["adjusted"] for e in matched]) if len(matched) >= 5 else None,
                         "raw_median_matched": median([e["variants"][vk]["delta"] for e in matched]) if len(matched) >= 5 else None,
                         "peer_reuse_max": max(reuse.values()) if reuse else 0, "distinct_peers": len(reuse),
                         "label": "later listed peers (selected on eventual listing)",
                         "reason": None if len(matched) >= 5 else ("variant_not_supported" if not is_default_variant(f) else "insufficient_peers")}
    # sensitivity: plausible empty post-event periods treated as zero
    alt = [e for e in frame["events"] if reasons.get(e["id"]) == "empty_review" and e["variants"].get(vk) is None
           and e["windows"].get("A", {}).get("state") == "complete"]
    alt_d = deltas + [-(e["windows"]["A"].get("buyers") or 0) for e in alt]
    out["sensitivity"] = {"empty_post_as_zero": {"added": len(alt), "n": len(alt_d), "median": median(alt_d) if alt_d else None}}
    # funnel reconciles at every level
    ev = frame["events"]
    sol = [e for e in ev if e["status"] in ("ok", "duplicate_mint", "conflict")]
    canon = [e for e in ev if e["status"] == "ok"]
    cand = [e for e in canon if e["category"] in f["class"] and (f["multi"] or not e["platforms"])]
    mature_ = [e for e in cand if "B" not in e["pending"]]
    out["funnel"] = [
        {"stage": "recent_rows", "label": "Recent CoinGecko listings we looked at", "count": len(ev)},
        {"stage": "solana_mapped", "label": "On Solana, with a known token address", "count": len(sol)},
        {"stage": "unique_mints", "label": "Counted once, with no duplicates", "count": len(canon)},
        {"stage": "candidates", "label": "The token types this study covers", "count": len(cand)},
        {"stage": "mature", "label": "Listed more than a day ago", "count": len(mature_)},
        {"stage": "complete_pairs", "label": "Full data for the day before and the day after", "count": len(inc)},
        {"stage": "followup", "label": "Full data for the second day too", "count": len(rr)}]
    rc = {}
    for r in reasons.values():
        rc[r] = rc.get(r, 0) + 1
    out["reasons"] = dict(sorted(rc.items()))
    assert len(inc) + len(reasons) == len(ev)
    out["headline"], out["subhead"] = headline(out)
    out["points"] = [{"event_id": e["id"], "symbol": e["symbol"], "name": e["name"], "mint": e["mint"], "t0": e["t0"],
                      "category": e["category"], "pool_age_hours": e.get("pool_age_hours"),
                      **{k: e["variants"][vk].get(k) for k in ("before", "after", "delta", "appeared", "returned", "repeat_ratio",
                                                               "d7_returned", "d14_returned", "sellers_before", "sellers_after",
                                                               "sellers_delta", "pre_buyers_exited", "exit_ratio")},
                      "volume_before": e["volume"]["before"] if e["volume"] else None,
                      "volume_after": e["volume"]["after"] if e["volume"] else None,
                      "price_change": e["price"]["change"] if e["price"] else None,
                      "shifted_delta": e["shifted"][vk]["delta"] if e["shifted"].get(vk) else None,
                      "adjusted": e["adjusted"],
                      "top5_buyer_share_after": (e.get("concentration") or {}).get("after_top5"),
                      "holders_change": (e.get("holders") or {}).get("change"),
                      "holders_pct": (e.get("holders") or {}).get("pct_change"),
                      "evidence_checked": sum(1 for x in e.get("evidence", []) if x["status"] == "checked")} for e in inc]
    out["contributing"] = {"delta": [e["id"] for e in inc], "repeat": [e["id"] for e in rr],
                           "timing": [e["id"] for e in both], "comparison": [e["id"] for e in matched]}
    t0s = [e["t0"] for e in ev]
    out["coverage"] = {"earliest_activation": min(t0s) if t0s else None, "latest_activation": max(t0s) if t0s else None,
                       "sample_earliest": min((e["t0"] for e in inc), default=None),
                       "sample_latest": max((e["t0"] for e in inc), default=None),
                       "note": "This covers the 200 coins CoinGecko added most recently when the study ran. It is not every listing ever."}
    out["filters"], out["is_default"], out["notes"] = f, is_default(f), notes
    out["metric"] = "change_in_distinct_buying_senders"
    return out


def is_default_variant(f):
    return f["roundtrips"] == "keep" and f["dust"] == 0


def weekly(frame):
    """Most recent seven complete UTC activation dates whose latest activation has had 48h plus buffer."""
    as_of = frame["as_of"]
    H = ((as_of - 2 * DAY - 900) // DAY) * DAY
    lo = H - 7 * DAY
    t0s = [e["t0"] for e in frame["events"]]
    partial = not t0s or min(t0s) > lo
    f = {"from_day": day_of(lo), "until_day": day_of(H)}
    s = aggregate(frame, f)
    return {"from_day": f["from_day"], "until_day": f["until_day"], "partial_coverage": partial, "summary": s}
