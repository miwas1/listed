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
            "coverage": f"Activations {_day(s['coverage']['sample_earliest'])} to {_day(s['coverage']['sample_latest'])} (UTC)",
            "as_of": f"As of {datetime.fromtimestamp(env['as_of'], timezone.utc).strftime('%-d %b %Y %H:%M')} UTC",
            "unit": "distinct buying addresses, day after vs day before CoinGecko activation",
            "source": "Data by CoinGecko API · on-chain data via GeckoTerminal · counts computed by Listed",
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
    hi, lo = w * fields["higher"] / n, w * fields["lower"] / n
    d.rectangle([x0, by, x0 + hi, by + 26], fill=GREEN)
    d.rectangle([x0 + hi, by, x1 - lo, by + 26], fill="#cfc8b8")
    d.rectangle([x1 - lo, by, x1, by + 26], fill=VIOLET)
    d.text((x0, by + 34), f"{fields['higher']} higher · {fields['ties']} unchanged · {fields['lower']} lower · N = {fields['n']} tokens"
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
