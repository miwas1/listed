"""Later-listed peers: tokens from the same feed whose own activation falls after the event's
measurement span, with demonstrable trading history at T. This selects on eventual listing and is
labelled so. Features use pre-T data only and are stored before any outcome is requested."""
import json
from math import log1p
from engine.listed import DAY
from engine.peers import Pre, rank
from . import context, jobs, windows
from .activations import PRIMARY
from .config import ALGO
from .db import dumps, tx

MAX_CANDIDATES = 8


def _win(db, event_id, subject, anchor, label):
    r = db.execute("SELECT state,summary,capture_id FROM event_window WHERE event_id=? AND subject=? AND anchor=? AND label=?",
                   (event_id, subject, anchor, label)).fetchone()
    return (r["state"], json.loads(r["summary"] or "{}"), r["capture_id"]) if r else (None, {}, None)


def pre_vector(db, event_id, mint, category, issuer, anchor, earliest_pool):
    """Pre-T features only, or None with a reason."""
    state, s, cap = _win(db, event_id, mint, anchor, "A")
    if state != "complete":
        return None, "pre_window_" + (state or "missing")
    if s.get("gross_usd") is None:
        return None, "pre_volume_unpriced"
    if not earliest_pool or earliest_pool > anchor - DAY:
        return None, "no_documented_age"
    hp = windows.hourly_price_medians(db, cap, mint, anchor - DAY)
    if len(hp) < 2:
        return None, "pre_price_too_sparse"
    return Pre(mint, category, issuer, (anchor - earliest_pool) / 3600, float(s["gross_usd"]), int(s["buyers"]),
               float(hp[-1] / hp[0] - 1)), None


def _note(db, event_id, reason):
    with tx(db):
        db.execute("INSERT INTO comparison(event_id,peer_mint,version,distance,pre_json,reason,selected) VALUES(?,?,?,NULL,'{}',?,0) "
                   "ON CONFLICT(event_id,peer_mint,version) DO UPDATE SET reason=excluded.reason", (event_id, "-", ALGO, reason))


def advance(db, e, all_events, t):
    """Idempotent state machine for one event. Returns jobs enqueued."""
    eid, mint, T = e["id"], e["mint"], e["t0"]
    if db.execute("SELECT 1 FROM comparison WHERE event_id=? AND version=? AND selected=1", (eid, ALGO)).fetchone():
        return _outcomes(db, e, t)
    pools = context.latest(db, "pools", mint)
    subject, why = pre_vector(db, eid, mint, e["category"], e["issuer"], T, (pools or {}).get("earliest"))
    if subject is None:
        _note(db, eid, why)
        return 0
    cands = []
    for p in all_events:
        if p["mint"] == mint or p["category"] != e["category"] or p["t0"] <= T + 2 * DAY + 900:
            continue                                   # its own activation must not fall inside the span
        if p["issuer"] and p["issuer"] == e["issuer"]:
            continue
        pp = context.latest(db, "pools", p["mint"])
        born = (pp or {}).get("earliest")
        if not born or born > T - DAY:                 # must have a pre-existing pool with a documented age
            continue
        age = (T - born) / 3600
        if max(age, subject.age_hours) + 1 > 3 * (min(age, subject.age_hours) + 1):
            continue
        cands.append((abs(log1p(age) - log1p(subject.age_hours)), p["mint"], p, born))
    cands = sorted(cands, key=lambda c: (c[0], c[1]))[:MAX_CANDIDATES]
    if not cands:
        _note(db, eid, "no_candidates_with_history_at_T")
        return 0
    added, vectors, waiting = 0, [], 0
    for _, pm, p, born in cands:
        state, _, _ = _win(db, eid, pm, T, "A")
        if state is None:
            added += bool(jobs.enqueue(db, "window", {"event": eid, "subject": pm, "anchor": T, "label": "A", "peer": True},
                                       due=t + 3600, bucket="peer"))
            waiting += 1
            continue
        v, _ = pre_vector(db, eid, pm, p["category"], p["issuer"], T, born)
        if v:
            vectors.append((v, p))
    if waiting:
        _note(db, eid, "awaiting_peer_pre_windows")
        return added
    chosen = rank(subject, [v for v, _ in vectors])
    if len(chosen) < 2:
        _note(db, eid, "insufficient_matches")
        return 0
    by = {v.mint: (v, p) for v, p in vectors}
    with tx(db):
        for d, pm in chosen:                            # features and ids are frozen before outcomes exist
            v, p = by[pm]
            db.execute("INSERT OR IGNORE INTO comparison(event_id,peer_mint,version,distance,pre_json,reason,selected) VALUES(?,?,?,?,?,NULL,1)",
                       (eid, pm, ALGO, d, dumps({"age_hours": round(v.age_hours, 2), "gross_usd": v.gross_usd, "buyers": v.buyers,
                                                 "price_return": v.price_return, "symbol": p["symbol"], "listed_at": p["t0"],
                                                 "subject": {"age_hours": round(subject.age_hours, 2), "gross_usd": subject.gross_usd,
                                                             "buyers": subject.buyers, "price_return": subject.price_return}})))
        db.execute("DELETE FROM comparison WHERE event_id=? AND peer_mint='-' AND version=?", (eid, ALGO))
    return _outcomes(db, e, t)


def _outcomes(db, e, t):
    added = 0
    for c in db.execute("SELECT peer_mint,pre_json FROM comparison WHERE event_id=? AND version=? AND selected=1", (e["id"], ALGO)).fetchall():
        pre = json.loads(c["pre_json"])
        if pre.get("outcome_delta") is not None:
            continue
        sb, b, _ = _win(db, e["id"], c["peer_mint"], e["t0"], "B")
        sa, a, _ = _win(db, e["id"], c["peer_mint"], e["t0"], "A")
        if sb is None:
            added += bool(jobs.enqueue(db, "window", {"event": e["id"], "subject": c["peer_mint"], "anchor": e["t0"], "label": "B", "peer": True},
                                       due=t + 3600, bucket="peer"))
        elif sb == "complete" and sa == "complete":
            pre["outcome_delta"] = b["buyers"] - a["buyers"]
            with tx(db):
                db.execute("UPDATE comparison SET pre_json=? WHERE event_id=? AND peer_mint=? AND version=?",
                           (dumps(pre), e["id"], c["peer_mint"], ALGO))
        elif sb != "complete":
            pre["outcome_state"] = sb                   # never replaced with a convenient winner
            with tx(db):
                db.execute("UPDATE comparison SET pre_json=? WHERE event_id=? AND peer_mint=? AND version=?",
                           (dumps(pre), e["id"], c["peer_mint"], ALGO))
    return added


def plan(db, t):
    ev = [dict(r) for r in db.execute("SELECT * FROM activation WHERE status='ok' AND mint IS NOT NULL ORDER BY t0").fetchall()]
    n = 0
    for e in ev:
        if e["category"] not in PRIMARY or not windows.mature(e["t0"], "B", t):
            continue
        sa, _, _ = _win(db, e["id"], e["mint"], e["t0"], "A")
        sb, _, _ = _win(db, e["id"], e["mint"], e["t0"], "B")
        if sa == "complete" and sb == "complete":
            n += advance(db, e, ev, t)
    return n
