"""Tests for extended analytics, market structure, exports, cards, archive, Atom feed, and OG metadata."""
import csv
import io
import json
import unittest
import xml.etree.ElementTree as ET
from app import audit, card, context, main, publish, service, study
from tests.helpers import MINT, fake_cg, fresh_db
from tests.test_api import B, PID, client, _db as FIX
from tests.test_study import DAY, NOW, make, mint_n


class FeatureTests(unittest.TestCase):
    def test_sell_the_news_and_concentration_math_and_audit(self):
        db = fresh_db()
        T = NOW - 5 * DAY
        # 6 buyers in B so top-5 concentration is valid; 'a' buys in A and sells in B (exit)
        make(db, "sellx", MINT, T, {
            "A": [("a", True, "100"), ("b", True, "50"), ("s0", False, "20")],
            "B": [
                ("a", False, "100"),
                ("b1", True, "500"), ("b2", True, "200"), ("b3", True, "100"),
                ("b4", True, "100"), ("b5", True, "50"), ("b6", True, "50"),
                ("rt", True, "40", "RT1"), ("rt", False, "40", "RT1"),
            ],
            "C": [("b1", True, "25")],
        })
        fr = study.build_frame(db, NOW, "fixture")
        ev = fr["events"][0]
        v = ev["variants"]["keep|0"]
        self.assertEqual((v["before"], v["after"], v["delta"]), (2, 7, 5))
        self.assertEqual((v["sellers_before"], v["sellers_after"], v["sellers_delta"]), (1, 2, 1))
        self.assertEqual((v["pre_buyers_exited"], v["exit_ratio"]), (1, 0.5))
        # Dropping roundtrip RT1 removes 'rt' from both buyers and sellers in B
        vd = ev["variants"]["drop|0"]
        self.assertEqual((vd["after"], vd["sellers_after"], vd["pre_buyers_exited"]), (6, 1, 1))
        # Concentration: top5 of [500, 200, 100, 100, 50, 50, 40] = 950 / 1040
        self.assertAlmostEqual(ev["concentration"]["after_top1"], round(500 / 1040, 4))
        self.assertAlmostEqual(ev["concentration"]["after_top5"], round(950 / 1040, 4))
        self.assertIsNone(ev["concentration"]["before_top5"])   # fewer than 5 buyers in A -> withheld
        pid, note = publish.publish(db, "fixture", t=NOW)
        self.assertEqual(note, "published")
        self.assertEqual(audit.audit(db, "fixture"), [])
        # Tampering with pre_buyers_exited must be caught by audit
        row = db.execute("SELECT body FROM publication WHERE id=?", (pid,)).fetchone()
        body = json.loads(row["body"])
        body["events"][0]["variants"]["keep|0"]["pre_buyers_exited"] += 1
        db.execute("UPDATE publication SET body=? WHERE id=?", (json.dumps(body), pid))
        self.assertTrue(audit.audit(db, "fixture"))

    def test_holders_fetch_handles_points_and_404_gracefully(self):
        db = fresh_db()
        cg_ok = fake_cg(db, lambda r: (200, {"data": {"attributes": {"token_holders_list": [
            [NOW - 2 * DAY, 100], [NOW - DAY, 120], ["2026-12-13T00:00:00Z", 145],
        ]}}}))
        context.fetch_holders(db, cg_ok, MINT, NOW)
        got = context.latest(db, "holders", MINT)
        self.assertEqual(len(got["series"]), 3)
        self.assertEqual(got["series"][0][1], 100)
        cg_404 = fake_cg(db, lambda r: (404, {"error": "not found"}))
        context.fetch_holders(db, cg_404, mint_n(9), NOW)
        miss = context.latest(db, "holders", mint_n(9))
        self.assertEqual(miss["series"], [])
        self.assertEqual(miss["unavailable"], "http_404")

    def test_fixture_extended_analytics_subgroups_curve_retention_and_holders(self):
        j = client.get(B).json()
        s = j["summary"]
        self.assertIn("digest", j)
        self.assertEqual(len(j["digest"]), 64)
        self.assertIn("short", j["filter_options"])
        # Event-time curve covers 96 hours and peaks reconcile
        ec = s["event_curve"]
        self.assertEqual(len(ec["hours"]), 96)
        self.assertEqual(ec["hours"][0]["hour"], -48)
        self.assertEqual(ec["hours"][-1]["hour"], 47)
        self.assertEqual(ec["peak_before"] + ec["peak_after"], ec["peak_n"])
        self.assertGreater(ec["peak_n"], 0)
        # Multi-day retention (D7 and D14) populated in fixture
        self.assertGreater(s["repeat"]["d7"]["tokens"], 0)
        self.assertGreater(s["repeat"]["d14"]["tokens"], 0)
        self.assertIsNotNone(s["repeat"]["d7"]["pooled"]["rate"])
        # Sell-the-news, concentration, DEX summary, and holders
        self.assertEqual(s["selling"]["tokens"], s["n"])
        self.assertGreater(s["selling"]["exit_tokens"], 0)
        self.assertGreater(s["concentration"]["after_n"], 0)
        self.assertTrue(s["dex_summary"])
        self.assertGreater(s["holders"]["n"], 0)
        # Subgroup breakdowns partition the exact eligible sample
        for dim in ("by_class", "by_pool_age", "by_prior_buyers"):
            self.assertEqual(sum(g["n"] for g in s["subgroups"][dim]), s["n"])

    def test_tokens_csv_study_json_archive_and_atom_feed(self):
        q = "?drop5=1&roundtrips=drop"
        s = client.get(B + q).json()["summary"]
        tcsv = client.get(B + "/tokens.csv" + q)
        self.assertEqual(tcsv.status_code, 200)
        rows = list(csv.DictReader(io.StringIO(tcsv.text)))
        self.assertEqual(len(rows), s["n"])
        for col in ("mint", "before", "after", "delta", "exit_ratio", "d7_returned", "top5_buyer_share_after", "holders_change"):
            self.assertIn(col, rows[0])
        sjson = client.get(B + "/study.json" + q)
        self.assertEqual(sjson.status_code, 200)
        self.assertIn("attachment", sjson.headers.get("content-disposition", ""))
        self.assertEqual(sjson.json()["summary"]["n"], s["n"])
        # Archive endpoint
        arch = client.get("/api/v1/studies")
        self.assertEqual(arch.status_code, 200)
        aj = arch.json()
        self.assertGreaterEqual(aj["count"], 1)
        self.assertEqual(aj["studies"][0]["publication_id"], PID)
        # Atom feed XML
        feed = client.get("/feed.xml")
        self.assertEqual(feed.status_code, 200)
        self.assertIn("atom+xml", feed.headers["content-type"])
        root = ET.fromstring(feed.text)
        entries = root.findall("{http://www.w3.org/2005/Atom}entry")
        self.assertGreaterEqual(len(entries), 1)

    def test_event_share_card_and_zero_ties_study_card(self):
        eid = client.get(B + "/events?tab=eligible&limit=1").json()["events"][0]["event_id"]
        cj = client.get(B + f"/events/{eid}/card.json")
        self.assertEqual(cj.status_code, 200)
        self.assertIn("bars", cj.json())
        cpng = client.get(B + f"/events/{eid}/card.png")
        self.assertEqual((cpng.status_code, cpng.content[:4]), (200, b"\x89PNG"))
        # Zero-ties floating-point boundary regression check
        png = card.render_png({
            "title": "Listed", "headline": "Test zero ties", "subhead": "Sub", "n": 21, "median": 5,
            "higher": 14, "lower": 7, "ties": 0, "coverage": "Dec 2026", "as_of": "now",
            "unit": "buyers", "source": "CoinGecko", "link": "http://localhost:8000", "synthetic": True, "edited": False,
        })
        self.assertEqual(png[:4], b"\x89PNG")

    def test_og_meta_for_filtered_study_and_event(self):
        m_home = service.og_meta("/", {}, "https://listed.example", t=service.now())
        self.assertIn("/card.png", m_home["image"])
        m_filt = service.og_meta(f"/study/{PID}", {"drop5": "1"}, "https://listed.example", t=service.now())
        self.assertIn("drop5=1", m_filt["image"])
        self.assertIn("drop5=1", m_filt["url"])
        eid = client.get(B + "/events?tab=eligible&limit=1").json()["events"][0]["event_id"]
        m_ev = service.og_meta(f"/study/{PID}/event/{eid}", {}, "https://listed.example", t=service.now())
        self.assertEqual(m_ev["image"], f"https://listed.example/api/v1/studies/{PID}/events/{eid}/card.png")
        # Ensure event endpoint still contains zero 64-hex digests
        ev_resp = client.get(B + f"/events/{eid}")
        self.assertNotRegex(ev_resp.text, r"\b[0-9a-f]{64}\b")
        self.assertEqual(audit.audit(FIX, "fixture"), [])
