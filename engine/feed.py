"""Small synchronous CoinGecko adapter for probes and offline contract tests.
For production add the checkpointing, scheduler and backoff specified in the plan.
"""
import json
import os
import re
import time
import sys
import warnings
from datetime import datetime
from decimal import Decimal
from getpass import getpass, GetPassWarning
from urllib.request import Request, HTTPRedirectHandler, build_opener
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode


class Incomplete(Exception):
    """Discard partial results. Expose this controlled reason, never a response body."""


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *a, **kw):
        return None


class Client:
    def __init__(self, budget=32):
        self.key = (os.getenv("COINGECKO_API_KEY") or "").strip()
        if not self.key:
            if not sys.stdin.isatty():
                raise Incomplete("set_COINGECKO_API_KEY_locally")
            with warnings.catch_warnings():
                warnings.simplefilter("error", GetPassWarning)
                try:
                    self.key = getpass("CoinGecko Pro key (hidden): ").strip()
                except (GetPassWarning, EOFError):
                    raise Incomplete("private_prompt_unavailable") from None
        if not self.key or not self.key.isascii() or not self.key.isprintable():
            raise Incomplete("invalid_key_format")
        self.opener = build_opener(_NoRedirect())
        self.budget, self.calls, self.last = budget, 0, 0.0

    def get(self, path, **params):
        if not re.fullmatch(r"/[A-Za-z0-9_/-]+", path):
            raise ValueError("invalid path")
        if self.calls >= self.budget:
            raise Incomplete("budget")
        url = "https://pro-api.coingecko.com/api/v3" + path
        if params:
            url += "?" + urlencode(params)
        req = Request(url, headers={"x-cg-pro-api-key": self.key,
                      "Accept": "application/json", "User-Agent": "LongTailProbe/1.0"})
        time.sleep(max(0, self.last + 0.5 - time.monotonic()))
        self.last, self.calls = time.monotonic(), self.calls + 1
        try:
            with self.opener.open(req, timeout=30) as f:
                return json.load(f, parse_float=Decimal)
        except HTTPError as e:
            raise Incomplete(f"http_{e.code}") from None
        except (URLError, OSError, ValueError):
            raise Incomplete("connection_or_json") from None


def instant(value):
    """Solana block_timestamp is an offset-aware timestamp. Bucket by whole second."""
    if not isinstance(value, str):
        raise Incomplete("timestamp")
    t = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if t.tzinfo is None:
        raise Incomplete("timestamp_timezone")
    return int(t.timestamp())


def get_trades(api, scope, address, start, end, max_pages=8):
    """Return validated unique provider rows, plus page count, or raise Incomplete.
    Scope is pinned to a Solana mint or a single pool. Windows are [start,end).
    This in-memory function is deliberately capped for probes.
    """
    if scope not in ("tokens", "pools") or not re.fullmatch("[1-9A-HJ-NP-Za-km-z]{32,44}", address):
        raise ValueError("scope or address")
    if not (isinstance(start, int) and isinstance(end, int) and 0 < end-start <= 30*86400):
        raise ValueError("range")
    path = f"/onchain/networks/solana/{scope}/{address}/trades/range"
    params = {"from": start, "to": end-1, "include_anomalous": "false", "per_page": 300}
    if scope == "pools":
        params["token"] = "base"
    unique, cursors = {}, set()
    for page in range(1, max_pages+1):
        payload = api.get(path, **params)
        try:
            rows, cursor = payload["data"], payload["meta"]["next_cursor"]
            if not isinstance(rows, list):
                raise Incomplete("bad_data")
            for row in rows:
                rid, a = row["id"], row["attributes"]
                if not isinstance(rid, str) or not rid or not isinstance(a, dict):
                    raise Incomplete("bad_row")
                t = instant(a["block_timestamp"])
                if not start <= t < end:
                    raise Incomplete("window_mismatch")
                if rid in unique and unique[rid] != a:
                    raise Incomplete("conflicting_id")
                if a.get("is_anomalous", False) is not False:
                    raise Incomplete("unexpected_anomaly_flag")
                unique[rid] = a
        except (KeyError, TypeError, ValueError, AttributeError):
            raise Incomplete("trade_schema") from None
        if cursor is None:
            return unique, page
        if not isinstance(cursor, str) or not cursor or cursor in cursors:
            raise Incomplete("cursor_invalid_or_repeated")
        cursors.add(cursor)
        params["cursor"] = cursor
    raise Incomplete("page_cap")
