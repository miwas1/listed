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
PUBLIC_WINDOW_KEYS = ("pages", "legs", "buys", "sells", "buyers", "gross_usd", "reason", "oldest",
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
          "pool_age_hours": None, "pre_gross": None}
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

    for rt in RT:
        for dust in DUST:
            w = {l: win(l, rt, dust) for l in ("S0", "S1", "A", "B", "C", "D7", "D14")}
            p = pair(w["A"], w["B"], w["C"])
            if p:
                fresh = w["B"].buyers - w["A"].buyers
                for l in ("D7", "D14"):
                    p[l.lower() + "_returned"] = len(fresh & w[l].buyers) if w[l] is not None else None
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
    oh = context.latest(db, "ohlcv", mint, variant=f"t0={t0}")
    if oh:
        # a candle spanning T is excluded from comparisons; flag it for the chart
        ev["candles"] = [[c[0], c[4], c[0] <= t0 < c[0] + 3600] for c in oh["candles"] if t0 - 3 * DAY <= c[0] < t0 + 3 * DAY]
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
                     [x["signature"] + x["status"] for x in e["evidence"]], e["pending"]] for e in body["events"]],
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
            notes["drop5"] = "disabled: fewer than ten eligible priced rows"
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


def headline(s):
    n, t = s["n"], s["tier"]
    if t == "funnel":
        return ("No listing in this sample has a complete before-and-after pair yet.",
                "The coverage funnel below shows where each recent listing stands.")
    if t == "cases":
        return (f"Only {n} listing{'s' if n != 1 else ''} can be measured so far; read them as individual cases.",
                "Group statistics are withheld below five tokens.")
    d = s["median"]
    word = "rose" if s["higher"] > s["lower"] else "fell" if s["lower"] > s["higher"] else "split evenly"
    count = s["higher"] if word == "rose" else s["lower"] if word == "fell" else s["ties"]
    h = (f"Buying activity {word} for {count} of {n} tokens during the day after activation."
         if word != "split evenly" else
         f"Buying activity rose for {s['higher']} and fell for {s['lower']} of {n} tokens during the day after activation.")
    sub = (f"Median change in distinct buying addresses, observed around activation: {d:+g} per token "
           f"(middle 50%: {s['middle50'][0]:+g} to {s['middle50'][1]:+g}).")
    if t == "pilot":
        sub += f" Descriptive pilot, N={n}; no generalization."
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
        out["repeat"][key] = {"tokens": len(dd), "median_rate": median([e["variants"][vk][key + "_returned"] / e["variants"][vk]["appeared"] for e in dd]) if dd else None}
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
        {"stage": "recent_rows", "label": "Recent CoinGecko activations in the snapshot", "count": len(ev)},
        {"stage": "solana_mapped", "label": "Mapped to a Solana mint", "count": len(sol)},
        {"stage": "unique_mints", "label": "Unique, unambiguous mints", "count": len(canon)},
        {"stage": "candidates", "label": "In the selected classes and platforms", "count": len(cand)},
        {"stage": "mature", "label": "Day-after window has closed", "count": len(mature_)},
        {"stage": "complete_pairs", "label": "Complete before and after windows", "count": len(inc)},
        {"stage": "followup", "label": "Second-day window also complete", "count": len(rr)}]
    rc = {}
    for r in reasons.values():
        rc[r] = rc.get(r, 0) + 1
    out["reasons"] = dict(sorted(rc.items()))
    assert len(inc) + len(reasons) == len(ev)
    out["headline"], out["subhead"] = headline(out)
    out["points"] = [{"event_id": e["id"], "symbol": e["symbol"], "name": e["name"], "mint": e["mint"], "t0": e["t0"],
                      "category": e["category"], **{k: e["variants"][vk][k] for k in ("before", "after", "delta", "appeared", "returned", "repeat_ratio")},
                      "volume_before": e["volume"]["before"] if e["volume"] else None,
                      "volume_after": e["volume"]["after"] if e["volume"] else None,
                      "price_change": e["price"]["change"] if e["price"] else None,
                      "shifted_delta": e["shifted"][vk]["delta"] if e["shifted"].get(vk) else None,
                      "adjusted": e["adjusted"],
                      "evidence_checked": sum(1 for x in e.get("evidence", []) if x["status"] == "checked")} for e in inc]
    out["contributing"] = {"delta": [e["id"] for e in inc], "repeat": [e["id"] for e in rr],
                           "timing": [e["id"] for e in both], "comparison": [e["id"] for e in matched]}
    t0s = [e["t0"] for e in ev]
    out["coverage"] = {"earliest_activation": min(t0s) if t0s else None, "latest_activation": max(t0s) if t0s else None,
                       "sample_earliest": min((e["t0"] for e in inc), default=None),
                       "sample_latest": max((e["t0"] for e in inc), default=None),
                       "note": "Current rolling list of the latest 200 CoinGecko activations at the run time; not every historical listing."}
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
