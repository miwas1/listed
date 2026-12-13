"""Illustrative deterministic pre-event peer ranking. No current market features.
Caller verifies each candidate's historical eligibility, date and data availability.
"""
from dataclasses import dataclass
from math import isfinite, log, log1p
from statistics import median


@dataclass(frozen=True)
class Pre:
    mint: str
    category: str
    issuer: str | None
    age_hours: float
    gross_usd: float
    buyers: int
    price_return: float


def rank(subject, candidates):
    def features(row):
        x = (row.age_hours,row.gross_usd,row.buyers)
        if any((not isfinite(v) or v<0) for v in x) or not isfinite(row.price_return):
            raise ValueError("incomplete pre-event vector")
        return x
    x = features(subject)
    seen, scored = set(), []
    for p in candidates:
        if p.mint == subject.mint or p.category != subject.category:
            continue
        if p.issuer and p.issuer == subject.issuer:
            continue
        if p.mint in seen:
            raise ValueError("duplicate peer")
        seen.add(p.mint)
        y = features(p)
        diff = abs(p.price_return-subject.price_return)
        if diff > .30 + 1e-12 or any(max(a,b)+1 > 3*(min(a,b)+1) for a,b in zip(x,y)):
            continue
        d = sum(((log1p(a)-log1p(b))/log(3))**2 for a,b in zip(x,y)) + (diff/.30)**2
        scored.append((d,p.mint))
    return sorted(scored)[:3]


def adjusted(delta, selected, outcomes):
    valid = [outcomes[m] for _,m in selected if outcomes.get(m) is not None]
    return delta-median(valid) if len(valid)>=2 else None
