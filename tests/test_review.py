"""Regression checks for the external review of 13 Dec 2026. Synthetic data only."""
import csv
import io
import json
import unittest
from app import evidence, fixture, publish, study, windows
from app.db import tx
from tests.helpers import MINT, fresh_db
from tests.test_api import B, PID, client, _db as FIX
from tests.test_study import DAY, NOW, make, mint_n, synth_frame


class Review(unittest.TestCase):
    def test_weekly_report_csv_and_card_use_the_weekly_sample(self):
        wk = client.get(B + "?week=1").json()["summary"]
        f = wk["filters"]
        q = f"?from_day={f['from_day']}&until_day={f['until_day']}"
        rows = list(csv.DictReader(io.StringIO(client.get(B + "/summary.csv" + q).text)))
        self.assertEqual(sum(1 for r in rows if r["level"] == "token"), wk["n"])
        self.assertEqual(client.get(B + "/card.json" + q).json()["n"], wk["n"])

    def test_register_rows_use_the_same_counting_rules_as_the_chart(self):
        q = "?roundtrips=drop&dust=10"
        pts = {p["event_id"]: p for p in client.get(B + q).json()["summary"]["points"]}
        rows = client.get(B + "/events" + q + "&tab=eligible&limit=200").json()["events"]
        self.assertEqual(len(rows), len(pts))
        for r in rows:
            p = pts[r["event_id"]]
            self.assertEqual((r["before"], r["after"], r["delta"]), (p["before"], p["after"], p["delta"]))

    def test_purged_capture_before_replacement_does_not_break_publication(self):
        db = fresh_db()
        T = NOW - 5 * DAY
        make(db, "gone", MINT, T, {"A": [("a", True)], "B": [("a", True), ("b", True)]})
        make(db, "stay", mint_n(4), T + 9, {"A": [("a", True)], "B": [("c", True)]})
        cap = db.execute("SELECT capture_id FROM event_window WHERE subject=? AND label='B'", (MINT,)).fetchone()[0]
        with tx(db):
            db.execute("DELETE FROM capture WHERE id=?", (cap,))
        fr = study.build_frame(db, NOW, "fixture")
        s = study.aggregate(fr)
        self.assertEqual((s["n"], s["reasons"].get("expired")), (1, 1))
        self.assertEqual(publish.publish(db, "fixture", t=NOW)[1], "published")

    def test_shrunken_refresh_does_not_replace_a_valid_publication(self):
        db = fresh_db()
        T = NOW - 5 * DAY
        for i in range(6):
            make(db, f"t{i}", mint_n(10 + i), T + i, {"A": [("a", True)], "B": [("a", True), ("b", True)]})
        p1, _ = publish.publish(db, "fixture", t=NOW)
        with tx(db):
            db.execute("DELETE FROM capture WHERE id IN (SELECT capture_id FROM event_window WHERE label='B' LIMIT 4)")
        self.assertEqual(publish.publish(db, "fixture", t=NOW + 60), (None, "degraded_inputs"))
        self.assertEqual(publish.latest(db, "fixture", NOW + 61)["id"], p1)

    def test_seed_twice_keeps_the_sample(self):
        db = fresh_db()
        a = study.aggregate(json.loads(db.execute("SELECT body FROM publication WHERE id=?", (fixture.seed(db, as_of=NOW),)).fetchone()[0]))
        b = study.aggregate(json.loads(db.execute("SELECT body FROM publication WHERE id=?", (fixture.seed(db, as_of=NOW + 3600),)).fetchone()[0]))
        self.assertGreaterEqual(a["n"], 15)
        self.assertEqual(a["n"], b["n"])

    def test_evidence_survives_a_capture_refresh(self):
        frame = json.loads(FIX.execute("SELECT body FROM publication WHERE id=?", (PID,)).fetchone()[0])
        s = study.aggregate(frame)
        with_ev = sum(1 for p in s["points"] if p["evidence_checked"] > 0)
        self.assertEqual(with_ev, s["n"])                               # every sampled token carries checked transactions
        row = FIX.execute("SELECT detail FROM proof LIMIT 1").fetchone()
        self.assertIn("event", json.loads(row[0]))                      # keyed by event, not by a capture that will be replaced

    def test_shared_report_outlives_its_raw_inputs_and_card_keeps_filters(self):
        db = fresh_db()
        T = NOW - 5 * DAY
        make(db, "life", MINT, T, {"A": [("a", True)], "B": [("a", True), ("b", True)]})
        pid, _ = publish.publish(db, "fixture", t=NOW)
        row = db.execute("SELECT expires FROM publication WHERE id=?", (pid,)).fetchone()
        cap = db.execute("SELECT MIN(expires) FROM capture WHERE resource='trades'").fetchone()[0]
        self.assertGreaterEqual(row[0] - NOW, 6 * DAY)
        self.assertLess(cap - NOW, 2 * DAY)                             # raw inputs still expire within a day
        card = client.get(B + "/card.json?min_before=5&drop5=1").json()
        self.assertIn("min_before=5", card["link"])
        self.assertIn("drop5=1", card["link"])
        self.assertNotIn("?", client.get(B + "/card.json").json()["link"])

    def test_short_pre_listing_history_is_excluded_by_default_and_optional(self):
        over = {"e1": {"earliest_pool": NOW - 6 * DAY + 60 - 3600}, "e2": {"earliest_pool": NOW - 30 * DAY}}
        fr = synth_frame([1, 2, 3, 4, 5, 6], **over)
        s = study.aggregate(fr)
        self.assertEqual((s["n"], s["reasons"]), (5, {"short_baseline": 1}))
        self.assertEqual(study.aggregate(fr, {"short": 1})["n"], 6)

    def test_buyer_turnover_is_reported_with_its_denominators(self):
        fr = synth_frame([-5, -4, 3])
        for e, (before, after, appeared) in zip(fr["events"], [(10, 5, 4), (10, 6, 1), (10, 13, 9)]):
            for v in e["variants"].values():
                v.update(before=before, after=after, delta=after - before, appeared=appeared)
        t = study.aggregate(fr)["turnover"]
        self.assertEqual((t["tokens"], t["decliners"], t["decliners_majority_new"], t["majority_new"]), (3, 2, 1, 2))
        self.assertAlmostEqual(t["median_new_share"], 9 / 13)
