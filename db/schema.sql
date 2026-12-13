-- One local SQLite writer per project. Enable foreign keys on EVERY connection.
PRAGMA foreign_keys=ON;
PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=5000;
BEGIN;
CREATE TABLE IF NOT EXISTS job(
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, dedup TEXT NOT NULL UNIQUE,
  args TEXT NOT NULL CHECK(json_valid(args)), state TEXT NOT NULL
    CHECK(state IN ('queued','running','success','failed','deferred')),
  created INTEGER NOT NULL, due INTEGER NOT NULL, lease_end INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0, reason TEXT, progress INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS jobs_due ON job(state,due);
CREATE TABLE IF NOT EXISTS capture(
  id TEXT PRIMARY KEY, resource TEXT NOT NULL, address TEXT NOT NULL,
  lo INTEGER NOT NULL, hi INTEGER NOT NULL CHECK(hi>lo),
  variant TEXT NOT NULL, started INTEGER NOT NULL, finished INTEGER,
  expires INTEGER NOT NULL, cursor TEXT, pages INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL CHECK(state IN ('running','complete','empty','partial','error')),
  reason TEXT);
CREATE INDEX IF NOT EXISTS caps ON capture(resource,address,lo,hi,variant,state,expires);
CREATE TABLE IF NOT EXISTS page(
  capture_id TEXT NOT NULL REFERENCES capture ON DELETE CASCADE,
  ordinal INTEGER NOT NULL, request_cursor_hash TEXT NOT NULL, row_count INTEGER NOT NULL,
  fetched INTEGER NOT NULL, PRIMARY KEY(capture_id,ordinal), UNIQUE(capture_id,request_cursor_hash));
CREATE TABLE IF NOT EXISTS leg(
  capture_id TEXT NOT NULL REFERENCES capture ON DELETE CASCADE,
  rid TEXT NOT NULL, sec INTEGER NOT NULL, sig TEXT NOT NULL, pool TEXT NOT NULL,
  sender_tag TEXT, from_mint TEXT NOT NULL, to_mint TEXT NOT NULL,
  from_usd TEXT, to_usd TEXT, volume_usd TEXT, fingerprint TEXT NOT NULL,
  PRIMARY KEY(capture_id,rid));
CREATE INDEX IF NOT EXISTS leg_time ON leg(capture_id,sec);
CREATE TABLE IF NOT EXISTS proof(
  sig TEXT PRIMARY KEY, slot INTEGER, tx_index INTEGER, verified_at INTEGER NOT NULL,
  status TEXT NOT NULL, detail TEXT NOT NULL CHECK(json_valid(detail)));
CREATE TABLE IF NOT EXISTS publication(
  id TEXT PRIMARY KEY, mode TEXT NOT NULL CHECK(mode IN ('fixture','live')),
  as_of INTEGER NOT NULL, expires INTEGER NOT NULL, version TEXT NOT NULL,
  filters TEXT NOT NULL CHECK(json_valid(filters)), body TEXT NOT NULL CHECK(json_valid(body)),
  created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS pub_current ON publication(mode,created DESC);
CREATE TABLE IF NOT EXISTS usage(
  provider TEXT NOT NULL, utc_day TEXT NOT NULL, calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(provider,utc_day));
CREATE TABLE IF NOT EXISTS activation(
  id TEXT PRIMARY KEY, coin_id TEXT NOT NULL, t0 INTEGER NOT NULL,
  symbol TEXT NOT NULL, name TEXT NOT NULL, mint TEXT, category TEXT NOT NULL,
  issuer TEXT, status TEXT NOT NULL, source_note TEXT,
  first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, UNIQUE(coin_id,t0));
CREATE INDEX IF NOT EXISTS event_time ON activation(t0,mint);
CREATE TABLE IF NOT EXISTS event_window(
  event_id TEXT NOT NULL REFERENCES activation ON DELETE CASCADE,
  subject TEXT NOT NULL, anchor INTEGER NOT NULL, label TEXT NOT NULL,
  capture_id TEXT REFERENCES capture ON DELETE SET NULL, state TEXT NOT NULL,
  summary TEXT CHECK(summary IS NULL OR json_valid(summary)),
  PRIMARY KEY(event_id,subject,anchor,label));
CREATE TABLE IF NOT EXISTS comparison(
  event_id TEXT NOT NULL REFERENCES activation ON DELETE CASCADE,
  peer_mint TEXT NOT NULL, version TEXT NOT NULL, distance REAL,
  pre_json TEXT NOT NULL CHECK(json_valid(pre_json)), reason TEXT, selected INTEGER NOT NULL CHECK(selected IN (0,1)),
  PRIMARY KEY(event_id,peer_mint,version));
CREATE TABLE IF NOT EXISTS observation(
  capture_id TEXT NOT NULL REFERENCES capture ON DELETE CASCADE,
  ts INTEGER NOT NULL, value_json TEXT NOT NULL CHECK(json_valid(value_json)),
  PRIMARY KEY(capture_id,ts));
PRAGMA user_version=1;
COMMIT;
