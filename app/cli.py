"""python -m app.cli init | seed | collect --once | publish | verify | purge-expired"""
import argparse
import json
import sys
from . import publish as pub, study
from .config import settings
from .db import connect, init, now


def cmd_init(a):
    s = settings()
    s.require_live()
    db = connect()
    print(f"schema version {init(db)} at {s.db_path.name} (mode {s.app_mode})")
    s.hmac_key()


def cmd_seed(a):
    if settings().app_mode != "fixture":
        sys.exit("seed runs only with APP_MODE=fixture; a fixture never appears as real research")
    from .fixture import seed
    db = connect()
    init(db)
    pid = seed(db)
    print(f"seeded synthetic fixture study {pid}")


def cmd_collect(a):
    from .worker import loop
    loop(once=True, drain=a.drain)


def cmd_publish(a):
    db = connect()
    init(db)
    print(json.dumps(dict(zip(("publication_id", "note"), pub.publish(db, settings().app_mode, force=a.force)))))


def cmd_verify(a):
    from .audit import audit
    db = connect()
    problems = audit(db, settings().app_mode, verbose=a.verbose)
    print("verify: OK" if not problems else "verify: FAILED\n" + "\n".join(problems))
    sys.exit(1 if problems else 0)


def cmd_purge(a):
    db = connect()
    init(db)
    print(f"purged {pub.purge(db)} captures")


def main(argv=None):
    p = argparse.ArgumentParser(prog="app.cli", description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("init").set_defaults(fn=cmd_init)
    sub.add_parser("seed").set_defaults(fn=cmd_seed)
    c = sub.add_parser("collect")
    c.add_argument("--once", action="store_true")
    c.add_argument("--drain", action="store_true", help="run until the queue is empty")
    c.set_defaults(fn=cmd_collect)
    c = sub.add_parser("publish")
    c.add_argument("--force", action="store_true")
    c.set_defaults(fn=cmd_publish)
    c = sub.add_parser("verify")
    c.add_argument("--verbose", action="store_true")
    c.set_defaults(fn=cmd_verify)
    sub.add_parser("purge-expired").set_defaults(fn=cmd_purge)
    a = p.parse_args(argv)
    a.fn(a)


if __name__ == "__main__":
    main()
