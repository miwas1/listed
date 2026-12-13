"""Sampled Solana transaction checks. "Transaction checked" covers only the facts confirmed here.
One RPC check never certifies a cohort, and a sender is an address, never a person."""
import json
from decimal import Decimal
from . import jobs
from .db import dumps, now, tx
from .providers.cg import ProviderError
from .providers.solana import RPC
from .worker import job

PROOF_TTL = 24 * 3600


def pick_samples(db, event_id, mint, t0):
    """Deterministic: earliest timestamp then id. One buy from A, one from B, and a C buy by a repeat sender."""
    caps = {r["label"]: r["capture_id"] for r in db.execute(
        "SELECT label,capture_id FROM event_window WHERE event_id=? AND subject=? AND anchor=? AND state='complete' "
        "AND label IN ('A','B','C')", (event_id, mint, t0))}
    out = []
    first = "SELECT rid,sec,sig,pool,sender_tag FROM leg WHERE capture_id=? AND to_mint=? ORDER BY sec,rid LIMIT 1"
    for label in ("A", "B"):
        if label in caps:
            r = db.execute(first, (caps[label], mint)).fetchone()
            if r:
                out.append((label, "buy", caps[label], r))
    if all(k in caps for k in ("A", "B", "C")):
        r = db.execute(
            "SELECT rid,sec,sig,pool,sender_tag FROM leg WHERE capture_id=? AND to_mint=? AND sender_tag IN "
            "(SELECT sender_tag FROM leg WHERE capture_id=? AND to_mint=? EXCEPT SELECT sender_tag FROM leg WHERE capture_id=? AND to_mint=?) "
            "ORDER BY sec,rid LIMIT 1", (caps["C"], mint, caps["B"], mint, caps["A"], mint)).fetchone()
        if r:
            out.append(("C", "repeat_buy", caps["C"], r))
    return out


def check_transaction(result, sig, mint, sender_tag, tag, sec):
    """Returns (status, slot, checks). Null results or unavailable history stay unverified."""
    if result is None:
        return "unverified", None, {"reason": "not_found_or_history_unavailable"}
    try:
        meta, txn = result["meta"], result["transaction"]
        keys = list(txn["message"]["accountKeys"])
        loaded = meta.get("loadedAddresses") or {}
        keys += list(loaded.get("writable") or []) + list(loaded.get("readonly") or [])
        checks = {"success": meta.get("err") is None,
                  "signature_matches": bool(txn.get("signatures")) and txn["signatures"][0] == sig}
        payer = keys[0]
        checks["sender_is_fee_payer"] = tag(payer) == sender_tag
        pre = {(b["accountIndex"]): b for b in meta.get("preTokenBalances") or [] if b.get("mint") == mint}
        post = {(b["accountIndex"]): b for b in meta.get("postTokenBalances") or [] if b.get("mint") == mint}
        checks["mint_in_token_balances"] = bool(pre or post)
        received = False
        for i, b in post.items():
            if b.get("owner") == payer:
                before = Decimal((pre.get(i, {}).get("uiTokenAmount") or {}).get("amount") or "0")
                if Decimal(b["uiTokenAmount"]["amount"]) - before > 0:
                    received = True
        checks["sender_received_token"] = received
        checks["attribution"] = "owner_and_positive_delta" if received and checks["sender_is_fee_payer"] else "sender_proxy_only"
        bt = result.get("blockTime")
        checks["block_time"] = bt
        checks["block_time_matches_feed"] = bt == sec if bt is not None else None
        slot = result.get("slot")
    except (KeyError, TypeError, IndexError, ValueError):
        return "unverified", None, {"reason": "unexpected_transaction_shape"}
    ok = checks["success"] and checks["signature_matches"] and checks["mint_in_token_balances"]
    return ("checked" if ok else "failed"), slot, checks


def verify_event(db, rpc, tag, event_id, mint, t0, t=None):
    t = t or now()
    done = 0
    for label, role, cap, r in pick_samples(db, event_id, mint, t0):
        old = db.execute("SELECT verified_at,status FROM proof WHERE sig=?", (r["sig"],)).fetchone()
        if old and old["status"] == "checked" and t - old["verified_at"] < PROOF_TTL:
            # re-point a still-valid cached lookup at the current capture
            with tx(db):
                db.execute("UPDATE proof SET detail=json_set(detail,'$.capture',?,'$.event',?,'$.window',?) WHERE sig=?",
                           (cap, event_id, label, r["sig"]))
            continue
        try:
            try:
                res = rpc.get_transaction(r["sig"])
            except ProviderError as e:
                if e.reason != "rpc_error_-32015":
                    raise
                res = rpc.get_transaction(r["sig"], max_version=1)   # unsupported version: raise the ceiling explicitly
            status, slot, checks = check_transaction(res, r["sig"], mint, r["sender_tag"], tag, r["sec"])
        except ProviderError as e:
            if e.kind == "request":
                status, slot, checks = "unverified", None, {"reason": e.reason}
            else:
                raise
        detail = {"capture": cap, "event": event_id, "role": role, "window": label, "sec": r["sec"], "pool": r["pool"], "checks": checks}
        with tx(db):
            db.execute("INSERT INTO proof(sig,slot,tx_index,verified_at,status,detail) VALUES(?,?,NULL,?,?,?) "
                       "ON CONFLICT(sig) DO UPDATE SET slot=excluded.slot,verified_at=excluded.verified_at,"
                       "status=excluded.status,detail=excluded.detail", (r["sig"], slot, t, status, dumps(detail)))
        done += 1
    return done


@job("evidence")
def _evidence(ctx, args, beat):
    if ctx._rpc is None:
        ctx._rpc = RPC(ctx.s.solana_rpc_url, rpm=ctx.s.rpc_rpm)
    verify_event(ctx.db, ctx._rpc, ctx.tag, args["event"], args["mint"], args["t0"])


def plan(db, t):
    n = 0
    for e in db.execute("SELECT a.id,a.mint,a.t0 FROM activation a WHERE a.status='ok' AND EXISTS("
                        "SELECT 1 FROM event_window w WHERE w.event_id=a.id AND w.subject=a.mint AND w.label='B' AND w.state='complete')").fetchall():
        if jobs.enqueue(db, "evidence", {"event": e["id"], "mint": e["mint"], "t0": e["t0"]}, due=t + 30, bucket=str(t // 900)):
            n += 1
    return n
