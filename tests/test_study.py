import json
import unittest
from app import activations as act, study, windows
from app.collector import tagger
from tests.helpers import KEY, MINT, fake_cg, fresh_db, leg, page
from tests.test_register import feed_handler

DAY = 86400
NOW = 1_797_000_000


def make(db, coin, mint, t0, wins, cats=None, plat=None):
    """wins: {label: [(sender, buy, usd, sig?), ...] | 'fail' | None(empty)}"""
    feed = [{"id": r["coin_id"], "symbol": r["symbol"], "name": r["name"], "activated_at": r["t0"]}
            for r in db.execute("SELECT * FROM activation")] + [{"id": coin, "symbol": coin.upper()[:4], "name": coin, "activated_at": t0}]
    plats = {r["coin_id"]: {"solana": r["mint"]} for r in db.execute("SELECT * FROM activation WHERE mint IS NOT NULL")}
    plats[coin] = dict({"solana": mint}, **(plat or {}))
    act.sync_feed(db, fake_cg(db, feed_handler(feed, plats, cats)), NOW - 100 + len(feed))
    eid = act.event_id(coin, t0)
    tag = tagger(KEY)
    for label, rows in wins.items():
        lo, _ = windows.bounds(t0, label)
        def h(req, rows=rows, lo=lo, label=label):
            if rows == "fail":
                return 200, {"data": []}
            data = []
            for i, r in enumerate(rows or []):
                sender, buy = r[0], r[1]
                usd = r[2] if len(r) > 2 else "5"
                sig = r[3] if len(r) > 3 else None
                off = r[4] if len(r) > 4 else 10 + i
                data.append(leg(f"{coin}{label}{i}", lo + off, sender, buy, mint=mint, usd=usd, sig=sig, price="2" if label == "B" else "1"))
            return 200, page(data, None)
        windows.run_window(db, fake_cg(db, h), tag, eid, mint, t0, label, 5)
    return eid


def mint_n(i):
    return "So1FakeMint11111111111111111111111111111" + "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"[i // 40] + "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefg"[i % 40] + "Z"


class EventMath(unittest.TestCase):
    def test_worked_example(self):
        db = fresh_db()
        T = NOW - 5 * DAY + 37022            # an activation second inside a clock hour (10:17:02-style)
        eid = make(db, "worked", MINT, T, {
            "A": [("a", True), ("b", True)],
            "B": [("a", True), ("c", True), ("c", True), ("d", True)],
            "C": [("a", True), ("d", True)]})
        ev = {e["id"]: e for e in study.build_frame(db, NOW, "fixture")["events"]}[eid]
        v = ev["variants"]["keep|0"]
        self.assertEqual((v["before"], v["after"], v["delta"], v["appeared"], v["returned"], v["repeat_ratio"]), (2, 3, 1, 2, 1, 0.5))
        self.assertEqual(sum(x or 0 for x in ev["series"]["buyers"][24:48]), 2)
        self.assertEqual(ev["price"]["missing"], "fewer_than_3_prices")

    def test_boundaries_at_T_T24_T48(self):
        db = fresh_db()
        T = NOW - 5 * DAY
        eid = make(db, "edge", MINT, T, {
            "A": [("x", True, "5", None, DAY - 1)],
            "B": [("atT", True, "5", None, 0), ("last", True, "5", None, DAY - 1)],
            "C": [("atT24", True, "5", None, 0)]})
        s = {r["label"]: json.loads(r["summary"]) for r in db.execute("SELECT label,summary FROM event_window")}
        self.assertEqual((s["A"]["hours"][23], s["B"]["hours"][0], s["B"]["hours"][23], s["C"]["hours"][0]), (1, 1, 1, 1))

    def test_missing_c_keeps_delta_and_sales_only_baseline_is_zero(self):
        db = fresh_db()
        T = NOW - 5 * DAY
        eid = make(db, "sells", MINT, T, {"A": [("s", False)], "B": [("p", True), ("r", True)], "C": "fail"})
        fr = study.build_frame(db, NOW, "fixture")
        v = fr["events"][0]["variants"]["keep|0"]
        self.assertEqual((v["before"], v["delta"], v["repeat_ratio"]), (0, 2, None))
        s = study.aggregate(fr)
        self.assertEqual((s["n"], s["pct"]["zero_baseline"], s["pct"]["median"], s["repeat"]["tokens"]), (1, 1, None, 0))

    def test_failed_a_withholds_delta_and_empty_states(self):
        db = fresh_db()
        T = NOW - 5 * DAY
        make(db, "bada", MINT, T, {"A": "fail", "B": [("p", True)], "C": [("p", True)]})
        make(db, "nobase", mint_n(1), T + 5, {"A": None, "B": [("p", True)]})
        make(db, "nopost", mint_n(2), T + 9, {"A": [("p", True), ("q", True)], "B": None})
        fr = study.build_frame(db, NOW, "fixture")
        s = study.aggregate(fr)
        self.assertEqual(s["n"], 0)
        self.assertEqual(s["reasons"], {"empty_review": 1, "incomplete": 1, "no_baseline": 1})
        self.assertEqual(s["sensitivity"]["empty_post_as_zero"], {"added": 1, "n": 1, "median": -2})
        self.assertEqual(s["tier"], "funnel")

    def test_roundtrip_and_dust_variants(self):
        db = fresh_db()
        T = NOW - 5 * DAY
        make(db, "var", MINT, T, {
            "A": [("a", True, "50")],
            "B": [("a", True, "50"), ("bot", True, "500", "RT"), ("bot", False, "500", "RT"), ("tiny", True, "0.4"), ("nop", True, None)]})
        v = study.build_frame(db, NOW, "fixture")["events"][0]["variants"]
        self.assertEqual(v["keep|0"]["after"], 4)                 # missing price still counts by default
        self.assertEqual(v["drop|0"]["after"], 3)
        self.assertIsNone(v["keep|1"])                            # missing amount -> dust sensitivity unavailable
        self.assertEqual(study.aggregate(study.build_frame(db, NOW, "fixture"), {"dust": 1})["reasons"], {"dust_unavailable": 1})


def synth_frame(deltas, **over):
    ev = []
    for i, d in enumerate(deltas):
        e = {"id": f"e{i}", "coin_id": f"c{i}", "symbol": f"S{i}", "name": f"N{i}", "mint": f"M{i:03d}", "category": "community",
             "issuer": None, "cluster": f"M{i:03d}", "t0": NOW - 6 * DAY + i * 60, "status": "ok", "platforms": [], "labels": [],
             "windows": {"A": {"state": "complete", "buyers": 10}, "B": {"state": "complete"}}, "pending": [],
             "variants": {k: {"before": 10, "after": 10 + d, "delta": d, "appeared": 4, "returned": 1, "repeat_ratio": .25} for k in
                          ("keep|0", "drop|0", "keep|1", "keep|10", "drop|1", "drop|10")},
             "shifted": {"keep|0": {"before": 9, "after": 10, "delta": 1}}, "volume": {"before": "100", "after": "150", "change": "50"},
             "price": {"change": 0.1}, "pre_gross": str(100 + i), "adjusted": None, "peers": [], "evidence": []}
        e.update(over.get(e["id"], {}))
        ev.append(e)
    return {"mode": "fixture", "as_of": NOW, "events": ev}


class StudyTests(unittest.TestCase):
    def test_exit_check_five_events(self):
        s = study.aggregate(synth_frame([-10, 0, 1, 2, 1000]))
        self.assertEqual((s["n"], s["median"], s["middle50"], s["higher"], s["ties"], s["ci95"]), (5, 1, [0, 2], 3, 1, None))
        self.assertEqual((s["interval_reason"], s["tier"], s["leave_one_out"]), ("small_sample", "pilot", [0.5, 1.5]))
        self.assertEqual(s["comparison"]["reason"], "insufficient_peers")
        self.assertIn("3 of 5", s["headline"])

    def test_interval_needs_20_tokens_and_10_clusters_and_is_deterministic(self):
        fr = synth_frame(list(range(-5, 20)))
        a, b = study.aggregate(fr), study.aggregate(fr)
        self.assertEqual(a["ci95"], b["ci95"])
        self.assertIsNotNone(a["ci95"])
        over = {f"e{i}": {"cluster": "issuerX"} for i in range(20)}
        self.assertEqual(study.aggregate(synth_frame(list(range(-5, 20)), **over))["interval_reason"], "too_few_clusters")

    def test_filters_recompute_everything_with_identical_ids(self):
        fr = synth_frame(list(range(12)), e3={"category": "stable"}, e4={"platforms": ["base"]}, e5={"pending": ["B"]})
        base = study.aggregate(fr)
        self.assertEqual((base["n"], base["reasons"]), (9, {"category_stable": 1, "multi_chain": 1, "pending": 1}))
        self.assertEqual(sum(x["count"] for x in base["funnel"][-2:-1]), 9)
        d5 = study.aggregate(fr, {"drop5": "1"})
        self.assertEqual(d5["notes"]["drop5"], "the 'remove the five most-traded tokens' rule is off because fewer than ten tokens have a dollar value on every trade")
        wide = study.aggregate(fr, {"class": "community,stable", "multi": 1, "drop5": 1})
        self.assertEqual((wide["n"], wide["reasons"]["top5_pre_volume"]), (6, 5))
        self.assertEqual(len(wide["points"]), wide["n"])
        self.assertEqual(wide["contributing"]["delta"], [p["event_id"] for p in wide["points"]])
        self.assertFalse(wide["is_default"])
        for bad in ({"dust": 3}, {"class": "nope"}, {"from_day": "2026-13-40"}, {"zzz": 1}, {"from_day": "2026-12-02", "until_day": "2026-12-01"}):
            with self.assertRaises(ValueError):
                study.normalize_filters(bad)

    def test_timing_and_weekly(self):
        fr = synth_frame([3] * 6)
        s = study.aggregate(fr)
        self.assertEqual((s["timing"]["n"], s["timing"]["median_actual"], s["timing"]["median_shifted"], s["timing"]["median_difference"]), (6, 3, 1, 2))
        w = study.weekly(fr)
        self.assertEqual(study.day_start(w["until_day"]) - study.day_start(w["from_day"]), 7 * DAY)
        self.assertTrue(w["partial_coverage"])
