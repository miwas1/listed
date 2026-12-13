"""1200x630 share card rendered on the server from the same aggregate the page shows."""
import io
import textwrap
from datetime import datetime, timezone
from PIL import Image, ImageDraw, ImageFont

PAPER, INK, GREEN, VIOLET, MUTED = "#f6f1e7", "#14284b", "#1f7a4d", "#7d6b9e", "#5d6470"


def _font(size):
    return ImageFont.load_default(size=size)


def _day(t):
    return datetime.fromtimestamp(t, timezone.utc).strftime("%-d %b %Y") if t else "n/a"


def _query(f):
    """Only the non-default filters, so the link reopens the exact report."""
    from urllib.parse import urlencode
    from .study import normalize_filters
    base = normalize_filters()
    diff = {k: (",".join(v) if isinstance(v, list) else v) for k, v in f.items() if v != base[k] and v is not None}
    return "?" + urlencode(diff, safe=",") if diff else ""


def card_fields(env, s, origin, title="Listed"):
    """Source values for the card; tests compare these with the API and CSV."""
    return {"title": title, "headline": s["headline"], "subhead": s["subhead"], "n": s["n"], "median": s["median"],
            "higher": s["higher"], "lower": s["lower"], "ties": s["ties"],
            "coverage": f"Tokens listed {_day(s['coverage']['sample_earliest'])} to {_day(s['coverage']['sample_latest'])} (UTC)",
            "as_of": f"As of {datetime.fromtimestamp(env['as_of'], timezone.utc).strftime('%-d %b %Y %H:%M')} UTC",
            "unit": "distinct buying addresses, day after vs day before CoinGecko activation",
            "source": "Data by CoinGecko API · on-chain data via GeckoTerminal · counted by Listed",
            "link": f"{origin}/study/{env['publication_id']}" + _query(s["filters"]), "synthetic": env["mode"] == "fixture",
            "edited": not s["is_default"]}


def render_png(fields):
    im = Image.new("RGB", (1200, 630), PAPER)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 1200, 10], fill=INK)
    d.text((60, 44), fields["title"], font=_font(34), fill=INK)
    d.text((60, 92), fields["unit"], font=_font(20), fill=MUTED)
    y = 150
    for line in textwrap.wrap(fields["headline"], 44)[:4]:
        d.text((60, y), line, font=_font(46), fill=INK)
        y += 58
    y += 10
    for line in textwrap.wrap(fields["subhead"], 86)[:3]:
        d.text((60, y), line, font=_font(23), fill=MUTED)
        y += 32
    n = max(fields["n"], 1)
    x0, x1, by = 60, 1140, 470
    w = x1 - x0
    hi_x = min(x1, x0 + round(w * fields["higher"] / n))
    lo_x = max(hi_x, x1 - round(w * fields["lower"] / n))
    if hi_x > x0:
        d.rectangle([x0, by, hi_x, by + 26], fill=GREEN)
    if lo_x > hi_x:
        d.rectangle([hi_x, by, lo_x, by + 26], fill="#cfc8b8")
    if x1 > lo_x:
        d.rectangle([lo_x, by, x1, by + 26], fill=VIOLET)
    d.text((x0, by + 34), f"{fields['higher']} more buyers · {fields['ties']} unchanged · {fields['lower']} fewer · {fields['n']} tokens"
           + (" · edited sample" if fields["edited"] else ""), font=_font(21), fill=INK)
    d.text((60, 548), f"{fields['coverage']} · {fields['as_of']}", font=_font(19), fill=MUTED)
    d.text((60, 576), fields["source"], font=_font(19), fill=MUTED)
    d.text((60, 602), fields["link"][:110], font=_font(17), fill=INK)
    if fields["synthetic"]:
        d.rectangle([820, 30, 1160, 84], outline="#b3261e", width=3)
        d.text((838, 42), "SYNTHETIC TEST DATA", font=_font(26), fill="#b3261e")
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def event_card_fields(env, ev_view, origin):
    """Source values for a per-token 1200x630 share card."""
    e = ev_view["event"]
    v = (e.get("variants") or {}).get("keep|0") or {}
    before, after, delta = v.get("before"), v.get("after"), v.get("delta")
    rep = v.get("repeat_ratio")
    ex = v.get("exit_ratio")
    series = ((e.get("series") or {}).get("buyers") or [])
    bars = series[24:72] if len(series) >= 72 else []
    checked = sum(1 for x in (e.get("evidence") or []) if x.get("status") == "checked")
    sym = str(e.get("symbol") or "").upper()
    mint = e.get("mint") or ""
    short_mint = f"{mint[:4]}...{mint[-4:]}" if len(mint) > 10 else mint
    return {
        "title": f"{e.get('name', 'Token')} ({sym})",
        "symbol": sym,
        "mint": mint,
        "short_mint": short_mint,
        "category": e.get("category") or "",
        "activated": f"Listed on CoinGecko {datetime.fromtimestamp(e['t0'], timezone.utc).strftime('%-d %b %Y %H:%M')} UTC" if e.get("t0") else "",
        "before": before, "after": after, "delta": delta,
        "repeat_ratio": rep, "exit_ratio": ex,
        "checked": checked,
        "bars": bars,
        "as_of": f"As of {datetime.fromtimestamp(env['as_of'], timezone.utc).strftime('%-d %b %Y %H:%M')} UTC",
        "source": "Data by CoinGecko API · on-chain data via GeckoTerminal · counted by Listed",
        "link": f"{origin}/study/{env['publication_id']}/event/{e['event_id']}",
        "synthetic": env["mode"] == "fixture",
    }


def render_event_png(fields):
    im = Image.new("RGB", (1200, 630), PAPER)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 1200, 10], fill=INK)
    d.text((60, 40), "Listed · one token, before and after its CoinGecko listing", font=_font(24), fill=MUTED)
    d.text((60, 76), fields["title"][:42], font=_font(44), fill=INK)
    meta = f"Token address {fields['short_mint']}  ·  {fields['activated']}"
    if fields["checked"]:
        meta += f"  ·  {fields['checked']} trades checked on Solana"
    d.text((60, 134), meta[:92], font=_font(20), fill=MUTED)
    # KPI strip
    def _num(x):
        return "n/a" if x is None else f"{x:,}"
    def _sgn(x):
        return "n/a" if x is None else (f"+{x:,}" if x > 0 else f"-{abs(x):,}" if x < 0 else "0")
    def _pct(x):
        return "n/a" if x is None else f"{x * 100:.1f}%"
    kpis = [
        ("Day before", _num(fields["before"]), VIOLET),
        ("Day after", _num(fields["after"]), GREEN),
        ("Change", _sgn(fields["delta"]), GREEN if (fields["delta"] or 0) > 0 else VIOLET if (fields["delta"] or 0) < 0 else INK),
        ("Came back next day", _pct(fields["repeat_ratio"]), INK),
        ("Earlier buyers sold", _pct(fields["exit_ratio"]), INK),
    ]
    kx = 60
    for label, val, col in kpis:
        d.rectangle([kx, 182, kx + 206, 266], fill="#ffffff", outline="#d8d1c2", width=1)
        d.text((kx + 14, 194), label, font=_font(17), fill=MUTED)
        d.text((kx + 14, 222), val, font=_font(30), fill=col)
        kx += 218
    # Mini 48h hourly bar chart around T (hours -24..+23)
    cx0, cx1, cy0, cy1 = 60, 1140, 294, 492
    d.rectangle([cx0, cy0, cx1, cy1], fill="#ffffff", outline="#d8d1c2", width=1)
    bars = fields.get("bars") or []
    vals = [x for x in bars if x is not None]
    if bars and vals:
        mx = max(1, max(vals))
        inner_x0, inner_x1 = cx0 + 24, cx1 - 24
        inner_y0, inner_y1 = cy0 + 26, cy1 - 30
        bw = (inner_x1 - inner_x0) / len(bars)
        for i, v in enumerate(bars):
            if v is None:
                continue
            bx0 = round(inner_x0 + i * bw + 1)
            bx1 = max(bx0 + 1, round(inner_x0 + (i + 1) * bw - 2))
            bh = max(2, round((v / mx) * (inner_y1 - inner_y0)))
            d.rectangle([bx0, inner_y1 - bh, bx1, inner_y1], fill=VIOLET if i < 24 else GREEN)
        mid_x = round(inner_x0 + 24 * bw)
        d.line([mid_x, cy0 + 12, mid_x, inner_y1 + 4], fill=INK, width=2)
        d.text((mid_x + 8, cy0 + 8), "Listed here", font=_font(16), fill=INK)
        d.text((inner_x0, inner_y1 + 6), "-24h (before)", font=_font(15), fill=MUTED)
        d.text((inner_x1 - 105, inner_y1 + 6), "+24h (after)", font=_font(15), fill=MUTED)
    else:
        d.text((cx0 + 24, cy0 + 84), "Hour-by-hour buying data is missing for one or both days.", font=_font(20), fill=MUTED)
    d.text((60, 520), f"{fields['as_of']}  ·  A wallet is not a person. This shows what happened around the listing, not what caused it.", font=_font(18), fill=MUTED)
    d.text((60, 552), fields["source"], font=_font(19), fill=MUTED)
    d.text((60, 584), fields["link"][:110], font=_font(17), fill=INK)
    if fields["synthetic"]:
        d.rectangle([820, 30, 1160, 84], outline="#b3261e", width=3)
        d.text((838, 42), "SYNTHETIC TEST DATA", font=_font(26), fill="#b3261e")
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()
