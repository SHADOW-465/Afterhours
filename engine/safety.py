"""Hard safety filter. Always on; there is no setting to disable it.

Blocks anything whose title/tags/url show signs of minors or of real
(non-staged) non-consent. Blocked items are never saved, downloaded or suggested.
"""
import re

_PATTERNS = [
    r"\bunder\s*-?age(d)?\b", r"\bminors?\b", r"\bchild(ren)?\b", r"\bkids?\b", r"\bpre-?teens?\b",
    r"\bloli(ta|con)?\b", r"\bshota(con)?\b", r"\bjail\s*bait\b", r"\bcp\b", r"\bpedo",
    r"\b(1[0-7]|[1-9])\s*(yo|y/o|y\.o\.|years?\s*old)\b", r"\bmiddle\s*school\b", r"\belementary\b",
    r"\breal\s+rape\b", r"\bnon[-\s]?consensual\s+real\b", r"\bspy\s*cam\b", r"\bhidden\s*cam(era)?\b",
    r"\bupskirt\b", r"\brevenge\s*porn\b", r"\bdrugged\b", r"\bunconscious\b",
]
_RX = re.compile("|".join(_PATTERNS), re.I)


def blocked(*texts):
    """Return the matched phrase if any text trips the filter, else None."""
    for t in texts:
        if not t:
            continue
        s = " ".join(t) if isinstance(t, (list, tuple)) else str(t)
        s = s.replace("-", " ").replace("_", " ")
        m = _RX.search(s)
        if m:
            return m.group(0)
    return None
