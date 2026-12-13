"""Synthetic helpers. Every address here is invented."""
import tempfile
from datetime import datetime, timezone
from pathlib import Path
import httpx
from app import db as dbm
from app.providers.cg import CG

MINT = "So1FakeMint1111111111111111111111111111111A"
OTHER = "So1FakeMint1111111111111111111111111111111B"
QUOTE = "So1FakeQuote111111111111111111111111111111Q"
KEY = b"k" * 32


def fresh_db():
    c = dbm.connect(Path(tempfile.mkdtemp()) / "t.db")
    dbm.init(c)
    return c


def iso(t):
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def leg(rid, t, sender="w1", buy=True, mint=MINT, usd="10.5", sig=None, pool="PoolFake1", price="0.01"):
    return {"id": rid, "type": "trade", "attributes": {
        "block_timestamp": iso(t), "tx_hash": sig or f"sig{rid}", "pool_address": pool,
        "tx_from_address": sender, "from_token_address": QUOTE if buy else mint,
        "to_token_address": mint if buy else QUOTE, "volume_in_usd": usd,
        "price_from_in_usd": "1" if buy else price, "price_to_in_usd": price if buy else "1",
        "is_anomalous": False, "kind": "buy" if buy else "sell"}}


def page(rows, cursor):
    return {"data": rows, "meta": {"next_cursor": cursor}}


class Clock:
    def __init__(self, t=1_797_000_000):
        self.t = float(t)
    def __call__(self):
        return self.t
    def sleep(self, s):
        self.t += s


def fake_cg(db, handler, clock=None, **kw):
    """handler(request) -> (status, json or text, headers)."""
    clock = clock or Clock()
    seen = []

    def h(request):
        seen.append(request)
        out = handler(request)
        status, body = out[0], out[1]
        headers = out[2] if len(out) > 2 else {}
        if isinstance(body, (dict, list)):
            return httpx.Response(status, json=body, headers=headers)
        return httpx.Response(status, text=body, headers=headers)
    cg = CG(db, "CG-fake-key-000", client=httpx.Client(transport=httpx.MockTransport(h)),
            sleep=clock.sleep, clock=clock, rpm=kw.pop("rpm", 6000), **kw)
    cg.seen = seen
    return cg
