"""CoinGecko Pro transport. Only the worker calls it. Keys never reach logs, errors or the browser."""
import json
import random
import re
import time
from datetime import datetime, timezone
from decimal import Decimal
import httpx
from ..db import tx

BASE = "https://pro-api.coingecko.com/api/v3"
ALLOW = [re.compile(p) for p in (
    r"/key", r"/coins/list/new", r"/coins/list", r"/coins/[a-z0-9._-]+",
    r"/onchain/networks/solana/tokens/[1-9A-HJ-NP-Za-km-z]{32,44}/(pools|trades/range|ohlcv/hour|holders_chart|info)",
    r"/onchain/pools/megafilter")]


class ProviderError(Exception):
    """Sanitized reason only. kind: access | temporary | request | budget."""
    def __init__(self, kind, reason, retry_after=None):
        super().__init__(reason)
        self.kind, self.reason, self.retry_after = kind, reason, retry_after


def utc_day(t):
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%d")


class CG:
    def __init__(self, db, key, rpm=100, day_limit=6000, access_until="2026-12-31",
                 client=None, sleep=time.sleep, clock=time.time, provider="coingecko"):
        if not key or not key.isascii() or not key.isprintable():
            raise ProviderError("access", "missing_or_invalid_key")
        self.db, self._key, self.rpm, self.day_limit = db, key, rpm, day_limit
        self.access_until, self.sleep, self.clock, self.provider = access_until, sleep, clock, provider
        self.client = client or httpx.Client(
            timeout=httpx.Timeout(30, connect=5), follow_redirects=False, verify=True)
        self._last = 0.0

    def __repr__(self):
        return "CG(<redacted>)"

    def _reserve(self):
        """Reserve the attempt before sending; failed attempts count too."""
        day = utc_day(self.clock())
        if day > self.access_until:
            raise ProviderError("access", "access_period_ended")
        with tx(self.db):
            used = self.db.execute("SELECT calls FROM usage WHERE provider=? AND utc_day=?",
                                   (self.provider, day)).fetchone()
            if used and used[0] >= self.day_limit:
                raise ProviderError("budget", "daily_limit")
            self.db.execute("INSERT INTO usage(provider,utc_day,calls) VALUES(?,?,1) "
                            "ON CONFLICT(provider,utc_day) DO UPDATE SET calls=calls+1", (self.provider, day))

    def get(self, path, params=None):
        if not any(p.fullmatch(path) for p in ALLOW):
            raise ValueError("path not allowlisted")
        delays = [1, 2, 4]
        while True:
            self._reserve()
            wait = self._last + 60.0 / self.rpm - self.clock()
            if wait > 0:
                self.sleep(wait)
            self._last = self.clock()
            try:
                r = self.client.get(BASE + path, params=params or None, headers={
                    "x-cg-pro-api-key": self._key, "Accept": "application/json", "User-Agent": "Listed/1.0"})
                status = r.status_code
            except httpx.HTTPError:
                status, r = None, None
            if status == 200:
                try:
                    return json.loads(r.text, parse_float=Decimal)
                except ValueError:
                    raise ProviderError("temporary", "invalid_json") from None
            if status in (401, 403):
                raise ProviderError("access", f"http_{status}")
            if status == 429:
                try:
                    ra = min(max(int(float(r.headers.get("retry-after", "60"))), 1), 900)
                except ValueError:
                    ra = 60
                raise ProviderError("temporary", "http_429", retry_after=ra)
            if status is not None and 300 <= status < 500:
                # never interpret an error response as an empty market
                raise ProviderError("request", f"http_{status}")
            if not delays:
                raise ProviderError("temporary", "network" if status is None else f"http_{status}", retry_after=120)
            self.sleep(delays.pop(0) + random.random() * 0.5)
