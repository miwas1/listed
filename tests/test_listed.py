import unittest
from datetime import datetime, timezone
from engine.feed import Incomplete
from engine.listed import DAY, measure, pair, summarize
from engine.probe import run
from tests.test_feed import T, MINT, Fake


def leg(t,sender,buy=True):
    return dict(block_timestamp=datetime.fromtimestamp(t,timezone.utc).isoformat(),
                from_token_address="q" if buy else MINT,
                to_token_address=MINT if buy else "q",
                tx_from_address=sender,volume_in_usd="2.50")


def window(t,*senders):
    rows = {i:leg(t+i,s) for i,s in enumerate(senders)}
    return measure(rows,MINT,t)


class ListedTests(unittest.TestCase):
    def test_repeat(self):
        a,b,c = window(T-DAY,"a","b"),window(T,"a","c","c","d"),window(T+DAY,"a","d")
        self.assertEqual(pair(a,b,c),dict(before=2,after=3,delta=1,appeared=2,returned=1,repeat_ratio=.5))
    def test_missing(self):
        a = window(T,"a")
        self.assertIsNone(pair(None,a))
        self.assertIsNone(pair(a,a)["returned"])
        self.assertIsNone(pair(a,a,a)["repeat_ratio"])
        self.assertEqual(pair(a,window(T+DAY,"d"),a)["repeat_ratio"],0)
    def test_zero_buyers_sells_exist(self):
        a = measure({0:leg(T,"x",False)},MINT,T)
        self.assertEqual((len(a.buyers),a.legs),(0,1))
    def test_boundaries(self):
        a = measure({0:leg(T,"x"),1:leg(T+DAY-1,"x")},MINT,T)
        self.assertEqual((sum(a.hours),len(a.buyers)),(2,1))
        for t in (T-1,T+DAY):
            with self.assertRaises(Incomplete):
                measure({0:leg(t,"x")},MINT,T)
    def test_missing_values(self):
        with self.assertRaises(Incomplete):
            measure({1:leg(T,None)},MINT,T)
        w = measure({2:dict(leg(T,"z"),volume_in_usd=None)},MINT,T)
        self.assertIsNone(w.gross_usd)
        self.assertEqual(len(w.buyers),1)
    def test_summary(self):
        self.assertIsNone(summarize([])["median"])
        rows = [dict(mint=str(i),cluster=str(i//2),delta=i-10) for i in range(20)]
        a = summarize(rows)
        self.assertEqual(a,summarize(rows[::-1]))
        self.assertEqual((a["median"],a["middle50"],a["higher"]),(-.5,[-5.25,4.25],9))
        self.assertIsNotNone(a["ci95"])
        self.assertIsNone(summarize(rows[1:])["ci95"])
        with self.assertRaises(ValueError):
            summarize(rows+rows)
    def test_probe(self):
        fixture = [{"id":"t","activated_at":T}]
        assets = [{"id":"t","platforms":{"solana":MINT}}]
        parts = [{"data":[{"id":str(i),"attributes":leg(T+i*DAY,s)}],
                  "meta":{"next_cursor":None}} for i,s in [(-1,"a"),(0,"b"),(1,"b")]]
        self.assertEqual(run(Fake(fixture,assets,*parts),T+3*DAY)["diagnostic"]["repeat_ratio"],1)
        self.assertEqual(run(Fake(fixture,assets),T+DAY)["status"],"no_candidate")
