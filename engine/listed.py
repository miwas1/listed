"""Listed reference kernel. Work on a single mint at a time.
A set contains distinct transaction senders observed on incoming swap legs.
Window completeness and asset eligibility are upstream decisions.
"""
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from statistics import median
from random import Random
from .feed import Incomplete, instant

DAY = 86400


@dataclass(frozen=True)
class Window:
    buyers: frozenset[str]
    legs: int
    gross_usd: Decimal | None
    hours: tuple[int, ...]


def measure(rows, mint, start, hours=24):
    """Pass a dictionary of unique ID -> attributes from one completed range.
    No trades can be a coverage gap. The caller must decide eligibility.
    """
    if hours < 1 or not mint:
        raise ValueError("window")
    sets = [set() for _ in range(hours)]
    gross, priced = Decimal(0), True
    for a in rows.values():
        try:
            dt = instant(a["block_timestamp"]) - start
            to, src = a["to_token_address"], a["from_token_address"]
            if not 0 <= dt < hours*3600 or not to or not src or (to == mint) == (src == mint):
                raise Incomplete("leg_or_time_mismatch")
            if to == mint:
                sender = a.get("tx_from_address")
                if not isinstance(sender, str) or not sender.strip():
                    raise Incomplete("missing_buyer")
                sets[dt//3600].add(sender)
        except (TypeError, KeyError, ValueError, AttributeError):
            raise Incomplete("leg_schema") from None
        try:
            v = Decimal(str(a.get("volume_in_usd")))
            if v.is_finite() and v >= 0:
                gross += v
            else:
                priced = False
        except InvalidOperation:
            priced = False
    return Window(frozenset().union(*sets), len(rows), gross if priced else None,
                  tuple(map(len, sets)))


def pair(a, b, c=None):
    """None denotes a window that cannot be used, including pending or incomplete."""
    if a is None or b is None:
        return None
    if len(a.hours) != len(b.hours) or (c is not None and len(c.hours) != len(b.hours)):
        raise ValueError("window widths must match")
    fresh = b.buyers - a.buyers
    again = len(fresh & c.buyers) if c is not None else None
    return dict(before=len(a.buyers), after=len(b.buyers),
                delta=len(b.buyers)-len(a.buyers),
                appeared=len(fresh), returned=again,
                repeat_ratio=again/len(fresh) if fresh and again is not None else None)


def q(values, p):
    """Linear empirical quantile, Hyndman-Fan type 7."""
    if not values or not 0 <= p <= 1:
        raise ValueError("quantile")
    x = sorted(values)
    z = (len(x)-1)*p
    k = int(z)
    return x[k] + (x[min(k+1,len(x)-1)]-x[k])*(z-k)


def summarize(records, seed=1729, draws=2000):
    """One eligible row per mint, fields mint, cluster and delta.
    Resample whole clusters. Small-sample gates are editorial defaults.
    """
    rows = sorted(records, key=lambda r: r["mint"])
    if not rows:
        return {"n": 0, "clusters": 0, "median": None, "middle50": None,
                "higher": 0, "ci95": None, "leave_one_out": None}
    if len({r["mint"] for r in rows}) != len(rows):
        raise ValueError("one row per mint")
    groups = {}
    for r in rows:
        if not r["cluster"] or type(r["delta"]) is not int:
            raise ValueError("invalid cluster or delta")
        groups.setdefault(r["cluster"], []).append(r["delta"])
    vals = [r["delta"] for r in rows]
    blocks = [groups[k] for k in sorted(groups)]
    interval, loo = None, None
    if len(vals) >= 20 and len(blocks) >= 10:
        rng, samples = Random(seed), []
        for _ in range(draws):
            sample = [v for _ in blocks for v in rng.choice(blocks)]
            samples.append(median(sample))
        interval = [q(samples, .025), q(samples, .975)]
    if len(vals) > 1:
        medians = [median(vals[:i]+vals[i+1:]) for i in range(len(vals))]
        loo = [min(medians), max(medians)]
    return {"n": len(vals), "clusters": len(blocks), "median": median(vals),
            "middle50": [q(vals,.25), q(vals,.75)], "higher": sum(v>0 for v in vals),
            "ci95": interval, "leave_one_out": loo}
