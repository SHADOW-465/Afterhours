"""Taste that adapts. Explainable, no black box.

1. Recency: a rating counts less as it gets older (half-life setting), so a changing taste wins over time.
2. Drift: looks at what you rate high/low lately (tags, title words, your notes, transcripts) and suggests
   - a NEW theme for something you keep loving that no theme covers yet,
   - moving a theme UP or DOWN when your recent ratings disagree with its level.
   Nothing changes until you click. Dismissed suggestions stay dismissed.
3. Bot sync: writes an auto-generated "Live taste" section into data/bot-context.md, so the Afterhours bot
   always reads your current themes, recent ratings + notes and open suggestions.
"""
import json
import re
from collections import Counter, defaultdict
from datetime import datetime

import db

STOP = set("""a an the and or of in on with to for is are was it its this that my me you your her his their she he they
 we i be by at as from but not no so very too just more most get got gets fuck fucked fucking fucks sex porn video videos
 hd 4k 1080p 720p full new part scene clip clips hot sexy girl girls guy guys woman women man men big amateur homemade
 xhamster xmegadrive com www http https vs ft feat amp like want how what it's love you're don't that's know good can will one two all out up off down over into about
 then than when what who why how she's he's i'm you've let's yeah yes oh ok okay now here there come cum cumming make made
 take takes slut slutty little hard deep wife husband step mom dad stepmom stepdad
 also getting have watch watching favorite favourite really nice simply kind hot kinky lot lots much well even still being been one's""".split())
BOT_CTX = db.DATA / "bot-context.md"
START, END = "<!-- AUTO:START (written by the app, don't edit inside) -->", "<!-- AUTO:END -->"
LVL_UP = {"avoid": "curious", "curious": "like", "like": "love"}
LVL_DOWN = {"love": "like", "like": "curious", "curious": "avoid"}


def half_life():
    return int(db.setting("taste_half_life") or 180)


def rated_at():
    """video id -> when it was last rated (rating events, else when it was added)."""
    out = {r["video_id"]: r["at"] for r in db.q("SELECT video_id, MAX(at) at FROM events WHERE kind IN ('rated','rejected') GROUP BY video_id")}
    for r in db.q("SELECT id, created_at FROM videos WHERE rating>0 OR status='rejected'"):
        out.setdefault(r["id"], r["created_at"])
    return out


def recency_weight(at, hl=None):
    hl = half_life() if hl is None else hl
    if not hl or not at:
        return 1.0
    try:
        days = (datetime.now() - datetime.fromisoformat(at)).days
    except ValueError:
        return 1.0
    return 0.5 ** (max(0, days) / hl)


def _terms(v, spoken=""):
    words = re.findall(r"[a-z][a-z'-]{2,}", " ".join([v.get("title") or "", v.get("note") or "", spoken]).lower())
    tags = {re.sub(r"[^a-z0-9 ]+", " ", t.lower()).strip() for t in v["tags"]}
    return {w for w in words if w not in STOP} | {t for t in tags if t and t not in STOP}


def _covered(term, themes):
    return any(term == k or term in k.split() or k in term.split() for t in themes for k in t["keywords"]) or \
        any(term in t["name"].lower() for t in themes)


def drift(scores=None):
    import taste
    themes = taste.themes()
    dismissed = set(json.loads(db.setting("drift_dismissed") or "[]"))
    spoken = {}  # transcripts are too chatty for this (everyday words win); tags, titles and notes carry meaning
    when = rated_at()
    lib = [db.row_to_dict(r) for r in db.q("SELECT * FROM videos WHERE blocked=0")]
    df = Counter(t for v in lib for t in _terms(v))
    rare = 0.12 * len(lib)  # a word in >12 % of the library says nothing about taste
    names = set()  # performer / studio / series names are people, not tastes
    for v in lib:
        for f in ("performers", "studio", "series"):
            names |= set(re.findall(r"[a-z][a-z'-]{2,}", (v.get(f) or "").lower()))
    hl = half_life()
    vids = [db.row_to_dict(r) for r in db.q("SELECT * FROM videos WHERE (rating>0 OR status='rejected' OR favorite=1) AND blocked=0")]
    term_vids = defaultdict(list)
    for v in vids:
        r = 5 if v.get("favorite") and not v["rating"] else (1 if v["status"] == "rejected" else v["rating"])
        w = recency_weight(when.get(v["id"]), hl)
        for t in _terms(v, spoken.get(v["id"], "")):
            term_vids[t].append((v["id"], r, w, bool(v.get("note") and t in v["note"].lower())))
    base = sum(r for v in vids for r in [1 if v["status"] == "rejected" else (v["rating"] or 5)]) / max(1, len(vids))
    out = []
    # 1) new themes: loved together, not covered by any theme
    for term, items in term_vids.items():
        loved = [x for x in items if x[1] >= 4]
        if len(loved) < 3 or df[term] > rare or len(term) < 4 or term in names or re.search(r"\b[a-z]\b", term) \
                or _covered(term, themes):
            continue
        wavg = sum(r * w for _, r, w, _ in items) / sum(w for _, _, w, _ in items)
        if wavg < 4.0 or wavg - base < 0.4:
            continue
        key = f"new:{term}"
        if key in dismissed:
            continue
        in_notes = sum(1 for x in items if x[3])
        squash = term.replace(" ", "").replace("-", "")
        near = next((t for t in themes for k in t["keywords"] if k.replace(" ", "").replace("-", "") in (squash, squash.rstrip("s"))), None)
        if near:  # spelling variant of a word a theme already has → add it to that theme
            out.append({"key": key, "kind": "word", "term": term, "theme_id": near["id"], "theme": near["name"], "n": len(items),
                         "avg": round(wavg, 2), "videos": [x[0] for x in loved][:6],
                         "text": f"“{term}” is another spelling of a word in “{near['name']}” ({len(loved)} videos rated 4★+). Add it so those videos match?"})
            continue
        out.append({"key": key, "kind": "new", "term": term, "level": "love" if wavg >= 4.5 else "like",
                    "videos": [x[0] for x in sorted(loved, key=lambda x: -x[1])][:6], "n": len(items), "avg": round(wavg, 2),
                    "text": f"“{term}” keeps showing up in videos you rate high ({len(loved)} rated 4★+, avg {wavg:.1f}★{', ' + str(in_notes) + ' in your notes' if in_notes else ''}). No theme covers it yet."})
    # 2) level changes for existing themes (recent-weighted)
    sc = scores or taste.compute()
    st = defaultdict(list)
    for v in vids:
        r = 1 if v["status"] == "rejected" else v["rating"]
        if not r:
            continue
        for t in (sc.get(v["id"]) or {}).get("themes", []):
            st[t["id"]].append((r, recency_weight(when.get(v["id"]), hl)))
    for t in themes:
        xs = st.get(t["id"], [])
        if len(xs) < 4:
            continue
        wavg = sum(r * w for r, w in xs) / sum(w for _, w in xs)
        sugg = None
        if t["level"] in ("love", "like") and wavg <= (2.8 if t["level"] == "love" else 2.4):
            sugg = LVL_DOWN[t["level"]]
        elif t["level"] in ("curious", "like") and wavg >= (4.2 if t["level"] == "curious" else 4.5):
            sugg = LVL_UP[t["level"]]
        elif t["level"] == "avoid" and wavg >= 3.8:
            sugg = "curious"
        if not sugg:
            continue
        key = f"lvl:{t['id']}:{sugg}"
        if key in dismissed:
            continue
        out.append({"key": key, "kind": "level", "theme_id": t["id"], "theme": t["name"], "from": t["level"], "to": sugg,
                    "n": len(xs), "avg": round(wavg, 2),
                    "text": f"“{t['name']}” is in {t['level'].title()}, but you rated its {len(xs)} videos {wavg:.1f}★ on average lately. Move it to {sugg.title()}?"})
    out.sort(key=lambda d: (d["kind"] != "level", -d["n"]))
    return out[:12]


def dismiss(key):
    d = set(json.loads(db.setting("drift_dismissed") or "[]"))
    d.add(key)
    db.set_setting("drift_dismissed", json.dumps(sorted(d)))


# ---------------- bot sync ----------------
def _auto_block(scores=None):
    import taste
    themes = taste.themes()
    stats = taste.theme_stats(scores)
    acc = taste.accuracy(scores)
    lines = [START, f"## Live taste (auto, updated {db.now()[:16]})", "",
             "The app regenerates this section. Use it as the current truth; the notes above are the user's own words.", ""]
    for lvl in ("love", "like", "curious", "avoid"):
        ts = [t for t in themes if t["level"] == lvl]
        if not ts:
            continue
        lines.append(f"**{lvl.title()}:** " + "; ".join(
            f"{t['name']}" + (f" ({stats[t['id']]['avg']}★ over {stats[t['id']]['rated']})" if stats.get(t["id"], {}).get("rated") else "")
            for t in ts))
    if acc.get("corr") is not None:
        lines += ["", f"Match accuracy: loved videos average {acc['avg_loved']}% vs {acc['avg_rest']}% (r={acc['corr']}, {acc['n']} ratings)."]
    recent = db.q("""SELECT v.id, v.title, v.rating, v.status, v.favorite, v.note, MAX(e.at) at FROM events e JOIN videos v ON v.id=e.video_id
                     WHERE e.kind IN ('rated','rejected','favorite') GROUP BY v.id ORDER BY at DESC LIMIT 15""")
    if recent:
        lines += ["", "**Recent ratings (newest first):**"]
        for r in recent:
            star = "✗" if r["status"] == "rejected" else f"{r['rating']}★" if r["rating"] else ""
            lines.append(f"- {r['id']} {star}{' ♥' if r['favorite'] else ''} {(r['title'] or '')[:60]}" + (f" | note: {r['note'][:160]}" if r["note"] else ""))
    dr = drift(scores)
    if dr:
        lines += ["", "**Taste shifts the app noticed (not applied yet; suggest them to the user):**"] + [f"- {d['text']}" for d in dr[:6]]
    try:
        import categories
        cs = categories.summary_for_bot()
        if cs:
            lines += ["", "**Categories by his average rating (videos rated):** " + "; ".join(f"{c} {r}★ ({n})" for c, n, r in cs[:12])]
            low = [x for x in cs if x[2] < 3]
            if low:
                lines.append("**Lowest-rated categories:** " + "; ".join(f"{c} {r}★ ({n})" for c, n, r in low[-6:]))
    except Exception:  # noqa: BLE001
        pass
    lines.append(END)
    return "\n".join(lines)


def sync_bot(scores=None):
    text = BOT_CTX.read_text(encoding="utf-8") if BOT_CTX.exists() else "# Afterhours: my taste\n"
    text = re.sub(re.escape(START) + r".*?" + re.escape(END), "", text, flags=re.S).rstrip() + "\n\n" + _auto_block(scores) + "\n"
    old = BOT_CTX.read_text(encoding="utf-8") if BOT_CTX.exists() else ""
    if re.sub(r"updated [\d-]+ [\d:]+", "", old) != re.sub(r"updated [\d-]+ [\d:]+", "", text):
        BOT_CTX.write_text(text, encoding="utf-8")
        return True
    return False


def strip_auto(text):
    return re.sub(r"\n*" + re.escape(START) + r".*?" + re.escape(END) + r"\n*", "\n", text, flags=re.S).rstrip() + "\n"
