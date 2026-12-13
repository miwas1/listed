from pathlib import Path
import sqlite3
import unittest


class SchemaTests(unittest.TestCase):
    def test_init_and_duplicate_job(self):
        db=sqlite3.connect(":memory:")
        sql=(Path(__file__).resolve().parents[1]/"db"/"schema.sql").read_text()
        db.executescript(sql)
        db.executescript(sql)
        self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0],1)
        self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(),[])
        insert="INSERT INTO job (id,kind,dedup,args,state,created,due) VALUES (?, 'test','one','{}','queued',1,1)"
        db.execute(insert,("j1",))
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute(insert,("j2",))
        db.close()
