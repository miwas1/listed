"""API contract tests on a frozen synthetic fixture. Zero provider requests are possible here."""
import csv
import io
import os
import tempfile
import unittest

_dir = tempfile.mkdtemp()
os.environ.update(APP_MODE="fixture", DATA_DIR=_dir, COINGECKO_API_KEY="", SENDER_HMAC_KEY="f" * 40)

from fastapi.testclient import TestClient          # noqa: E402
from app import config, fixture, service           # noqa: E402
from app.db import connect, init                   # noqa: E402

config.settings.cache_clear()
AS_OF = 1_797_000_000
_db = connect()
init(_db)
PID = fixture.seed(_db, as_of=AS_OF)
service.reset()
_real_now = service.now
service.now = lambda: AS_OF + 60
from app.main import app                           # noqa: E402

client = TestClient(app)
B = f"/api/v1/studies/{PID}"


class ApiTests(unittest.TestCase):
    def test_health_has_no_keys_or_paths(self):
        r = client.get("/api/v1/health")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(set(r.json()), {"status", "mode", "version", "worker", "time"})
        self.assertNotIn(_dir, r.text)
        self.assertEqual(client.get("/api/v1/ready").json()["publication_id"], PID)

    def test_envelope_and_latest(self):
        j = client.get("/api/v1/studies/latest").json()
        for k in ("mode", "publication_id", "as_of", "expires", "version", "source"):
            self.assertIn(k, j)
        self.assertEqual((j["mode"], j["publication_id"]), ("fixture", PID))

    def test_same_numbers_in_api_csv_and_card_after_a_filter(self):
        q = "?class=community,protocol,unknown&multi=1&min_before=5&roundtrips=drop"
        s = client.get(B + q).json()["summary"]
        self.assertFalse(s["is_default"])
        rows = list(csv.DictReader(io.StringIO(client.get(B + "/summary.csv" + q).text)))
        get = lambda k: next(r for r in rows if r["key"] == k)
        self.assertEqual(int(get("median_change_distinct_buying_addresses")["n"]), s["n"])
        self.assertEqual(float(get("median_change_distinct_buying_addresses")["value"]), s["median"])
        self.assertEqual(int(get("tokens_higher")["value"]), s["higher"])
        self.assertEqual(sum(1 for r in rows if r["level"] == "token"), s["n"])
        card = client.get(B + "/card.json" + q).json()
        self.assertEqual((card["n"], card["median"], card["higher"], card["edited"], card["synthetic"]), (s["n"], s["median"], s["higher"], True, True))
        png = client.get(B + "/card.png" + q)
        self.assertEqual((png.status_code, png.content[:4]), (200, b"\x89PNG"))
        base = client.get(B).json()
        self.assertNotEqual(base["summary"]["n"], s["n"])
        self.assertEqual(base["baseline"]["n"], base["summary"]["n"])

    def test_events_search_pagination_and_duplicate_ticker(self):
        j = client.get(B + "/events?q=HUSS").json()
        self.assertEqual(len({e["mint"] for e in j["events"]}), 2)            # two drilldowns, never merged
        p1 = client.get(B + "/events?limit=10").json()
        p2 = client.get(B + f"/events?limit=10&cursor={p1['next_cursor']}").json()
        self.assertEqual(len({e["event_id"] for e in p1["events"] + p2["events"]}), 20)
        ex = client.get(B + "/events?tab=excluded&limit=200").json()
        self.assertTrue(all(e["reason"] for e in ex["events"]))
        self.assertIn("category_lending_receipt", {e["reason"] for e in ex["events"]})

    def test_event_detail_has_formula_inputs_and_no_sender_tags(self):
        eid = client.get(B + "/events?tab=eligible&limit=1").json()["events"][0]["event_id"]
        r = client.get(B + f"/events/{eid}")
        e = r.json()["event"]
        v = e["variants"]["keep|0"]
        self.assertEqual(v["delta"], v["after"] - v["before"])
        self.assertEqual(len(e["series"]["buyers"]), 96)
        self.assertTrue(e["evidence"])
        self.assertNotRegex(r.text, r"\b[0-9a-f]{64}\b")                       # no HMAC digests leave the server
        self.assertNotIn("FixWallet", r.text)

    def test_guess_does_not_leak_the_answer(self):
        g = client.get(B + "/guess").json()
        self.assertTrue(g["available"])
        self.assertEqual(set(g) - {"mode", "publication_id", "as_of", "expires", "version", "source"},
                         {"available", "challenge_id", "slots", "bins", "total", "unit"})
        self.assertEqual(len(g["bins"]), 48)
        r = client.get(B + f"/guess/{g['challenge_id']}/reveal?hour=20").json()
        self.assertTrue(12 <= r["actual_slot"] <= 36)
        self.assertEqual(r["error_hours"], abs(20 - r["actual_slot"]))
        self.assertEqual(client.get(B + f"/guess/{g['challenge_id']}/reveal?hour=99").status_code, 422)
        slots = {client.get(B + f"/guess/{client.get(B + f'/guess?skip={k}').json()['challenge_id']}/reveal?hour=0").json()["actual_slot"] for k in range(8)}
        self.assertGreater(len(slots), 1)                                      # not a predictable middle

    def test_errors(self):
        self.assertEqual(client.get("/api/v1/studies/not-a-uuid").status_code, 404)
        self.assertEqual(client.get("/api/v1/studies/00000000-0000-4000-8000-000000000000").status_code, 404)
        self.assertEqual(client.get(B + "?dust=7").status_code, 422)
        self.assertEqual(client.get(B + "?bogus=1").status_code, 422)
        r = client.get("/api/v1/nope")
        self.assertEqual((r.status_code, r.json()["error"]["code"]), (404, "not_found"))
        self.assertIn("X-Request-Id", r.headers)

    def test_expired_publication_is_410_with_alternative(self):
        old = service.now
        import app.service as svc
        exp = _db.execute("SELECT expires FROM publication WHERE id=?", (PID,)).fetchone()[0]
        try:
            svc.now = lambda: exp + 5
            r = client.get(B)
            self.assertEqual(r.status_code, 410)
            self.assertIn("alternative", r.json()["error"])
            self.assertEqual(client.get("/api/v1/ready").status_code, 503)
        finally:
            svc.now = old

    def test_csv_formula_injection_guard(self):
        self.assertEqual(service._safe("=1+1"), "'=1+1")
        self.assertEqual(service._safe("@x"), "'@x")
        self.assertEqual(service._safe(-5), "-5")

    def test_twenty_filter_changes_make_zero_provider_requests(self):
        before = _db.execute("SELECT COALESCE(SUM(calls),0) FROM usage WHERE provider IN ('coingecko','fixture')").fetchone()[0]
        for i in range(20):
            self.assertEqual(client.get(B + f"?min_before={(0, 5, 20)[i % 3]}&dust={(0, 1, 10)[i % 3]}&drop5={i % 2}").status_code, 200)
        after = _db.execute("SELECT COALESCE(SUM(calls),0) FROM usage WHERE provider IN ('coingecko','fixture')").fetchone()[0]
        self.assertEqual(before, after)
