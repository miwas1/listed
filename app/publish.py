"""Immutable publications. A crashed refresh leaves the last valid publication readable until expiry."""
import json
import uuid
from . import evidence, jobs, peers, study
from .config import VERSION, settings
from .db import dumps, now, tx
from .worker import job

KEEP_EXPIRED = 3 * 86400


def latest(db, mode, t=None, include_expired=False):
    t = t or now()
    sql = "SELECT * FROM publication WHERE mode=?" + ("" if include_expired else " AND expires>?") + " ORDER BY created DESC LIMIT 1"
    return db.execute(sql, (mode,) if include_expired else (mode, t)).fetchone()


def publish(db, mode, t=None, force=False):
    """Build, validate, then commit. Returns (publication id | None, note)."""
    t = t or now()
    frame = study.build_frame(db, t, mode)
    if not frame["events"]:
        return None, "no_inventory"
    digest = study.frame_digest(frame)
    cur = latest(db, mode, t)
    if cur and not force and json.loads(cur["filters"]).get("digest") == digest and cur["expires"] - t > 24 * 3600:
        return None, "unchanged"
    summary = study.aggregate(frame)                      # validation: funnel must reconcile
    study.weekly(frame)
    if cur and not force and summary["n"] < 0.8 * json.loads(cur["filters"]).get("n", 0):
        return None, "degraded_inputs"                    # a lagging refresh never replaces a usable result
    # A publication holds derived counts only (no trades, no addresses). It stays readable for a fixed
    # period so shared links survive; the raw inputs behind it still expire within 24 hours.
    frame["inputs_expire"] = frame["expires"]
    frame["expires"] = t + settings().publication_ttl_hours * 3600
    body = dumps(frame)                                   # raises on nonfinite numbers
    pid = str(uuid.uuid4())
    with tx(db):
        db.execute("INSERT INTO publication(id,mode,as_of,expires,version,filters,body,created) VALUES(?,?,?,?,?,?,?,?)",
                   (pid, mode, t, frame["expires"], VERSION,
                    dumps({"digest": digest, "default": study.normalize_filters(), "n": summary["n"]}), body, t))
    return pid, "published"


def purge(db, t=None):
    """Remove expired normalized records, superseded captures, stale proofs and old jobs, in dependency order."""
    t = t or now()
    with tx(db):
        a = db.execute("DELETE FROM capture WHERE expires<=?", (t,)).rowcount
        b = db.execute(
            "DELETE FROM capture WHERE state IN ('complete','empty','partial','error') AND resource IN ('trades','pools','ohlcv','holders') AND EXISTS("
            "SELECT 1 FROM capture n WHERE n.resource=capture.resource AND n.address=capture.address AND n.lo=capture.lo "
            "AND n.hi=capture.hi AND n.variant=capture.variant AND n.state IN ('complete','empty') AND n.started>capture.started) "
            "AND id NOT IN (SELECT capture_id FROM event_window WHERE capture_id IS NOT NULL)", ()).rowcount
        db.execute("DELETE FROM capture WHERE resource='inventory' AND started<? AND id NOT IN "
                   "(SELECT id FROM capture WHERE resource='inventory' ORDER BY started DESC LIMIT 3)", (t - 86400,))
        db.execute("DELETE FROM proof WHERE verified_at<?", (t - 2 * 86400,))
        db.execute("DELETE FROM job WHERE state IN ('success','failed') AND created<?", (t - 2 * 86400,))
        db.execute("DELETE FROM publication WHERE expires<?", (t - KEEP_EXPIRED,))
        # keep only the newest few unexpired publications per mode
        db.execute("DELETE FROM publication WHERE id NOT IN (SELECT id FROM publication ORDER BY created DESC LIMIT 12)")
    return a + b


@job("publish")
def _publish(ctx, args, beat):
    publish(ctx.db, ctx.s.app_mode)


@job("purge")
def _purge(ctx, args, beat):
    purge(ctx.db)


@job("followups")
def _followups(ctx, args, beat):
    t = now()
    evidence.plan(ctx.db, t)
    peers.plan(ctx.db, t)
