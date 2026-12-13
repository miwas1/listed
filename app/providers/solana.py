"""Solana mainnet JSON-RPC, server-side only. Finalized commitment; estimated block time is not execution time."""
import itertools
import time
import httpx
from .cg import ProviderError

PUBLIC_RPC = "https://api.mainnet-beta.solana.com"


class RPC:
    def __init__(self, url, rpm=30, client=None, sleep=time.sleep, clock=time.time):
        self._url = url or PUBLIC_RPC
        self.rpm, self.sleep, self.clock = rpm, sleep, clock
        self.client = client or httpx.Client(timeout=httpx.Timeout(30, connect=5), follow_redirects=False)
        self._ids, self._last = itertools.count(1), 0.0

    def __repr__(self):
        return "RPC(<redacted>)"

    def call(self, method, params):
        wait = self._last + 60.0 / self.rpm - self.clock()
        if wait > 0:
            self.sleep(wait)
        self._last = self.clock()
        rid = next(self._ids)
        try:
            r = self.client.post(self._url, json={"jsonrpc": "2.0", "id": rid, "method": method, "params": params})
        except httpx.HTTPError:
            raise ProviderError("temporary", "rpc_network", retry_after=120) from None
        if r.status_code == 429:
            raise ProviderError("temporary", "rpc_429", retry_after=60)
        if r.status_code != 200:
            raise ProviderError("temporary", f"rpc_http_{r.status_code}", retry_after=120)
        try:
            body = r.json()
        except ValueError:
            raise ProviderError("temporary", "rpc_json", retry_after=120) from None
        if body.get("id") != rid:
            raise ProviderError("temporary", "rpc_id_mismatch", retry_after=60)
        if body.get("error"):
            code = (body["error"] or {}).get("code")
            raise ProviderError("request", f"rpc_error_{code}")
        return body.get("result")

    def get_transaction(self, sig, max_version=0):
        return self.call("getTransaction", [sig, {"encoding": "json", "commitment": "finalized",
                                                  "maxSupportedTransactionVersion": max_version}])
