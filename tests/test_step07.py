import json
import unittest
import httpx
from engine.peers import Pre, adjusted, rank
from app import evidence, publish, study, peers
from app.collector import tagger
from app.providers.solana import RPC
from app.providers.cg import ProviderError
from tests.helpers import KEY, MINT, fresh_db
from tests.test_study import NOW, DAY, make, mint_n

TAG = tagger(KEY)


def rpc_with(handler):
    return RPC("https://rpc.invalid/secret-token", rpm=6000, client=httpx.Client(transport=httpx.MockTransport(handler)))


def tx_result(sig, payer, mint, delta=5, err=None, slot=77, bt=None):
    return {"slot": slot, "blockTime": bt, "meta": {"err": err, "loadedAddresses": {"writable": ["L1"], "readonly": []},
            "preTokenBalances": [{"accountIndex": 2, "mint": mint, "owner": payer, "uiTokenAmount": {"amount": "10"}}],
            "postTokenBalances": [{"accountIndex": 2, "mint": mint, "owner": payer, "uiTokenAmount": {"amount": str(10 + delta)}}]},
            "transaction": {"signatures": [sig], "message": {"accountKeys": [payer, "prog", "ata"]}}}


class Step07(unittest.TestCase):
    def test_adjusted_exit_check(self):
        sel = [(0.1, "p1"), (0.2, "p2"), (0.3, "p3")]
        self.assertEqual(adjusted(4, sel, {"p1": -1, "p2": 1, "p3": 6}), 3)
        self.assertIsNone(adjusted(4, sel, {"p1": 1}))

    def test_future_prices_cannot_change_selected_peers(self):
        s = Pre("S", "community", None, 100, 1000, 50, 0.05)
        c = [Pre(f"P{i}", "community", None, 100 + i * 10, 900 + i * 50, 45 + i, 0.02 * i) for i in range(6)]
        chosen = rank(s, c)
        self.assertEqual(len(chosen), 3)
        self.assertEqual(chosen, rank(s, list(reversed(c))))        # deterministic; no outcome is an input

    def test_transaction_check_and_proxy_label(self):
        ok = evidence.check_transaction(tx_result("sigA", "payerA", MINT), "sigA", MINT, TAG("payerA"), TAG, 5)
        self.assertEqual((ok[0], ok[1], ok[2]["attribution"]), ("checked", 77, "owner_and_positive_delta"))
        proxy = evidence.check_transaction(tx_result("sigA", "router", MINT, delta=0), "sigA", MINT, TAG("payerA"), TAG, 5)
        self.assertEqual((proxy[0], proxy[2]["attribution"]), ("checked", "sender_proxy_only"))
        self.assertEqual(evidence.check_transaction(tx_result("sigA", "p", MINT, err={"x": 1}), "sigA", MINT, TAG("p"), TAG, 5)[0], "failed")
        self.assertEqual(evidence.check_transaction(None, "sigA", MINT, "t", TAG, 5)[0], "unverified")

    def test_evidence_sampling_is_deterministic_and_missing_rpc_is_unavailable(self):
        db = fresh_db()
        T = NOW - 5 * DAY
        eid = make(db, "ev", MINT, T, {"A": [("a", True), ("b", True)], "B": [("a", True), ("c", True), ("d", True)], "C": [("a", True), ("d", True)]})
        picks = evidence.pick_samples(db, eid, MINT, T)
        self.assertEqual([(p[0], p[1]) for p in picks], [("A", "buy"), ("B", "buy"), ("C", "repeat_buy")])
        self.assertEqual(picks[2][3]["sender_tag"], TAG("d"))
        self.assertEqual(picks, evidence.pick_samples(db, eid, MINT, T))
        seen = []
        def h(req):
            body = json.loads(req.content)
            seen.append(body)
            sig = body["params"][0]
            res = None if sig.endswith("B0") else tx_result(sig, "a" if "A0" in sig else "d", MINT)
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": res})
        evidence.verify_event(db, rpc_with(h), TAG, eid, MINT, T, t=NOW)
        self.assertEqual(seen[0]["params"][1], {"encoding": "json", "commitment": "finalized", "maxSupportedTransactionVersion": 0})
        self.assertEqual(len({b["id"] for b in seen}), 3)
        ev = study.build_frame(db, NOW, "fixture")["events"][0]["evidence"]
        self.assertEqual(sorted((e["window"], e["status"]) for e in ev), [("A", "checked"), ("B", "unverified"), ("C", "checked")])
        n = len(seen)
        evidence.verify_event(db, rpc_with(h), TAG, eid, MINT, T, t=NOW + 60)
        self.assertEqual(len(seen) - n, 1)                           # cached by signature; only the unverified one retried

    def test_rpc_errors_are_sanitized(self):
        r = rpc_with(lambda req: httpx.Response(429, text="secret-token"))
        with self.assertRaises(ProviderError) as e:
            r.get_transaction("x")
        self.assertNotIn("secret", str(e.exception) + repr(r))
        r = rpc_with(lambda req: httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "error": {"code": -32015, "message": "version"}}))
        with self.assertRaises(ProviderError) as e:
            r.get_transaction("x")
        self.assertEqual((e.exception.kind, e.exception.reason), ("request", "rpc_error_-32015"))

    def test_unsupported_version_is_retried_at_version_1(self):
        db = fresh_db()
        T = NOW - 5 * DAY
        eid = make(db, "v1", MINT, T, {"A": [("a", True)], "B": [("a", True)]})
        asked = []
        def h(req):
            body = json.loads(req.content)
            v = body["params"][1]["maxSupportedTransactionVersion"]
            asked.append(v)
            if v == 0:
                return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "error": {"code": -32015, "message": "version"}})
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": tx_result(body["params"][0], "a", MINT)})
        evidence.verify_event(db, rpc_with(h), TAG, eid, MINT, T, t=NOW)
        self.assertEqual(asked, [0, 1, 0, 1])
        self.assertEqual({r[0] for r in db.execute("SELECT status FROM proof")}, {"checked"})

    def test_shifted_windows_do_not_overlap_event_windows(self):
        from app.windows import bounds
        T = 1_000_000
        s0, s1, a, b = bounds(T, "S0"), bounds(T, "S1"), bounds(T, "A"), bounds(T, "B")
        self.assertEqual((s0, s1), ((T - 4 * DAY, T - 3 * DAY), (T - 3 * DAY, T - 2 * DAY)))
        self.assertLessEqual(s1[1], a[0])
        self.assertEqual(a[1], b[0])

    def test_publish_is_immutable_unchanged_and_purge(self):
        db = fresh_db()
        T = NOW - 5 * DAY
        make(db, "pub", MINT, T, {"A": [("a", True)], "B": [("a", True), ("b", True)]})
        pid, note = publish.publish(db, "fixture", t=NOW)
        self.assertEqual(note, "published")
        self.assertEqual(publish.publish(db, "fixture", t=NOW + 5), (None, "unchanged"))
        row = publish.latest(db, "fixture", NOW + 10)
        self.assertEqual(row["id"], pid)
        self.assertGreater(row["expires"], NOW)
        self.assertIsNone(publish.latest(db, "fixture", row["expires"] + 1))          # expired, never extended
        self.assertNotIn(TAG("a"), row["body"])                                      # no sender digests in a publication
        publish.purge(db, row["expires"] + 1)
        self.assertEqual(db.execute("SELECT COUNT(*) FROM leg").fetchone()[0], 0)
        self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
