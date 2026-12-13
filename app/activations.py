"""Listing register. "Activation" is the Unix second CoinGecko returns in activated_at.
It is not the mint creation time, a launch, an exchange listing or anyone's first exposure."""
import csv
import json
import uuid
from urllib.parse import quote
from .config import ROOT
from .db import dumps, tx

NS = uuid.UUID("6f1d3c2a-7b1e-4b0e-9a57-0d2f5a1c9e11")
B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
PRIORITY = ["stable", "tokenized_asset", "wrapped", "lending_receipt", "community", "protocol"]
CATEGORIES = PRIORITY + ["unknown"]
PRIMARY = ("community", "protocol")


def event_id(coin_id, t0):
    return str(uuid.uuid5(NS, f"{coin_id}|{t0}"))


def valid_mint(s) -> bool:
    """Base58 decoding to exactly 32 bytes. Case is preserved; never lowercase."""
    if not isinstance(s, str) or not 32 <= len(s) <= 44:
        return False
    n = 0
    for ch in s:
        i = B58.find(ch)
        if i < 0:
            return False
        n = n * 58 + i
    pad = len(s) - len(s.lstrip("1"))
    try:
        return len(n.to_bytes((n.bit_length() + 7) // 8, "big")) + pad == 32
    except OverflowError:
        return False


def load_category_map(path=None):
    labels, mints = {}, {}
    with open(path or ROOT / "config" / "categories.csv", newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["category"] not in CATEGORIES:
                raise ValueError("unknown category in map")
            (labels if r["kind"] == "label" else mints)[r["key"]] = r
    return labels, mints


def classify(provider_labels, mint, cmap):
    """Explicit versioned map from observed provider labels plus reviewed overrides keyed by mint.
    Never inferred from a symbol. Ecosystem-only labels stay unknown."""
    labels, mints = cmap
    if mint in mints:
        r = mints[mint]
        return r["category"], r["issuer"] or None, f"override rev {r['revision']} by {r['reviewer']}"
    hits = {labels[x]["category"] for x in provider_labels if x in labels}
    for c in PRIORITY:
        if c in hits:
            return c, None, "provider label map rev 1"
    rest = [x for x in provider_labels if not x.endswith(" Ecosystem") and x not in labels]
    if rest:
        return "protocol", None, "provider label map rev 1 (non-ecosystem label)"
    return "unknown", None, "no classifying label"


def sync_feed(db, cg, t, cmap=None):
    """Poll the rolling 200, join platforms by exact id, keep every row in the funnel."""
    cmap = cmap or load_category_map()
    feed = cg.get("/coins/list/new")
    if not isinstance(feed, list):
        raise ValueError("feed schema")
    listing = cg.get("/coins/list", {"include_platform": "true"})
    plat = {r["id"]: {k: v for k, v in (r.get("platforms") or {}).items() if v} for r in listing}
    ids = []
    for e in feed:
        cid, t0 = e["id"], int(e["activated_at"])
        if not isinstance(cid, str) or not cid or t0 <= 0:
            raise ValueError("feed row")
        eid = event_id(cid, t0)
        ids.append(eid)
        p = plat.get(cid)
        mint, others = (p or {}).get("solana"), sorted(k for k in (p or {}) if k != "solana")
        if p is None or not p:
            status = "unmapped"
        elif not mint:
            status = "non_solana"
        elif not valid_mint(mint):
            status, mint = "invalid_mint", None
        else:
            status = "ok"
        old = db.execute("SELECT * FROM activation WHERE id=?", (eid,)).fetchone()
        note = json.loads(old["source_note"]) if old and old["source_note"] else {}
        if old and old["mint"] and mint and old["mint"] != mint:
            status = "conflict"       # an ID that maps to a different mint is excluded pending verification
        note["platforms"] = others
        with tx(db):
            if old:
                db.execute("UPDATE activation SET last_seen=?,status=CASE WHEN status IN ('duplicate_mint') AND ?='ok' THEN status ELSE ? END,"
                           "mint=COALESCE(mint,?),source_note=?,symbol=?,name=? WHERE id=?",
                           (t, status, status, mint, dumps(note), str(e.get("symbol", ""))[:40], str(e.get("name", ""))[:120], eid))
            else:
                db.execute("INSERT INTO activation(id,coin_id,t0,symbol,name,mint,category,issuer,status,source_note,first_seen,last_seen) "
                           "VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                           (eid, cid, t0, str(e.get("symbol", ""))[:40], str(e.get("name", ""))[:120], mint, "unknown", None,
                            status, dumps(note), t, t))
    # classification: one detail call per Solana event that has not been labelled yet
    for r in db.execute("SELECT * FROM activation WHERE status='ok' AND mint IS NOT NULL").fetchall():
        note = json.loads(r["source_note"] or "{}")
        if "labels" not in note:
            d = cg.get("/coins/" + quote(r["coin_id"], safe=""), {
                "localization": "false", "tickers": "false", "market_data": "false",
                "community_data": "false", "developer_data": "false", "sparkline": "false"})
            note["labels"] = [str(x)[:60] for x in (d.get("categories") or []) if x][:30]
        cat, issuer, why = classify(note["labels"], r["mint"], cmap)
        note["category_source"] = why
        with tx(db):
            db.execute("UPDATE activation SET category=?,issuer=?,source_note=? WHERE id=?", (cat, issuer, dumps(note), r["id"]))
    canonicalize(db)
    # snapshot membership: never refresh an old result's membership in place
    cap = str(uuid.uuid4())
    with tx(db):
        db.execute("INSERT INTO capture(id,resource,address,lo,hi,variant,started,finished,expires,pages,state) "
                   "VALUES(?,?,?,?,?,?,?,?,?,1,'complete')", (cap, "inventory", "coins/list/new", t, t + 1, "v1", t, t, t + 86400))
        db.execute("INSERT INTO observation VALUES(?,?,?)", (cap, t, dumps({"event_ids": ids})))
    return {"recent": len(feed), "snapshot": cap}


def canonicalize(db):
    """Several rows for one mint: keep all, canonical is the earliest (t0, coin id)."""
    seen = {}
    for r in db.execute("SELECT id,mint,status FROM activation WHERE mint IS NOT NULL AND status IN ('ok','duplicate_mint') ORDER BY t0,coin_id").fetchall():
        want = "duplicate_mint" if r["mint"] in seen else "ok"
        seen.setdefault(r["mint"], r["id"])
        if want != r["status"]:
            with tx(db):
                db.execute("UPDATE activation SET status=? WHERE id=?", (want, r["id"]))


def current_inventory(db):
    r = db.execute("SELECT o.ts,o.value_json FROM observation o JOIN capture c ON c.id=o.capture_id "
                   "WHERE c.resource='inventory' ORDER BY o.ts DESC LIMIT 1").fetchone()
    return (r["ts"], set(json.loads(r["value_json"])["event_ids"])) if r else (None, set())
