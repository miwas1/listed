import unittest
from engine.feed import get_trades, Incomplete, instant

MINT = "A"*44


class Fake:
    def __init__(self,*pages):
        self.requests, self.pages = [],iter(pages)
    def get(self,path,**params):
        self.requests.append((path,params))
        return next(self.pages)


def batch(cursor, sig="sig", rid="r1"):
    return {"data":[{"id":rid,"attributes":{"block_timestamp":"2026-01-01T00:00:00Z","tx_hash":sig}}],
            "meta":{"next_cursor":cursor}}


T = 1767225600


class FeedTests(unittest.TestCase):
    def test_cursor(self):
        api = Fake(batch("x+y="),batch(None))
        rows,n = get_trades(api,"tokens",MINT,T,T+1)
        self.assertEqual((list(rows),n),(["r1"],2))
        self.assertEqual(api.requests[0][1]["to"],T)
        self.assertEqual(api.requests[1][1]["cursor"],"x+y=")
        self.assertNotIn("token",api.requests[1][1])
    def test_pool_distinct_legs(self):
        api = Fake(batch("n"),batch(None,rid="r2"))
        self.assertEqual(len(get_trades(api,"pools",MINT,T,T+2)[0]),2)
        self.assertEqual(api.requests[0][1]["token"],"base")
    def test_incomplete(self):
        for pages,cap in [([batch("n")],1),([batch("x"),batch("x")],3),
                          ([batch("x"),batch(None,"other")],2),([{"data":[]}],2)]:
            with self.assertRaises(Incomplete):
                get_trades(Fake(*pages),"tokens",MINT,T,T+2,cap)
    def test_window(self):
        with self.assertRaises(Incomplete):
            get_trades(Fake(batch(None)),"tokens",MINT,T-1,T)
        self.assertEqual(instant("2026-01-01T01:00:00+01:00"),T)
    def test_empty(self):
        self.assertEqual(get_trades(Fake({"data":[],"meta":{"next_cursor":None}}),
                                    "tokens",MINT,T,T+1),({},1))
