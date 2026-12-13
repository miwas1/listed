"""Token lookup: any listing can be found, and each result answers the study's question for that token."""
import unittest
from app import service, study
from tests.test_api import B, PID, client

KEYS = {"event_id", "coin_id", "symbol", "name", "mint", "t0", "category", "included", "reason",
        "before", "after", "delta", "new_share", "peak_hour", "timing", "match"}


def search(q, **kw):
    r = client.get(f"{B}/search", params=dict(q=q, **kw))
    assert r.status_code == 200, r.text
    return r.json()


class SearchTests(unittest.TestCase):
    def setUp(self):
        self.frame = service.load(PID)["frame"]
        self.events = self.frame["events"]
        self.with_mint = [e for e in self.events if e["mint"]]

    def test_exact_token_address_finds_exactly_that_token(self):
        e = self.with_mint[0]
        j = search(e["mint"])
        self.assertEqual(j["total"], 1)
        self.assertEqual(j["results"][0]["mint"], e["mint"])
        self.assertEqual(j["results"][0]["match"], "address")
        # addresses are case-sensitive: a lower-cased address must not match as an address
        self.assertFalse([r for r in search(e["mint"].lower())["results"] if r["match"] == "address"]
                         if e["mint"].lower() != e["mint"] else [])

    def test_duplicate_ticker_returns_separate_tokens(self):
        j = search("HUSS")
        mints = [r["mint"] for r in j["results"]]
        self.assertEqual(len(mints), 2)
        self.assertEqual(len(set(mints)), 2)
        self.assertTrue(all(r["match"] == "ticker" for r in j["results"]))

    def test_left_out_tokens_are_found_with_their_reason(self):
        _, reasons, _ = study.select(self.frame, study.normalize_filters(None))
        out = next(e for e in self.events if e["id"] in reasons)
        j = search(out["coin_id"])
        row = next(r for r in j["results"] if r["event_id"] == out["id"])
        self.assertFalse(row["included"])
        self.assertEqual(row["reason"], reasons[out["id"]])

    def test_result_shape_has_no_private_fields(self):
        j = search("fixture")
        self.assertTrue(j["results"])
        for r in j["results"]:
            self.assertEqual(set(r), KEYS)
        self.assertNotIn("sender", str(j).lower())
        self.assertEqual(j["searched"], len(self.events))

    def test_timing_matches_the_study_summary(self):
        """The per-token verdict and the study's 'peak came before listing' count use one definition."""
        s = service.study_view(PID)["summary"]
        _, reasons, _ = study.select(self.frame, study.normalize_filters(None))
        inc = [e for e in self.events if e["id"] not in reasons]
        hours = [study.peak_hour(e) for e in inc]
        self.assertEqual(sum(h is not None for h in hours), s["event_curve"]["peak_n"])
        self.assertEqual(sum(h is not None and h < 0 for h in hours), s["event_curve"]["peak_before"])
        e = next(x for x in inc if study.peak_hour(x) is not None)
        row = search(e["mint"])["results"][0]
        self.assertEqual(row["peak_hour"], study.peak_hour(e))
        self.assertEqual(row["timing"], "before" if row["peak_hour"] < 0 else "after")
        v = e["variants"]["keep|0"]
        self.assertEqual((row["before"], row["after"], row["delta"]), (v["before"], v["after"], v["delta"]))

    def test_ranking_short_queries_and_no_match(self):
        j = search("FX1")
        self.assertTrue(j["results"])
        self.assertTrue(all(r["symbol"].upper().startswith("FX1") for r in j["results"]))
        ranks = [r["match"] for r in search("fx11")["results"]]
        self.assertEqual(ranks[0], "ticker")
        self.assertEqual(search("x")["hint"], "type_more")
        self.assertEqual(search("x")["results"], [])
        none = search("zzzz-not-a-token")
        self.assertEqual((none["total"], none["results"], none["hint"]), (0, [], "no_match"))
        self.assertEqual(len(search("fixture", limit=3)["results"]), 3)
        self.assertGreater(search("fixture", limit=3)["total"], 3)
        self.assertLessEqual(len(search("fixture", limit=999)["results"]), 50)

    def test_summary_counts_cover_all_matches(self):
        j = search("fixture", limit=3)
        allr = search("fixture", limit=50)["results"]
        self.assertEqual(j["measured"], sum(r["timing"] is not None for r in allr))
        self.assertEqual(j["rush_before"], sum(r["timing"] == "before" for r in allr))

    def test_search_page_is_served_with_its_own_preview(self):
        r = client.get("/search", params={"q": "HUSS"})
        self.assertEqual(r.status_code, 200)
        self.assertIn("Look up a token", r.text)
        self.assertEqual(client.get("/searching").status_code, 404)


if __name__ == "__main__":
    unittest.main()
