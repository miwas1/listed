"""Supplementary private inputs: pools per mint (observed pool age) and hourly token candles."""
import json
import uuid
from .collector import TTL, dec
from .db import dumps, tx


def _store(db, resource, address, t, value, variant="v1"):
    cid = str(uuid.uuid4())
    with tx(db):
        db.execute("INSERT INTO capture(id,resource,address,lo,hi,variant,started,finished,expires,pages,state) "
                   "VALUES(?,?,?,?,?,?,?,?,?,1,'complete')", (cid, resource, address, t, t + 1, variant, t, t, t + TTL))
        db.execute("INSERT INTO observation VALUES(?,?,?)", (cid, t, dumps(value)))
    return cid


def latest(db, resource, address, t=None, variant=None):
    sql = ("SELECT c.id,c.expires,o.ts,o.value_json FROM capture c JOIN observation o ON o.capture_id=c.id "
           "WHERE c.resource=? AND c.address=? AND c.state='complete'")
    params = [resource, address]
    if variant:
        sql += " AND c.variant=?"
        params.append(variant)
    if t is not None:
        sql += " AND c.expires>?"
        params.append(t)
    r = db.execute(sql + " ORDER BY o.ts DESC LIMIT 1", params).fetchone()
    return (dict(json.loads(r["value_json"]), _ts=r["ts"], _expires=r["expires"], _capture=r["id"])) if r else None


def iso_sec(s):
    from engine.feed import instant
    try:
        return instant(s)
    except Exception:
        return None


def fetch_pools(db, cg, mint, t):
    """Context for observed pool age. Today's top-pool ranking cannot supply historical share."""
    p = cg.get(f"/onchain/networks/solana/tokens/{mint}/pools", {"include": "base_token,quote_token,dex", "page": 1})
    pools = []
    for row in p.get("data") or []:
        a = row.get("attributes") or {}
        dex = (((row.get("relationships") or {}).get("dex") or {}).get("data") or {}).get("id")
        created = iso_sec(a.get("pool_created_at"))
        if isinstance(a.get("address"), str):
            pools.append({"address": a["address"], "created": created, "dex": str(dex or "")[:40],
                          "name": str(a.get("name") or "")[:60]})
    ages = [x["created"] for x in pools if x["created"]]
    return _store(db, "pools", mint, t, {"pools": pools, "earliest": min(ages) if ages else None})


def fetch_ohlcv(db, cg, mint, t0, t):
    """Diagnostic hourly candles of the provider-selected pool, ending at the last closed UTC hour
    (never later than T+72h). Incomplete candles are dropped downstream."""
    end = min((t // 3600) * 3600, ((t0 + 72 * 3600) // 3600) * 3600)
    p = cg.get(f"/onchain/networks/solana/tokens/{mint}/ohlcv/hour", {
        "aggregate": 1, "limit": 200, "currency": "usd", "include_empty_intervals": "false",
        "include_inactive_source": "true", "before_timestamp": end - 1})
    rows = (((p.get("data") or {}).get("attributes") or {}).get("ohlcv_list")) or []
    out = []
    for c in rows:
        if isinstance(c, list) and len(c) >= 6 and int(c[0]) + 3600 <= end:
            out.append([int(c[0])] + [dec(x) for x in c[1:6]])
    out.sort()
    return _store(db, "ohlcv", mint, t, {"candles": out, "end": end}, variant=f"t0={t0}")


def fetch_holders(db, cg, mint, t):
    """Optional beta daily holder count series from CoinGecko Onchain API."""
    from .providers.cg import ProviderError
    try:
        p = cg.get(f"/onchain/networks/solana/tokens/{mint}/holders_chart", {"days": 30})
    except ProviderError as e:
        if e.kind == "request":
            return _store(db, "holders", mint, t, {"series": [], "unavailable": e.reason})
        raise
    raw = (((p.get("data") or {}).get("attributes") or {}).get("token_holders_list")) or []
    out = []
    for row in raw:
        if not isinstance(row, list) or len(row) < 2:
            continue
        ts_raw, cnt_raw = row[0], row[1]
        ts = iso_sec(ts_raw) if isinstance(ts_raw, str) else None
        if ts is None:
            try:
                ts = int(ts_raw)
                if ts > 10 ** 12:
                    ts //= 1000
            except Exception:
                continue
        try:
            cnt = int(float(cnt_raw))
        except Exception:
            continue
        if ts > 0 and cnt >= 0:
            out.append([ts, cnt])
    out.sort(key=lambda x: x[0])
    # deduplicate by timestamp, keeping the last reported value
    dedup = {}
    for ts, cnt in out:
        dedup[ts] = cnt
    series = [[ts, dedup[ts]] for ts in sorted(dedup)]
    return _store(db, "holders", mint, t, {"series": series})
