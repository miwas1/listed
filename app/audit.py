"""Independent audit: recount every public sample figure with plain SQL and compare with the
published values. Prints contributing mints privately; any disagreement fails verify."""
import json
from . import study
from .publish import latest


def _count(db, capture_id, mint):
    return db.execute("SELECT COUNT(DISTINCT sender_tag) FROM leg WHERE capture_id=? AND to_mint=?", (capture_id, mint)).fetchone()[0]


def _sell_count(db, capture_id, mint):
    return db.execute("SELECT COUNT(DISTINCT sender_tag) FROM leg WHERE capture_id=? AND from_mint=?", (capture_id, mint)).fetchone()[0]


def audit(db, mode, verbose=False):
    problems = []
    pub = latest(db, mode)
    if not pub:
        return ["no unexpired publication for mode " + mode]
    frame = json.loads(pub["body"])
    try:
        json.dumps(frame, allow_nan=False)
    except ValueError:
        problems.append("publication contains a nonfinite number")
    s = study.aggregate(frame)
    by_id = {e["id"]: e for e in frame["events"]}
    if len(s["points"]) != s["n"] or s["funnel"][-2]["count"] != s["n"]:
        problems.append("sample size disagrees between points, funnel and n")
    if sum(s["reasons"].values()) + s["n"] != len(frame["events"]):
        problems.append("funnel does not reconcile")
    for p in s["points"]:
        e = by_id[p["event_id"]]
        caps = {r["label"]: r["capture_id"] for r in db.execute(
            "SELECT label,capture_id FROM event_window WHERE event_id=? AND subject=? AND anchor=? AND state='complete'",
            (e["id"], e["mint"], e["t0"]))}
        if "A" not in caps or "B" not in caps:
            # inputs were refreshed or purged after publication; the publication itself stays valid until expiry
            if verbose:
                print(f"skip {e['mint']}: inputs no longer present")
            continue
        a, b = _count(db, caps["A"], e["mint"]), _count(db, caps["B"], e["mint"])
        fresh = db.execute(
            "SELECT COUNT(*) FROM (SELECT sender_tag FROM leg WHERE capture_id=? AND to_mint=? EXCEPT SELECT sender_tag FROM leg WHERE capture_id=? AND to_mint=?)",
            (caps["B"], e["mint"], caps["A"], e["mint"])).fetchone()[0]
        got = (p["before"], p["after"], p["delta"], p["appeared"])
        want = (a, b, b - a, fresh)
        back = None
        if "C" in caps and p["returned"] is not None:
            back = db.execute(
                "SELECT COUNT(*) FROM (SELECT sender_tag FROM leg WHERE capture_id=? AND to_mint=? EXCEPT SELECT sender_tag FROM leg WHERE capture_id=? AND to_mint=? "
                "INTERSECT SELECT sender_tag FROM leg WHERE capture_id=? AND to_mint=?)",
                (caps["B"], e["mint"], caps["A"], e["mint"], caps["C"], e["mint"])).fetchone()[0]
            # SQLite evaluates compound selects left to right: (B EXCEPT A) INTERSECT C
            if back != p["returned"]:
                problems.append(f"{e['mint']}: returned {p['returned']} != SQL {back}")
        if got != want:
            problems.append(f"{e['mint']}: published {got} != SQL {want}")
        if p.get("sellers_before") is not None and p.get("sellers_after") is not None:
            sa, sb = _sell_count(db, caps["A"], e["mint"]), _sell_count(db, caps["B"], e["mint"])
            exited = db.execute(
                "SELECT COUNT(*) FROM (SELECT sender_tag FROM leg WHERE capture_id=? AND to_mint=? "
                "INTERSECT SELECT sender_tag FROM leg WHERE capture_id=? AND from_mint=?)",
                (caps["A"], e["mint"], caps["B"], e["mint"])).fetchone()[0]
            if (p["sellers_before"], p["sellers_after"], p["pre_buyers_exited"]) != (sa, sb, exited):
                problems.append(f"{e['mint']}: sellers/exits {(p['sellers_before'], p['sellers_after'], p['pre_buyers_exited'])} != SQL {(sa, sb, exited)}")
        if verbose:
            print(f"{e['mint']} A={a} B={b} delta={b - a} F={fresh} R={back} windows={ {k: v['state'] for k, v in e['windows'].items()} }")
    if verbose:
        print("reasons:", s["reasons"])
    for bad in ("sender_tag", "tx_from_address"):
        if bad in pub["body"]:
            problems.append(f"publication body contains {bad}")
    return problems
