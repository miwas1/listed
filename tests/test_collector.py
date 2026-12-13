import unittest
from app.collector import capture_trades, normalized_dump, tagger, find_usable
from app.providers.cg import ProviderError
from tests.helpers import MINT, KEY, Clock, fake_cg, fresh_db, leg, page

LO = 1_796_000_000
HI = LO + 86400
TAG = tagger(KEY)


def scripted(pages):
    """Serve pages keyed by cursor param."""
    def h(req):
        return 200, pages[req.url.params.get("cursor")]
    return h


TWO = {None: page([leg("r3", LO + 300), leg("r2", LO + 200, sender="w2")], "c1"),
       "c1": page([leg("r2", LO + 200, sender="w2"), leg("r1", LO + 100, buy=False)], None)}


class CollectorTests(unittest.TestCase):
    def test_two_pages_descending_with_repeated_boundary_leg(self):
        db = fresh_db()
        cg = fake_cg(db, scripted(TWO))
        cap = capture_trades(db, cg, MINT, LO, HI, TAG)
        self.assertEqual((cap["state"], cap["pages"]), ("complete", 2))
        self.assertEqual(len(normalized_dump(db, cap["id"])), 3)
        q = cg.seen[0].url.params
        self.assertEqual((q["from"], q["to"], q["per_page"], q["include_anomalous"]), (str(LO), str(HI - 1), "300", "false"))
        self.assertNotIn("cursor", q)
        self.assertEqual(cg.seen[1].url.params["cursor"], "c1")

    def test_restart_between_pages_matches_uninterrupted_run(self):
        a = fresh_db()
        ref = capture_trades(a, fake_cg(a, scripted(TWO)), MINT, LO, HI, TAG)
        b = fresh_db()
        calls = {"n": 0}
        def flaky(req):
            calls["n"] += 1
            if calls["n"] == 2:
                return 401, {"error": "no"}
            return 200, TWO[req.url.params.get("cursor")]
        with self.assertRaises(ProviderError):
            capture_trades(b, fake_cg(b, flaky), MINT, LO, HI, TAG)
        self.assertEqual(b.execute("SELECT state,pages,cursor FROM capture").fetchone()[:], ("running", 1, "c1"))
        self.assertIsNone(find_usable(b, MINT, LO, HI, t=LO))          # not consumable before the terminal page
        cg2 = fake_cg(b, scripted(TWO))
        cap = capture_trades(b, cg2, MINT, LO, HI, TAG)
        self.assertEqual(cg2.seen[0].url.params["cursor"], "c1")       # resumed from the stored cursor
        self.assertEqual(normalized_dump(b, cap["id"]), normalized_dump(a, ref["id"]))

    def test_failures_never_complete(self):
        cases = {
            "missing_meta": {None: {"data": []}},
            "cursor_repeated": {None: page([leg("a", LO + 5)], "x"), "x": page([leg("b", LO + 4)], "x")},
            "conflicting_id": {None: page([leg("a", LO + 5)], "x"), "x": page([leg("a", LO + 5, sender="zz")], None)},
            "window_mismatch": {None: page([leg("a", HI)], None)},
            "leg_mint_mismatch": {None: page([leg("a", LO + 1, mint="So1FakeMint1111111111111111111111111111111B")], None)},
        }
        for reason, pages in cases.items():
            db = fresh_db()
            cap = capture_trades(db, fake_cg(db, scripted(pages)), MINT, LO, HI, TAG)
            self.assertEqual((cap["state"], cap["reason"]), ("error", reason), reason)
            self.assertIsNone(find_usable(db, MINT, LO, HI, t=LO))

    def test_page_cap_is_partial_and_fewer_than_300_never_ends(self):
        db = fresh_db()
        pages = {None: page([leg("a", LO + 9)], "p1"), "p1": page([leg("b", LO + 8)], "p2"),
                 "p2": page([leg("c", LO + 7)], None)}
        cap = capture_trades(db, fake_cg(db, scripted(pages)), MINT, LO, HI, TAG, max_pages=2)
        self.assertEqual((cap["state"], cap["reason"], cap["pages"]), ("partial", "page_cap", 2))

    def test_empty_is_recorded_separately_and_error_is_not_empty(self):
        db = fresh_db()
        self.assertEqual(capture_trades(db, fake_cg(db, scripted({None: page([], None)})), MINT, LO, HI, TAG)["state"], "empty")
        db = fresh_db()
        cap = capture_trades(db, fake_cg(db, lambda r: (404, {"e": 1})), MINT, LO, HI, TAG)
        self.assertEqual(cap["state"], "error")

    def test_rejected_cursor_requires_fresh_capture(self):
        db = fresh_db()
        def h(req):
            return (400, {"e": 1}) if req.url.params.get("cursor") else (200, page([leg("a", LO + 9)], "gone"))
        cap = capture_trades(db, fake_cg(db, h), MINT, LO, HI, TAG)
        self.assertEqual((cap["state"], cap["reason"]), ("error", "cursor_rejected"))
        cap2 = capture_trades(db, fake_cg(db, scripted({None: page([leg("a", LO + 9)], None)})), MINT, LO, HI, TAG)
        self.assertNotEqual(cap2["id"], cap["id"])
        self.assertEqual(cap2["state"], "complete")

    def test_usage_cap_prevents_next_request_and_reuse_costs_nothing(self):
        db = fresh_db()
        cg = fake_cg(db, scripted(TWO), day_limit=2)
        capture_trades(db, cg, MINT, LO, HI, TAG)
        with self.assertRaises(ProviderError) as e:
            cg.get("/coins/list/new")
        self.assertEqual(e.exception.kind, "budget")
        self.assertEqual(len(cg.seen), 2)
        capture_trades(db, cg, MINT, LO, HI, TAG)          # cached, zero provider requests
        self.assertEqual(len(cg.seen), 2)

    def test_no_credential_leak_and_429_and_retries(self):
        db = fresh_db()
        clock = Clock()
        cg = fake_cg(db, lambda r: (429, "CG-fake-key-000 slow down", {"retry-after": "7"}), clock=clock)
        with self.assertRaises(ProviderError) as e:
            cg.get("/coins/list/new")
        self.assertEqual((e.exception.reason, e.exception.retry_after), ("http_429", 7))
        self.assertNotIn("CG-fake", repr(e.exception) + str(e.exception) + repr(cg))
        n = {"n": 0}
        def flaky(r):
            n["n"] += 1
            return (503, "x") if n["n"] < 3 else (200, [])
        cg = fake_cg(db, flaky, clock=clock)
        self.assertEqual(cg.get("/coins/list/new"), [])
        self.assertEqual(db.execute("SELECT calls FROM usage").fetchone()[0], 4)   # failed attempts recorded
        with self.assertRaises(ValueError):
            cg.get("/simple/price")
        self.assertEqual(str(cg.seen[0].headers.get("x-cg-pro-api-key")), "CG-fake-key-000")

    def test_sender_is_tagged_not_stored(self):
        db = fresh_db()
        cap = capture_trades(db, fake_cg(db, scripted({None: page([leg("a", LO + 9, sender="RawWalletAddr")], None)})), MINT, LO, HI, TAG)
        dump = repr(normalized_dump(db, cap["id"]))
        self.assertNotIn("RawWalletAddr", dump)
        self.assertIn(TAG("RawWalletAddr"), dump)
