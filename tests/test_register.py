import json
import unittest
from app import activations as act, windows, jobs
from app.collector import tagger
from tests.helpers import KEY, MINT, OTHER, Clock, fake_cg, fresh_db, leg, page

T = 1_796_500_000
NOW = 1_797_000_000
M3 = "So1FakeMint1111111111111111111111111111111C"


def feed_handler(feed, plat, cats=None):
    def h(req):
        p = req.url.path.split("/api/v3")[1]
        if p == "/coins/list/new":
            return 200, feed
        if p == "/coins/list":
            return 200, [{"id": k, "platforms": v} for k, v in plat.items()]
        return 200, {"categories": (cats or {}).get(p.rsplit("/", 1)[1], ["Solana Ecosystem", "Meme"])}
    return h


class RegisterTests(unittest.TestCase):
    def test_mint_validation_is_case_sensitive_base58_32_bytes(self):
        self.assertTrue(act.valid_mint("So11111111111111111111111111111111111111112"))
        self.assertTrue(act.valid_mint(MINT))
        self.assertFalse(act.valid_mint("So1111111111111111111111111111111111111111O"))   # O is not base58
        self.assertFalse(act.valid_mint("abc"))
        self.assertFalse(act.valid_mint(MINT.lower()) and MINT.lower() == MINT)

    def test_funnel_duplicate_ticker_duplicate_mint_missing_mapping(self):
        db = fresh_db()
        feed = [{"id": "huss-a", "symbol": "HUSS", "name": "Huss A", "activated_at": T},
                {"id": "huss-b", "symbol": "HUSS", "name": "Huss B", "activated_at": T + 10},
                {"id": "dup", "symbol": "DUP", "name": "Dup", "activated_at": T + 20},
                {"id": "evm", "symbol": "EVM", "name": "Evm", "activated_at": T + 30},
                {"id": "ghost", "symbol": "GH", "name": "Ghost", "activated_at": T + 40},
                {"id": "stab", "symbol": "USDX", "name": "Stab", "activated_at": T + 50}]
        plat = {"huss-a": {"solana": MINT}, "huss-b": {"solana": OTHER}, "dup": {"solana": MINT},
                "evm": {"ethereum": "0xabc"}, "stab": {"solana": M3, "base": "0x1"}}
        cg = fake_cg(db, feed_handler(feed, plat, {"stab": ["Stablecoins", "Solana Ecosystem"]}))
        out = act.sync_feed(db, cg, NOW)
        self.assertEqual(out["recent"], 6)
        rows = {r["coin_id"]: dict(r) for r in db.execute("SELECT * FROM activation")}
        self.assertEqual(rows["huss-a"]["status"], "ok")
        self.assertEqual(rows["huss-b"]["status"], "ok")                 # same ticker, never merged
        self.assertNotEqual(rows["huss-a"]["mint"], rows["huss-b"]["mint"])
        self.assertEqual(rows["dup"]["status"], "duplicate_mint")        # earliest (t0, id) is canonical
        self.assertEqual(rows["evm"]["status"], "non_solana")
        self.assertEqual(rows["ghost"]["status"], "unmapped")
        self.assertEqual((rows["stab"]["category"], json.loads(rows["stab"]["source_note"])["platforms"]), ("stable", ["base"]))
        self.assertEqual(rows["huss-a"]["category"], "community")
        ts, members = act.current_inventory(db)
        self.assertEqual((ts, len(members)), (NOW, 6))
        n = len(cg.seen)
        act.sync_feed(db, cg, NOW + 1800)                                # labels are cached; two list calls only
        self.assertEqual(len(cg.seen) - n, 2)
        self.assertEqual(db.execute("SELECT COUNT(*) FROM activation").fetchone()[0], 6)

    def test_classification_rules(self):
        cmap = act.load_category_map()
        self.assertEqual(act.classify(["Solana Ecosystem"], MINT, cmap)[0], "unknown")
        self.assertEqual(act.classify(["Solana Ecosystem", "Derivatives"], MINT, cmap)[0], "protocol")
        self.assertEqual(act.classify(["Meme", "Stablecoins"], MINT, cmap)[0], "stable")

    def test_not_yet_mature_activation_gets_no_window_jobs(self):
        db = fresh_db()
        feed = [{"id": "old", "symbol": "O", "name": "Old", "activated_at": NOW - 5 * 86400},
                {"id": "new", "symbol": "N", "name": "New", "activated_at": NOW - 3600}]
        act.sync_feed(db, fake_cg(db, feed_handler(feed, {"old": {"solana": MINT}, "new": {"solana": OTHER}})), NOW)
        added = windows.plan(db, NOW)
        subjects = [json.loads(r[0]) for r in db.execute("SELECT args FROM job WHERE kind='window'")]
        by = lambda m: sorted(a["label"] for a in subjects if a["subject"] == m)
        self.assertEqual(by(MINT), ["A", "B", "C", "P", "S0", "S1"])     # D7 not mature
        self.assertEqual(by(OTHER), ["A", "P", "S0", "S1"])              # day one and two still pending
        self.assertEqual(windows.plan(db, NOW), 0)                       # no duplicate jobs
        self.assertEqual(added, 10)

    def test_window_states(self):
        db = fresh_db()
        act.sync_feed(db, fake_cg(db, feed_handler([{"id": "c", "symbol": "C", "name": "C", "activated_at": T}], {"c": {"solana": MINT}})), NOW)
        eid = act.event_id("c", T)
        tag = tagger(KEY)
        lo = T
        data = {"B": page([leg("1", lo + 5, "w1"), leg("2", lo + 3700, "w1", pool="P2"), leg("3", lo + 9, "w2", buy=False)], None),
                "C": page([leg("9", lo + 86400 + 5, None)], None), "A": page([], None)}
        def h(req):
            f = int(req.url.params["from"])
            return 200, data[{lo: "B", lo + 86400: "C", lo - 86400: "A"}[f]]
        cg = fake_cg(db, h)
        self.assertEqual(windows.run_window(db, cg, tag, eid, MINT, T, "B", 5), "complete")
        self.assertEqual(windows.run_window(db, cg, tag, eid, MINT, T, "C", 5), "unavailable")   # bad sender on a buy
        n = len(cg.seen)
        self.assertEqual(windows.run_window(db, cg, tag, eid, MINT, T, "A", 5), "empty_review")
        self.assertEqual(len(cg.seen) - n, 2)                                                     # refetched once
        s = json.loads(db.execute("SELECT summary FROM event_window WHERE label='B'").fetchone()[0])
        self.assertEqual((s["buyers"], s["buys"], s["sells"], s["hours"][0], s["hours"][1]), (1, 2, 1, 1, 1))
        cap = s["capture"]
        self.assertEqual(len(windows.buyer_set(db, cap, MINT)), 1)       # one sender across two pools and two hours
        self.assertEqual(windows.buyer_set(db, cap, MINT, dust=100), frozenset())
