"""One serial collector. A scheduled collection runs through exactly the same code as a manual one."""
import json
import logging
import signal
import time
from . import activations, context, jobs, windows
from .collector import tagger
from .config import settings
from .db import connect, init, now, tx
from .providers.cg import CG, ProviderError

log = logging.getLogger("listed.worker")
REGISTRY = {}


def job(kind):
    def deco(fn):
        REGISTRY[kind] = fn
        return fn
    return deco


class Ctx:
    def __init__(self, db, cg, s):
        self.db, self.cg, self.s = db, cg, s
        self.tag = tagger(s.hmac_key())
        self._rpc = None


@job("discover")
def _discover(ctx, args, beat):
    t = now()
    activations.sync_feed(ctx.db, ctx.cg, t)
    for r in ctx.db.execute("SELECT id,mint,t0 FROM activation WHERE status='ok' AND mint IS NOT NULL").fetchall():
        b = str(t // (6 * 3600))
        jobs.enqueue(ctx.db, "pools", {"mint": r["mint"]}, due=t, bucket=b)
        jobs.enqueue(ctx.db, "ohlcv", {"mint": r["mint"], "t0": r["t0"]}, due=t + 3000, bucket=b)
        jobs.enqueue(ctx.db, "holders", {"mint": r["mint"]}, due=t + 3600, bucket=b)
    windows.plan(ctx.db, t)


@job("pools")
def _pools(ctx, args, beat):
    context.fetch_pools(ctx.db, ctx.cg, args["mint"], now())


@job("ohlcv")
def _ohlcv(ctx, args, beat):
    context.fetch_ohlcv(ctx.db, ctx.cg, args["mint"], args["t0"], now())


@job("holders")
def _holders(ctx, args, beat):
    context.fetch_holders(ctx.db, ctx.cg, args["mint"], now())


@job("window")
def _window(ctx, args, beat):
    secondary = args.get("peer") or args["label"] in ("S0", "S1", "P", "D7", "D14")
    cap = ctx.s.peer_page_cap if secondary else ctx.s.page_cap
    windows.run_window(ctx.db, ctx.cg, ctx.tag, args["event"], args["subject"], args["anchor"], args["label"],
                       cap, on_page=beat, fresh=bool(args.get("fresh")))


def heartbeat(db, t=None):
    t = t or now()
    with tx(db):
        db.execute("INSERT INTO usage(provider,utc_day,calls) VALUES('worker','heartbeat',?) "
                   "ON CONFLICT(provider,utc_day) DO UPDATE SET calls=excluded.calls", (t,))


def last_heartbeat(db):
    r = db.execute("SELECT calls FROM usage WHERE provider='worker' AND utc_day='heartbeat'").fetchone()
    return r[0] if r else None


def run_one(ctx, t=None) -> str | None:
    """Claim and run one due job. Returns its final state or None when idle."""
    db = ctx.db
    j = jobs.claim(db, t)
    if not j:
        return None
    last = [time.monotonic()]

    def beat(_=None):
        if time.monotonic() - last[0] > 30:
            jobs.renew(db, j["id"])
            heartbeat(db)
            last[0] = time.monotonic()
    fn = REGISTRY.get(j["kind"])
    try:
        if fn is None:
            raise ValueError("unknown job kind")
        fn(ctx, json.loads(j["args"]), beat)
        jobs.finish(db, j["id"], "success")
        return "success"
    except ProviderError as e:
        if e.kind in ("temporary", "budget"):
            wait = e.retry_after or (3600 if e.kind == "budget" else 120)
            jobs.finish(db, j["id"], "deferred", e.reason, due=now() + wait)
            if e.reason == "http_429" or e.kind == "budget":
                ctx.pause_until = now() + wait          # pause the whole queue
            return "deferred"
        jobs.finish(db, j["id"], "failed", e.reason)      # permanent; all other tasks are preserved
        return "failed"
    except Exception as e:                                 # invalid input: quarantine this item only
        log.exception("job %s failed", j["kind"])
        jobs.finish(db, j["id"], "failed", type(e).__name__)
        return "failed"


def tick(ctx, t=None):
    """Scheduled enqueue for the current time bucket."""
    t = t or now()
    jobs.reclaim(ctx.db, t)
    jobs.enqueue(ctx.db, "discover", {}, due=t, bucket=str(t // 1800))
    jobs.enqueue(ctx.db, "followups", {}, due=t, bucket=str(t // 300))      # evidence and peer planning
    jobs.enqueue(ctx.db, "publish", {}, due=t + 60, bucket=str(t // 300))
    jobs.enqueue(ctx.db, "purge", {}, due=t, bucket=str(t // 900))


def make_ctx(s=None, db=None):
    s = s or settings()
    s.require_live()
    db = db or connect()
    init(db)
    cg = CG(db, s.coingecko_api_key.strip(), rpm=s.cg_rpm, day_limit=s.cg_day_limit,
            access_until=s.cg_access_until) if s.app_mode == "live" else None
    ctx = Ctx(db, cg, s)
    ctx.pause_until = 0
    return ctx


def loop(once=False, drain=False):
    from . import publish, peers, evidence  # noqa: F401  (register job kinds)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)   # request URLs stay out of logs
    ctx = make_ctx()
    stop = []
    signal.signal(signal.SIGTERM, lambda *a: stop.append(1))
    last_tick = 0
    while not stop:
        t = now()
        heartbeat(ctx.db, t)
        if ctx.s.app_mode == "live" and t - last_tick >= 10:
            tick(ctx, t)
            last_tick = t
        if t < ctx.pause_until:
            time.sleep(5)
            continue
        state = run_one(ctx)
        if state is None:
            if once or drain:
                break
            time.sleep(2)
        elif once and not drain:
            pass
    log.info("worker stopped; jobs=%s", jobs.counts(ctx.db))


if __name__ == "__main__":
    from app.worker import loop as _loop   # one module object, one registry
    _loop()
