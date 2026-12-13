"""Durable job queue: unique dedup key, 120s leases, reclaim, sanitized failure reasons."""
import hashlib
import uuid
from .config import ALGO
from .db import dumps, now, tx

LEASE = 120


def dedup_key(kind, args, bucket="") -> str:
    return hashlib.sha256(dumps([kind, args, ALGO, bucket]).encode()).hexdigest()


def enqueue(db, kind, args, due=None, bucket="") -> str | None:
    """Insert once per (kind, canonical args, code version, refresh period). Returns id or None."""
    jid, t = str(uuid.uuid4()), now()
    with tx(db):
        cur = db.execute(
            "INSERT OR IGNORE INTO job(id,kind,dedup,args,state,created,due) VALUES(?,?,?,?,?,?,?)",
            (jid, kind, dedup_key(kind, args, bucket), dumps(args), "queued", t, due if due is not None else t))
    return jid if cur.rowcount else None


def reclaim(db, t=None) -> int:
    t = t if t is not None else now()
    with tx(db):
        return db.execute("UPDATE job SET state='queued',lease_end=NULL WHERE state='running' AND lease_end<?",
                          (t,)).rowcount


def claim(db, t=None, kinds=None):
    """Lease one due job. Deferred jobs become due again at their next due time."""
    t = t if t is not None else now()
    with tx(db):
        sql = "SELECT * FROM job WHERE state IN ('queued','deferred') AND due<=?"
        params = [t]
        if kinds:
            sql += " AND kind IN (%s)" % ",".join("?" * len(kinds))
            params += list(kinds)
        # light bookkeeping jobs are never starved by long trade windows
        row = db.execute(sql + " ORDER BY (kind='window'),due,created LIMIT 1", params).fetchone()
        if not row:
            return None
        db.execute("UPDATE job SET state='running',lease_end=?,attempts=attempts+1 WHERE id=?",
                   (t + LEASE, row["id"]))
        return dict(row)


def renew(db, jid, t=None):
    t = t if t is not None else now()
    with tx(db):
        db.execute("UPDATE job SET lease_end=? WHERE id=? AND state='running'", (t + LEASE, jid))


def finish(db, jid, state="success", reason=None, due=None):
    """state: success | failed (permanent) | deferred (temporary; retried at due)."""
    with tx(db):
        db.execute("UPDATE job SET state=?,reason=?,lease_end=NULL,due=COALESCE(?,due) WHERE id=?",
                   (state, (reason or "")[:200] or None, due, jid))


def counts(db) -> dict:
    return {r[0]: r[1] for r in db.execute("SELECT state,COUNT(*) FROM job GROUP BY state")}
