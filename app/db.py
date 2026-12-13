"""SQLite connection factory. UTC integer seconds, decimal strings, WAL on local disk."""
import json
import sqlite3
import time
from pathlib import Path
from .config import ROOT, settings

SCHEMA = ROOT / "db" / "schema.sql"
SCHEMA_VERSION = 1


def connect(path=None) -> sqlite3.Connection:
    path = str(path or settings().db_path)
    db = sqlite3.connect(path, timeout=5, isolation_level=None, check_same_thread=False)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("PRAGMA busy_timeout=5000")
    try:
        db.execute("PRAGMA journal_mode=WAL")      # persistent; harmless if already set
    except sqlite3.OperationalError:
        pass
    return db


def init(db: sqlite3.Connection) -> int:
    # idempotent: an initialized database is left alone, so a busy collector never blocks a web start
    if db.execute("PRAGMA user_version").fetchone()[0] != SCHEMA_VERSION:
        db.executescript(SCHEMA.read_text())
    db.execute("PRAGMA foreign_keys=ON")
    v = db.execute("PRAGMA user_version").fetchone()[0]
    if v != SCHEMA_VERSION:
        raise RuntimeError(f"schema version {v}, expected {SCHEMA_VERSION}")
    return v


def now() -> int:
    return int(time.time())


def dumps(obj) -> str:
    """Canonical JSON, free of nonfinite numbers."""
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), allow_nan=False, default=str)


class tx:
    """Short BEGIN IMMEDIATE transaction; never hold it across HTTP."""
    def __init__(self, db):
        self.db = db

    def __enter__(self):
        self.db.execute("BEGIN IMMEDIATE")
        return self.db

    def __exit__(self, et, ev, tb):
        self.db.execute("ROLLBACK" if et else "COMMIT")
        return False
