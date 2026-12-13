"""Step 10 acceptance invariants on synthetic data."""
import json
import unittest
from app import activations as act, audit, peers, publish, study, windows, jobs
from app.collector import tagger
from tests.helpers import KEY, MINT, fake_cg, fresh_db, leg, page
from tests.test_api import _db as FIX, PID
from tests.test_study import DAY, NOW, make, mint_n, synth_frame

TAG = tagger(KEY)


class Acceptance(unittest.TestCase):
    def test_sender_in_three_pools_and_six_hours_is_one_daily_buyer(self):
        db = fresh_db()
        T = NOW - 5 * DAY
        rows = [("w", True, "5", None, h * 3600 + 5) for h in range(6)]
        make(db, "multi", MINT, T, {"A": [("z", True)], "B": rows})
        # spread the same sender across three pools
        db.execute("UPDATE leg SET pool='P'||(CAST(substr(rid,-1) AS INTEGER)%3) WHERE rid LIKE 'multiB%'")
        e = study.build_frame(db, NOW, "fixture")["events"][0]
        self.assertEqual(e["variants"]["keep|0"]["after"], 1)
        self.assertEqual(sum(e["series"]["buyers"][48:72]), 6)           # six hourly appearances, never summed into the day

    def test_c_incomplete_only_withholds_repeat_rate(self):
        db = fresh_db()
        T = NOW - 5 * DAY
        make(db, "conly", MINT, T, {"A": [("a", True)], "B": [("a", True), ("b", True)], "C": "fail"})
        s = study.aggregate(study.build_frame(db, NOW, "fixture"))
        self.assertEqual((s["n"], s["median"], s["repeat"]["tokens"], s["repeat"]["unavailable"]), (1, 1, 0, 1))

    def test_missing_usd_on_a_buy_still_counts_buyer_but_not_volume(self):
        db = fresh_db()
        T = NOW - 5 * DAY
        make(db, "nousd", MINT, T, {"A": [("a", True)], "B": [("a", True, None), ("b", True)]})
        e = study.build_frame(db, NOW, "fixture")["events"][0]
        self.assertEqual(e["variants"]["keep|0"]["after"], 2)
        self.assertIsNone(e["volume"])
        self.assertIsNone(e["windows"]["B"]["gross_usd"])

    def test_issuer_cluster_is_resampled_together_and_seeded(self):
        recs = [{"mint": f"m{i:02d}", "cluster": "issuer" if i < 6 else f"m{i:02d}", "delta": i - 8} for i in range(24)]
        from engine.listed import summarize
        a, b = summarize(recs), summarize(list(reversed(recs)))
        self.assertEqual(a, b)
        self.assertEqual(a["clusters"], 19)
        self.assertIsNotNone(a["ci95"])

    def test_denominator_change_agrees_everywhere(self):
        fr = synth_frame(list(range(-6, 9)), e2={"category": "unknown"})
        for f in ({}, {"class": "community,unknown"}, {"min_before": 20}, {"drop5": 1}):
            s = study.aggregate(fr, f)
            self.assertEqual(s["n"], len(s["points"]))
            self.assertEqual(s["n"], s["funnel"][-2]["count"])
            self.assertEqual(s["n"] + sum(s["reasons"].values()), len(fr["events"]))
            self.assertEqual(s["n"], s["higher"] + s["lower"] + s["ties"])

    def test_sparse_feed_gives_an_honest_coverage_view(self):
        db = fresh_db()
        act.sync_feed(db, fake_cg(db, lambda r: (200, [] if "list" in r.url.path else {})), NOW)
        self.assertEqual(publish.publish(db, "fixture", t=NOW), (None, "no_inventory"))
        s = study.aggregate(synth_frame([]))
        self.assertEqual((s["n"], s["tier"], s["median"]), (0, "funnel", None))
        self.assertIn("No listing", s["headline"])

    def test_fixture_study_has_every_required_edge_case(self):
        frame = json.loads(FIX.execute("SELECT body FROM publication WHERE id=?", (PID,)).fetchone()[0])
        ev = frame["events"]
        mints = {e["mint"] for e in ev if e["mint"]}
        self.assertGreaterEqual(len(mints), 25)
        s = study.aggregate(frame)
        r = s["reasons"]
        for need in ("category_lending_receipt", "category_unknown", "capped", "no_baseline", "empty_review", "multi_chain", "pending", "non_solana", "unmapped"):
            self.assertIn(need, r, need)
        self.assertEqual(sum(1 for e in ev if e["symbol"] == "HUSS"), 2)
        self.assertTrue(any(e["issuer"] for e in ev))
        self.assertTrue(any(e["windows"].get("C", {}).get("state") == "error" for e in ev))
        self.assertTrue(any(e["windows"].get("A", {}).get("buyers") == 0 and e["windows"]["A"]["state"] == "complete" for e in ev))   # sell-only period
        self.assertTrue(any(e["peer_reason"] for e in ev))                                       # a missing control
        self.assertGreater(max(p["before"] for p in s["points"]), 5 * sorted(p["before"] for p in s["points"])[len(s["points"]) // 2])  # one very large observation
        self.assertEqual(study.aggregate(frame, {"class": "wrapped"})["n"], 0)                   # an empty class
        self.assertGreaterEqual(s["n"], 20)
        self.assertGreater(s["comparison"]["matched_n"], 0)

    def test_audit_recount_matches_publication_and_catches_tampering(self):
        self.assertEqual(audit.audit(FIX, "fixture"), [])
        row = FIX.execute("SELECT id,body FROM publication WHERE id=?", (PID,)).fetchone()
        body = json.loads(row["body"])
        target = next(e for e in body["events"] if e["variants"].get("keep|0"))
        target["variants"]["keep|0"]["after"] += 1
        target["variants"]["keep|0"]["delta"] += 1
        FIX.execute("UPDATE publication SET body=? WHERE id=?", (json.dumps(body), PID))
        try:
            self.assertTrue(audit.audit(FIX, "fixture"))
        finally:
            FIX.execute("UPDATE publication SET body=? WHERE id=?", (row["body"], PID))

    def test_refresh_keeps_original_publication_readable(self):
        db = fresh_db()
        T = NOW - 5 * DAY
        make(db, "keep", MINT, T, {"A": [("a", True)], "B": [("a", True), ("b", True)]})
        p1, _ = publish.publish(db, "fixture", t=NOW)
        make(db, "more", mint_n(3), T + 50, {"A": [("a", True)], "B": [("c", True)]})
        p2, _ = publish.publish(db, "fixture", t=NOW + 10)
        self.assertNotEqual(p1, p2)
        self.assertEqual(db.execute("SELECT COUNT(*) FROM publication WHERE id=?", (p1,)).fetchone()[0], 1)   # still served by id
        self.assertEqual(publish.latest(db, "fixture", NOW + 11)["id"], p2)

    def test_peer_selection_is_frozen_before_outcomes(self):
        rows = FIX.execute("SELECT pre_json FROM comparison WHERE selected=1").fetchall()
        self.assertTrue(rows)
        for r in rows:
            pre = json.loads(r[0])
            self.assertIn("subject", pre)
            self.assertTrue({"age_hours", "gross_usd", "buyers", "price_return"} <= set(pre))
