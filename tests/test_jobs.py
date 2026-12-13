import sqlite3
import tempfile
import unittest
from pathlib import Path
from app import db as dbm, jobs


def fresh():
    d = tempfile.mkdtemp()
    c = dbm.connect(Path(d) / "t.db")
    dbm.init(c)
    return c


class JobTests(unittest.TestCase):
    def test_init_twice_version_1(self):
        c = fresh()
        self.assertEqual(dbm.init(c), 1)
        self.assertEqual(dbm.init(c), 1)

    def test_duplicate_enqueued_once_claimed_once(self):
        c = fresh()
        a = jobs.enqueue(c, "window", {"e": 1, "l": "A"}, due=10)
        b = jobs.enqueue(c, "window", {"l": "A", "e": 1}, due=10)
        self.assertTrue(a)
        self.assertIsNone(b)
        self.assertEqual(jobs.claim(c, t=20)["id"], a)
        self.assertIsNone(jobs.claim(c, t=21))

    def test_killed_worker_lease_is_reclaimed(self):
        c = fresh()
        a = jobs.enqueue(c, "window", {"e": 2}, due=0)
        jobs.claim(c, t=100)
        self.assertEqual(jobs.reclaim(c, t=150), 0)      # lease still valid
        self.assertEqual(jobs.reclaim(c, t=100 + jobs.LEASE + 1), 1)
        j = jobs.claim(c, t=400)
        self.assertEqual((j["id"], j["attempts"]), (a, 1))
        jobs.finish(c, a)
        self.assertEqual(jobs.counts(c), {"success": 1})

    def test_deferred_retry_and_reason_is_bounded(self):
        c = fresh()
        a = jobs.enqueue(c, "x", {}, due=0)
        jobs.claim(c, t=1)
        jobs.finish(c, a, "deferred", "http_429" + "x" * 500, due=50)
        self.assertIsNone(jobs.claim(c, t=10))
        self.assertEqual(jobs.claim(c, t=60)["id"], a)
        self.assertLessEqual(len(c.execute("SELECT reason FROM job").fetchone()[0] or ""), 200)

    def test_foreign_keys_on(self):
        c = fresh()
        self.assertEqual(c.execute("PRAGMA foreign_keys").fetchone()[0], 1)
        with self.assertRaises(sqlite3.IntegrityError):
            c.execute("INSERT INTO page VALUES('nope',1,'h',0,0)")
