from dataclasses import replace
import unittest
from engine.peers import Pre,rank,adjusted


class PeerTests(unittest.TestCase):
    def test_calipers(self):
        a=Pre("a","protocol","one",30,100,15,.1)
        b=replace(a,mint="b",issuer=None)
        c=replace(b,mint="c",price_return=.41)
        d=replace(b,mint="d",age_hours=99)
        e=replace(a,mint="e")
        f=replace(b,mint="f",category="stable")
        self.assertEqual(rank(a,[a,b,c,d,e,f]),[(0.0,"b")])
    def test_ties_and_missing(self):
        a=Pre("a","protocol",None,30,100,15,.1)
        s=rank(a,[replace(a,mint=m) for m in "fedb"])
        self.assertEqual([m for _,m in s],list("bde"))
        self.assertEqual(adjusted(4,s,dict(b=-1,d=1,e=6)),3)
        self.assertIsNone(adjusted(4,s,dict(b=0,f=5)))
