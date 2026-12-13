"""Resumable, validated trade captures. One leg per (capture_id, provider id).
A capture is consumable only after its terminal page (explicit null cursor)."""
import hashlib
import hmac
import re
import uuid
from decimal import Decimal, InvalidOperation
from engine.feed import Incomplete, instant
from .db import dumps, now, tx
from .providers.cg import ProviderError

MINT_RE = re.compile(r"[1-9A-HJ-NP-Za-km-z]{32,44}")
VARIANT = "solana|tokens|anomalous=false|schema=1"
TTL = 24 * 3600
BUFFER = 900


def tagger(key: bytes):
    def tag(sender):
        if not isinstance(sender, str) or not sender.strip():
            return None
        return hmac.new(key, sender.encode(), hashlib.sha256).hexdigest()
    return tag


def dec(v):
    """Canonical finite decimal string or None. Never an SQLite REAL."""
    if v is None:
        return None
    try:
        d = Decimal(str(v))
    except InvalidOperation:
        return None
    return format(d, "f") if d.is_finite() else None


def _norm(rid, a, mint, lo, hi, tag):
    sec = instant(a["block_timestamp"])
    if not lo <= sec < hi:
        raise Incomplete("window_mismatch")
    if a.get("is_anomalous", False) is not False:
        raise Incomplete("unexpected_anomaly_flag")
    src, to = a["from_token_address"], a["to_token_address"]
    sig, pool = a["tx_hash"], a["pool_address"]
    for v in (src, to, sig, pool):
        if not isinstance(v, str) or not v:
            raise Incomplete("leg_schema")
    if (to == mint) == (src == mint):
        raise Incomplete("leg_mint_mismatch")
    row = (rid, sec, sig, pool, tag(a.get("tx_from_address")), src, to,
           dec(a.get("price_from_in_usd")), dec(a.get("price_to_in_usd")), dec(a.get("volume_in_usd")))
    return row + (hashlib.sha256(dumps(row).encode()).hexdigest(),)


def find_usable(db, mint, lo, hi, t=None, variant=VARIANT):
    t = t if t is not None else now()
    return db.execute(
        "SELECT * FROM capture WHERE resource='trades' AND address=? AND lo=? AND hi=? AND variant=? "
        "AND state IN ('complete','empty') AND expires>? ORDER BY finished DESC LIMIT 1",
        (mint, lo, hi, variant, t)).fetchone()


def capture_trades(db, cg, mint, lo, hi, tag, max_pages=160, on_page=None, fresh=False):
    """Returns the capture row (state complete|empty|partial|error). Raises ProviderError for
    temporary/access/budget problems, leaving a resumable 'running' capture behind."""
    if not MINT_RE.fullmatch(mint) or not (isinstance(lo, int) and isinstance(hi, int) and 0 < hi - lo <= 30 * 86400):
        raise ValueError("mint or range")
    if cg.clock() < hi + BUFFER:
        raise ValueError("window not mature")
    if not fresh:
        done = find_usable(db, mint, lo, hi, int(cg.clock()))
        if done:
            return done
    cap = db.execute("SELECT * FROM capture WHERE resource='trades' AND address=? AND lo=? AND hi=? AND variant=? "
                     "AND state='running' AND expires>? ORDER BY started DESC LIMIT 1",
                     (mint, lo, hi, VARIANT, int(cg.clock()))).fetchone()
    if cap is None:
        cid, t = str(uuid.uuid4()), int(cg.clock())
        with tx(db):
            db.execute("INSERT INTO capture(id,resource,address,lo,hi,variant,started,expires,state) "
                       "VALUES(?,?,?,?,?,?,?,?, 'running')", (cid, "trades", mint, lo, hi, VARIANT, t, t + TTL))
        cursor, pages = None, 0
    else:
        cid, cursor, pages = cap["id"], cap["cursor"], cap["pages"]

    def close(state, reason=None):
        with tx(db):
            db.execute("UPDATE capture SET state=?,reason=?,finished=?,cursor=NULL WHERE id=?",
                       (state, reason, int(cg.clock()), cid))
        return db.execute("SELECT * FROM capture WHERE id=?", (cid,)).fetchone()

    path = f"/onchain/networks/solana/tokens/{mint}/trades/range"
    while True:
        if pages >= max_pages:
            return close("partial", "page_cap")
        params = {"from": lo, "to": hi - 1, "per_page": 300, "include_anomalous": "false"}
        if cursor is not None:
            params["cursor"] = cursor
        try:
            payload = cg.get(path, params)
        except ProviderError as e:
            if e.kind == "request":
                # a rejected or expired cursor needs a fresh capture from page one; never combine attempts
                return close("error", "cursor_rejected" if cursor is not None else e.reason)
            raise
        try:
            rows = payload["data"]
            meta = payload.get("meta")
            if not isinstance(rows, list) or not isinstance(meta, dict) or "next_cursor" not in meta:
                raise Incomplete("missing_meta")
            nxt = meta["next_cursor"]
            if nxt is not None and (not isinstance(nxt, str) or not nxt):
                raise Incomplete("cursor_invalid")
            legs = []
            for row in rows:
                rid, a = row["id"], row["attributes"]
                if not isinstance(rid, str) or not rid or not isinstance(a, dict):
                    raise Incomplete("bad_row")
                legs.append(_norm(rid, a, mint, lo, hi, tag))
        except Incomplete as e:
            return close("error", str(e))
        except (KeyError, TypeError, ValueError, AttributeError):
            return close("error", "trade_schema")
        chash = hashlib.sha256(("" if cursor is None else cursor).encode()).hexdigest()
        nhash = hashlib.sha256(nxt.encode()).hexdigest() if nxt is not None else None
        try:
            with tx(db):
                if nhash and db.execute("SELECT 1 FROM page WHERE capture_id=? AND request_cursor_hash=?",
                                        (cid, nhash)).fetchone():
                    raise Incomplete("cursor_repeated")
                if nxt is not None and nxt == cursor:
                    raise Incomplete("cursor_repeated")
                if not rows and nxt is not None and pages > 0:
                    raise Incomplete("empty_page_with_continuation")
                for leg in legs:
                    old = db.execute("SELECT fingerprint FROM leg WHERE capture_id=? AND rid=?", (cid, leg[0])).fetchone()
                    if old:
                        if old[0] != leg[-1]:
                            raise Incomplete("conflicting_id")
                        continue   # identical duplicate is safe to skip
                    db.execute("INSERT INTO leg VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", (cid,) + leg)
                pages += 1
                db.execute("INSERT INTO page VALUES(?,?,?,?,?)", (cid, pages, chash, len(rows), int(cg.clock())))
                db.execute("UPDATE capture SET cursor=?,pages=? WHERE id=?", (nxt, pages, cid))
        except Incomplete as e:
            return close("error", str(e))
        if on_page:
            on_page(pages)
        if nxt is None:
            n = db.execute("SELECT COUNT(*) FROM leg WHERE capture_id=?", (cid,)).fetchone()[0]
            return close("complete" if n else "empty")
        cursor = nxt


def legs_as_rows(db, capture_id):
    """Kernel input: provider id -> attributes, with the HMAC tag standing in for tx_from_address."""
    from datetime import datetime, timezone
    out = {}
    for r in db.execute("SELECT * FROM leg WHERE capture_id=?", (capture_id,)):
        out[r["rid"]] = {
            "block_timestamp": datetime.fromtimestamp(r["sec"], timezone.utc).isoformat(),
            "to_token_address": r["to_mint"], "from_token_address": r["from_mint"],
            "tx_from_address": r["sender_tag"], "volume_in_usd": r["volume_usd"],
            "tx_hash": r["sig"], "pool_address": r["pool"],
            "price_from_in_usd": r["from_usd"], "price_to_in_usd": r["to_usd"]}
    return out


def normalized_dump(db, capture_id):
    return [tuple(r) for r in db.execute(
        "SELECT rid,sec,sig,pool,sender_tag,from_mint,to_mint,from_usd,to_usd,volume_usd,fingerprint "
        "FROM leg WHERE capture_id=? ORDER BY rid", (capture_id,))]
