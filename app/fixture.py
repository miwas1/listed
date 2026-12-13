"""Synthetic fixture study. Every mint, address, signature and number here is invented.
It runs through the real collector, window, peer, evidence and publication code with a fake
transport, so offline mode exercises the same paths as live mode. Never shown as real research."""
import hashlib
import json
import random
from datetime import datetime, timezone
import httpx
from engine.listed import DAY
from . import activations, context, evidence, jobs, peers, publish, windows
from .collector import tagger
from .config import settings
from .db import dumps, now, tx
from .providers.cg import CG
from .providers.solana import RPC

A58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
QUOTE = "So11111111111111111111111111111111111111112"


def fake_mint(i):
    return "FiXtureMint" + "1" * 29 + A58[i // 58] + A58[i % 58] + "z"


def profiles(as_of):
    """28 invented listings with the edge cases the acceptance suite needs."""
    out = []
    rng = random.Random(7)
    for i in range(28):
        p = {"i": i, "coin": f"fixture-coin-{i:02d}", "symbol": f"FX{i:02d}", "name": f"Fixture Token {i:02d}",
             "mint": fake_mint(i), "t0": as_of - 3 * DAY - i * 9000 - 137 * i - 3722, "base": rng.choice([2, 3, 4, 6, 9, 14]),
             "boost": rng.choice([0.6, 0.9, 1.0, 1.3, 1.6, 2.2, 3.0]), "labels": ["Solana Ecosystem", "Meme"], "flags": set(),
             "born": 30 + rng.randint(0, 400), "plat": {}, "issuer": None}
        out.append(p)
    out[1]["symbol"] = out[2]["symbol"] = "HUSS"                       # two mints, one ticker
    out[3]["flags"].add("c_fail")                                      # missing return window
    out[4]["labels"] = ["Solana Ecosystem", "Liquid Staking Tokens"]   # excluded receipt asset
    out[5]["flags"].add("sell_only_A")                                 # sell-only period
    out[6]["flags"].add("partial_B")                                   # partial capture
    out[7]["base"], out[7]["boost"] = 120, 4.0                         # one very large observation
    out[8]["flags"].add("empty_A")                                     # launch coincides with activation
    out[9]["plat"] = {"base": "0xfixture"}                             # multi-chain
    out[10]["labels"] = ["Solana Ecosystem"]                           # unknown class
    out[11]["labels"] = ["Solana Ecosystem", "Derivatives"]            # protocol
    out[17]["labels"] = ["Solana Ecosystem", "DeFi"]                   # protocol
    out[18]["labels"] = ["Solana Ecosystem", "Infrastructure"]         # protocol
    out[22]["labels"] = ["Solana Ecosystem", "DeFi"]                   # protocol
    for k in (12, 13, 14):
        out[k]["issuer"] = "Fixture Issuer Ltd"                        # one issuer batch
    out[15]["flags"].add("empty_B")
    out[16]["t0"] = as_of - 3600 * 10                                  # not yet mature
    for k in (22, 23, 24):                                             # mature for D7 retention
        out[k]["t0"] = as_of - 8 * DAY - (k - 22) * 9000 - 137 * k - 3722
    for k in (25, 26, 27):                                             # mature for D7 and D14 retention
        out[k]["t0"] = as_of - 15 * DAY - (k - 25) * 9000 - 137 * k - 3722
    return out


def _rng(*parts):
    return random.Random(int(hashlib.sha256("|".join(map(str, parts)).encode()).hexdigest()[:16], 16))


def gen_legs(p, lo, hi):
    """Deterministic per (mint, hour): the same hour always yields the same legs."""
    legs = []
    mint, t0 = p["mint"], p["t0"]
    born = t0 - p["born"] * 3600
    for hs in range(lo - lo % 3600, hi, 3600):
        r = _rng(mint, hs)
        if hs < born:
            continue
        rate = p["base"] * (p["boost"] if hs >= t0 else 1.0) * (0.9 if hs >= t0 + DAY else 1.0)
        n = max(0, int(r.gauss(rate, rate ** 0.5)))
        pool = max(6, int(p["base"] * 40))
        for k in range(n):
            sec = hs + r.randint(0, 3599)
            if not lo <= sec < hi:
                continue
            w = r.randint(0, 4 + p["base"]) if r.random() < 0.35 else r.randint(0, pool)   # regulars plus a long tail
            wallet = f"FixWallet{p['i']:02d}x{w:05d}"
            buy = r.random() < 0.62
            price = 0.001 * (1 + p["i"]) * (1 + 0.02 * ((hs - t0) / 3600) * (p["boost"] - 1) / 10) * r.uniform(0.97, 1.03)
            usd = round(r.lognormvariate(3, 1.1), 4)
            sig = f"FixSig{p['i']:02d}{hs}{k:03d}" + "f" * 40
            rid = f"solana_{hs // 400}_{sig}_{k}_{sec}"
            legs.append({"id": rid, "type": "trade", "attributes": {
                "block_timestamp": datetime.fromtimestamp(sec, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "tx_hash": sig, "pool_address": f"FixPool{p['i']:02d}{'B' if r.random() < .2 else 'A'}",
                "tx_from_address": wallet, "from_token_address": QUOTE if buy else mint,
                "to_token_address": mint if buy else QUOTE, "volume_in_usd": str(usd),
                "price_from_in_usd": "150.0" if buy else f"{price:.10f}", "price_to_in_usd": f"{price:.10f}" if buy else "150.0",
                "is_anomalous": False, "kind": "buy" if buy else "sell"}})
    legs.sort(key=lambda x: x["attributes"]["block_timestamp"], reverse=True)
    return legs


def handler_for(profs):
    by_mint = {p["mint"]: p for p in profs}
    by_coin = {p["coin"]: p for p in profs}

    def h(req):
        path = req.url.path.split("/api/v3")[1]
        q = req.url.params
        if path == "/coins/list/new":
            rows = [{"id": p["coin"], "symbol": p["symbol"], "name": p["name"], "activated_at": p["t0"]} for p in profs]
            rows += [{"id": "fixture-evm-coin", "symbol": "FXEVM", "name": "Fixture EVM", "activated_at": profs[0]["t0"] - 50},
                     {"id": "fixture-ghost", "symbol": "FXGH", "name": "Fixture Unmapped", "activated_at": profs[0]["t0"] - 90}]
            return httpx.Response(200, json=rows)
        if path == "/coins/list":
            rows = [{"id": p["coin"], "platforms": dict({"solana": p["mint"]}, **p["plat"])} for p in profs]
            rows.append({"id": "fixture-evm-coin", "platforms": {"ethereum": "0xfixture"}})
            return httpx.Response(200, json=rows)
        if path.startswith("/coins/"):
            return httpx.Response(200, json={"categories": by_coin[path.rsplit("/", 1)[1]]["labels"]})
        mint = path.split("/tokens/")[1].split("/")[0]
        p = by_mint[mint]
        if path.endswith("/pools"):
            dexes = ("raydium", "orca", "meteora", "pumpswap")
            created = datetime.fromtimestamp(p["t0"] - p["born"] * 3600, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            created_b = datetime.fromtimestamp(p["t0"] - max(12, p["born"] - 6) * 3600, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            return httpx.Response(200, json={"data": [
                {"attributes": {"address": f"FixPool{p['i']:02d}A", "pool_created_at": created, "name": f"{p['symbol']} / SOL"},
                 "relationships": {"dex": {"data": {"id": dexes[p["i"] % len(dexes)]}}}},
                {"attributes": {"address": f"FixPool{p['i']:02d}B", "pool_created_at": created_b, "name": f"{p['symbol']} / USDC"},
                 "relationships": {"dex": {"data": {"id": dexes[(p["i"] + 1) % len(dexes)]}}}},
            ]})
        if path.endswith("/holders_chart"):
            base_day = (p["t0"] // DAY) * DAY
            base_h = 400 + p["base"] * 35 + p["i"] * 25
            rows = []
            for d_off in range(-10, 16):
                ts = base_day + d_off * DAY
                if ts < p["t0"] - p["born"] * 3600:
                    continue
                drift = 1.0 + (0.04 * (p["boost"] - 0.8) if d_off >= 1 else 0.01 * d_off)
                val = max(10, int(base_h * drift + d_off * (3 if p["boost"] >= 1.3 else -2)))
                rows.append([ts, val])
            return httpx.Response(200, json={"data": {"attributes": {"token_holders_list": rows}}})
        if path.endswith("/ohlcv/hour"):
            end = int(q["before_timestamp"]) + 1
            rows = []
            for hs in range(end - 150 * 3600, end, 3600):
                if hs >= p["t0"] - p["born"] * 3600:
                    c = 0.001 * (1 + p["i"]) * (1 + 0.002 * ((hs - p["t0"]) / 3600) * (p["boost"] - 1))
                    rows.append([hs, c, c * 1.02, c * 0.98, c, 1000.0])
            return httpx.Response(200, json={"data": {"attributes": {"ohlcv_list": rows[::-1]}}})
        lo, hi = int(q["from"]), int(q["to"]) + 1
        own = lo - p["t0"]
        flags = p["flags"]
        if ("c_fail" in flags and own == DAY):
            return httpx.Response(200, json={"data": []})                       # missing meta -> error
        if ("empty_A" in flags and own < 0) or ("empty_B" in flags and own == 0):
            return httpx.Response(200, json={"data": [], "meta": {"next_cursor": None}})
        legs = gen_legs(p, lo, hi)
        if "sell_only_A" in flags and own == -DAY:
            legs = [l for l in legs if l["attributes"]["kind"] == "sell"]
        if "partial_B" in flags and own == 0:
            cur = int(q.get("cursor", "0"))
            return httpx.Response(200, json={"data": legs[cur:cur + 1], "meta": {"next_cursor": str(cur + 1)}})
        cur = int(q.get("cursor", "0"))
        nxt = str(cur + 300) if cur + 300 < len(legs) else None
        return httpx.Response(200, json={"data": legs[cur:cur + 300], "meta": {"next_cursor": nxt}})
    return h


def rpc_handler(profs, tag):
    def h(req):
        body = json.loads(req.content)
        sig = body["params"][0]
        i = int(sig[6:8])
        p = profs[i]
        res = {"slot": 300000000 + int(sig[8:18]) % 100000, "blockTime": None,
               "meta": {"err": None, "loadedAddresses": {"writable": [], "readonly": []},
                        "preTokenBalances": [], "postTokenBalances": [
                            {"accountIndex": 1, "mint": p["mint"], "owner": "FixRouter", "uiTokenAmount": {"amount": "5"}}]},
               "transaction": {"signatures": [sig], "message": {"accountKeys": ["FixRouter", "FixProgram"]}}}
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": res})
    return h


def seed(db, as_of=None):
    """Build and publish the synthetic study. Works with no internet connection."""
    s = settings()
    as_of = as_of or now()
    with tx(db):                                         # reseeding starts clean, so repeated installs give the same study
        for table in ("comparison", "event_window", "proof", "publication", "job", "activation", "capture", "usage"):
            db.execute(f"DELETE FROM {table}")
    profs = profiles(as_of)
    clock = lambda: float(as_of)
    cg = CG(db, "CG-fixture-not-a-real-key", rpm=10 ** 9, day_limit=10 ** 9, access_until="9999-12-31",
            client=httpx.Client(transport=httpx.MockTransport(handler_for(profs))), sleep=lambda x: None, clock=clock,
            provider="fixture")
    tag = tagger(s.hmac_key())
    activations.sync_feed(db, cg, as_of)
    with tx(db):
        for p in profs:
            if p["issuer"]:
                db.execute("UPDATE activation SET issuer=? WHERE coin_id=?", (p["issuer"], p["coin"]))
    for r in db.execute("SELECT id,mint,t0 FROM activation WHERE status='ok'").fetchall():
        context.fetch_pools(db, cg, r["mint"], as_of)
        context.fetch_ohlcv(db, cg, r["mint"], r["t0"], as_of)
        context.fetch_holders(db, cg, r["mint"], as_of)
    windows.plan(db, as_of)

    def drain():
        while True:
            j = jobs.claim(db, as_of + 10 ** 7, kinds=("window",))
            if not j:
                return
            a = json.loads(j["args"])
            windows.run_window(db, cg, tag, a["event"], a["subject"], a["anchor"], a["label"], 40)
            jobs.finish(db, j["id"])
    drain()
    for _ in range(3):                                   # pre windows -> selection -> outcomes
        peers.plan(db, as_of)
        drain()
    peers.plan(db, as_of)
    rpc = RPC("http://fixture.invalid", rpm=10 ** 9, client=httpx.Client(transport=httpx.MockTransport(rpc_handler(profs, tag))),
              sleep=lambda x: None, clock=clock)
    for r in db.execute("SELECT id,mint,t0 FROM activation WHERE status='ok'").fetchall():
        evidence.verify_event(db, rpc, tag, r["id"], r["mint"], r["t0"], t=as_of)
    with tx(db):                                         # a fixture never expires out from under a reader
        db.execute("UPDATE capture SET expires=?", (as_of + 3650 * DAY,))
        db.execute("DELETE FROM job")
    pid, note = publish.publish(db, "fixture", t=as_of, force=True)
    return pid
