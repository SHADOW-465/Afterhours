"""Taste engine: themes you define + what you've rated → a match % with reasons. Runs locally, no AI model.

Signals
1. Themes: each has a level (love / like / curious / avoid), keywords, optional "unless" words,
   and example videos. A video matches a theme by keyword (auto) or because you tagged it (manual).
2. Similar videos you rated: tag + theme overlap with your rated videos (leave-one-out for rated ones).
If neither signal says anything useful, the match is None ("not enough info"); nothing is made up.
"""
import json
import math
import re
import time
from collections import Counter, defaultdict
from functools import lru_cache

import db

LEVEL_W = {"love": 3.0, "like": 1.6, "curious": 0.8, "avoid": -3.0}
LEVELS = ["love", "like", "curious", "avoid"]
VIS_MIN = 0.86  # CLIP cosine between videos; calibrated on the library (see DECISIONS)

SEED = [
    ("Chastity encouragement", "love", "chastity, locked, cage, caged, keyholder, denial, lock up, locktober, permanent chastity, encouragement, chastity reminder", "",
     "Subtle, seductive and commanding all at once.", ["V112", "V113", "V114", "V115", "V304", "V488", "V490"]),
    ("Chastity + cuckolding", "love", "cuckold, cuck, cuckolding, chastity cuckold, two cages", "", "", ["V457", "V437"]),
    ("Rimming / ass-licking", "love", "rimming, rimjob, rim job, ass licking, ass worship, anilingus, ass eating, ass to mouth", "",
     "Especially lesbian, especially training / etiquette / classroom set-ups.", ["V196", "V197", "V205"]),
    ("Rough group / gangbang", "love", "gangbang, gang bang, orgy, group sex, double penetration, dp, bukkake, all holes, rough sex", "", "", ["V170", "V173"]),
    ("Powerlessness / captive", "love", "captive, captured, prisoner, interrogation, spy, slave, army, military, helpless, hogtied, bound and gagged", "",
     "Total powerlessness.", ["V001", "V247"]),
    ("Story taboo / NTR", "love", "ntr, netorare, taboo, stepdad, stepmom, stepsister, stepdaughter, step sister, father in law, cheating wife", "",
     "With a real plot.", ["V473", "V344"]),
    ("Ass smelling / farting", "like", "fart, farting, ass smelling, smell, sniffing, facesitting", "", "", ["V201", "V461"]),
    ("Indian performers", "like", "indian, desi", "", "Occasionally.", ["V344"]),
    ("New and weird", "curious", "", "", "Novelty itself: videos with tags you've never rated.", ["V461", "V165"]),
    ("Weak domme (begging)", "avoid", "begging for control, pathetic domme", "", "A domme who begs instead of commanding.", ["V105"]),
    ("Domination without chastity", "avoid", "femdom, domination, dominatrix, mistress", "chastity, locked, cage, keyholder, denial",
     "\"Okish, not my favourite.\"", ["V443"]),
]


def init():
    db.conn().executescript("""
    CREATE TABLE IF NOT EXISTS themes(
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, level TEXT, keywords TEXT DEFAULT '[]', unless TEXT DEFAULT '[]',
      note TEXT DEFAULT '', examples TEXT DEFAULT '[]', position INTEGER, created_at TEXT);
    CREATE TABLE IF NOT EXISTS video_themes(
      video_id TEXT, theme_id INTEGER, source TEXT, at TEXT, PRIMARY KEY(video_id, theme_id));
    """)
    if not db.q("SELECT 1 FROM themes LIMIT 1", one=True) and db.setting("themes_seeded") != "1":
        for i, (n, lv, kw, un, note, ex) in enumerate(SEED):
            db.x("INSERT INTO themes(name,level,keywords,unless,note,examples,position,created_at) VALUES(?,?,?,?,?,?,?,?)",
                 (n, lv, json.dumps(_split(kw)), json.dumps(_split(un)), note, json.dumps(ex), i, db.now()))
        db.set_setting("themes_seeded", "1")


def _split(s):
    return [w.strip().lower() for w in (s or "").split(",") if w.strip()]


def themes():
    out = []
    for r in db.q("SELECT * FROM themes ORDER BY position, id"):
        t = dict(r)
        for k in ("keywords", "unless", "examples"):
            t[k] = json.loads(t[k] or "[]")
        out.append(t)
    return out


def save_theme(t):
    kw = t["keywords"] if isinstance(t.get("keywords"), list) else _split(t.get("keywords"))
    un = t["unless"] if isinstance(t.get("unless"), list) else _split(t.get("unless"))
    ex = [e.strip().upper() for e in (t.get("examples") or []) if e.strip()]
    if t.get("level") not in LEVELS:
        raise ValueError("level must be love, like, curious or avoid")
    if t.get("id"):
        db.x("UPDATE themes SET name=?, level=?, keywords=?, unless=?, note=?, examples=? WHERE id=?",
             (t["name"], t["level"], json.dumps(kw), json.dumps(un), t.get("note", ""), json.dumps(ex), t["id"]))
    else:
        pos = (db.q("SELECT MAX(position) FROM themes", one=True)[0] or 0) + 1
        db.x("INSERT INTO themes(name,level,keywords,unless,note,examples,position,created_at) VALUES(?,?,?,?,?,?,?,?)",
             (t["name"], t["level"], json.dumps(kw), json.dumps(un), t.get("note", ""), json.dumps(ex), pos, db.now()))
    return themes()


def delete_theme(tid):
    db.x("DELETE FROM themes WHERE id=?", (tid,))
    db.x("DELETE FROM video_themes WHERE theme_id=?", (tid,))
    return themes()


def tag_video(vid, tid, on):
    """on=True: you say this video has the theme. on=False: you say it doesn't (overrides keywords)."""
    if on is None:
        db.x("DELETE FROM video_themes WHERE video_id=? AND theme_id=?", (vid, tid))
    else:
        db.x("INSERT OR REPLACE INTO video_themes VALUES(?,?,?,?)", (vid, tid, "manual" if on else "no", db.now()))


# ---------------- matching ----------------
def themes_for(vid):
    """Theme marks for one video, computed at once (for instant feedback on a theme chip click)."""
    v = db.get_video(vid)
    if not v:
        return {"themes": [], "no": []}
    ths = themes()
    vt = defaultdict(dict)
    for r in db.q("SELECT theme_id, source FROM video_themes WHERE video_id=?", (vid,)):
        vt[vid][r["theme_id"]] = r["source"]
    try:
        import speech
        v["_speech"] = speech.text_of(vid, 20000)
    except Exception:
        pass
    tm = video_themes_map(vt, v, ths, _text(v), {t["id"]: set(t["examples"]) for t in ths})
    return {"themes": [{"id": tid, "src": src} for tid, (src, _) in tm.items()],
            "no": [tid for tid, src in vt[vid].items() if src == "no"]}


def _text(v):
    return " ".join([v.get("title") or "", " ".join(v["tags"]), v.get("note") or "", v.get("description") or "",
                     v.get("performers") or "", v.get("series") or "", v.get("_speech") or ""]).lower()


_RX = {}


def _kw_hit(text, words):
    """Which of the words appear as whole words. One compiled pattern per word list (fast at thousands of videos)."""
    if not words:
        return []
    key = tuple(words)
    rx = _RX.get(key)
    if rx is None:
        alts = "|".join(sorted((re.escape(w) for w in words), key=len, reverse=True))
        rx = _RX[key] = re.compile(r"(?<![a-z])(?:" + alts + r")(?![a-z])")
    return list(dict.fromkeys(rx.findall(text)))


def video_themes_map(vids_themes, v, ths, text, examples):
    """theme id -> ('manual'|'auto'|'example', hits) for one video."""
    out = {}
    marks = vids_themes.get(v["id"], {})
    for t in ths:
        m = marks.get(t["id"])
        if m == "no":
            continue
        if m == "manual":
            out[t["id"]] = ("manual", [])
            continue
        if v["id"] in examples.get(t["id"], ()):
            out[t["id"]] = ("example", [])
            continue
        hits = _kw_hit(text, t["keywords"])
        if hits and not _kw_hit(text, t["unless"]):
            out[t["id"]] = ("auto", hits)
    return out


@lru_cache(maxsize=60000)
def _norm_tag(t):
    return re.sub(r"[^a-z0-9]+", " ", t.lower()).strip()


_TM = {}  # video id -> (what it was made from, its theme matches)
_COLS = "id, title, tags, note, description, performers, series, category, status, rating"


def compute():
    """Scores for every video: {id: {"m": 0-99 or None, "why": [...], "themes": [...], "pred": float|None}}."""
    ths = themes()
    by_id = {t["id"]: t for t in ths}
    examples = {t["id"]: set(t["examples"]) for t in ths}
    vt = defaultdict(dict)
    for r in db.q("SELECT video_id, theme_id, source FROM video_themes"):
        vt[r["video_id"]][r["theme_id"]] = r["source"]
    vids = [{**dict(r), "tags": json.loads(r["tags"] or "[]")} for r in db.q(f"SELECT {_COLS} FROM videos WHERE blocked=0")]
    _rejected.clear()
    _rejected.update(v["id"] for v in vids if v["status"] == "rejected")
    try:  # Phase 3: what's said counts too, and how it looks
        import speech
        import visual
        speech.init()
        visual.init()
        spoken = speech.all_text()
        vis = visual.neighbours_all()
    except Exception as e:  # noqa: BLE001
        print("taste: phase-3 signals unavailable:", e, flush=True)
        spoken, vis = {}, {}
    for v in vids:
        if v["id"] in spoken:
            v["_speech"] = spoken[v["id"]]
    feats, tmaps = {}, {}
    sig = hash(json.dumps([[t["id"], t["keywords"], t["unless"], t["examples"]] for t in ths]))
    for n, v in enumerate(vids):
        if n % 250 == 0:
            time.sleep(0.001)  # let waiting requests through
        text = _text(v)
        # word matching is the slow half: redo it only for videos whose words, marks or themes changed
        made_from = (sig, hash(text), tuple(sorted(vt[v["id"]].items())) if v["id"] in vt else ())
        old = _TM.get(v["id"])
        if old and old[0] == made_from:
            tm = old[1]
        else:
            tm = video_themes_map(vt, v, ths, text, examples)
            _TM[v["id"]] = (made_from, tm)
        tmaps[v["id"]] = tm
        feats[v["id"]] = {_norm_tag(t) for t in v["tags"] if t} | {f"theme:{i}" for i in tm} | ({f"cat:{v['category']}"} if v.get("category") and v["category"] != "Other" else set())
    rated = [(v["id"], 1 if v["status"] == "rejected" else v["rating"]) for v in vids if v["rating"] or v["status"] == "rejected"]
    import adapt  # recency: older ratings count less (half-life in the Taste screen)
    when, hl = adapt.rated_at(), adapt.half_life()
    rw = {rid: adapt.recency_weight(when.get(rid), hl) for rid, _ in rated}
    rated_tags = Counter(t for vid, _ in rated for t in feats[vid] if not t.startswith(("theme:", "cat:")))
    # Feature rarity weights (common tags like "HD" say little)
    df = Counter(t for f in feats.values() for t in f)
    idf = {t: math.log(1 + len(vids) / (1 + n)) for t, n in df.items()}
    curious = [t for t in ths if t["level"] == "curious" and not t["keywords"]]
    # Which rated videos have each tag/theme: each video only looks at rated videos it shares something with.
    weight = {vid: sum(idf[t] for t in f) for vid, f in feats.items()}
    having = defaultdict(list)
    for i, (rid, _) in enumerate(rated):
        for t in feats[rid]:
            having[t].append(i)
    out = {}
    for n, v in enumerate(vids):
        if n % 250 == 0:
            time.sleep(0.001)
        f = feats[v["id"]]
        tm = tmaps[v["id"]]
        why, pts, pos_n = [], 0.0, 0
        for tid, (src, hits) in sorted(tm.items(), key=lambda x: -abs(LEVEL_W[by_id[x[0]]["level"]])):
            t = by_id[tid]
            w = LEVEL_W[t["level"]]
            if w > 0:  # diminishing returns: a 2nd love counts half, a 3rd a quarter
                w *= 0.5 ** pos_n
                pos_n += 1
            pts += w
            how = "you tagged it" if src == "manual" else "your example" if src == "example" else "words: " + ", ".join(hits[:3])
            why.append({"kind": t["level"], "text": f"{t['name']}", "how": how})
        # novelty for keyword-less curious themes
        tagset = {t for t in f if not t.startswith(("theme:", "cat:"))}
        if curious and tagset:
            unseen = [t for t in tagset if rated_tags[t] == 0]
            if len(unseen) >= max(2, 0.6 * len(tagset)):
                pts += LEVEL_W["curious"]
                why.append({"kind": "curious", "text": curious[0]["name"], "how": f"{len(unseen)} tags you've never rated"})
        # neighbours among rated videos (excluding itself)
        sims = []
        shared = {}
        for t in f:
            w = idf[t]
            for i in having.get(t, ()):
                shared[i] = shared.get(i, 0.0) + w
        for i, both in shared.items():
            rid, r = rated[i]
            if rid == v["id"]:
                continue
            s = both / ((weight[v["id"]] + weight[rid] - both) or 1)
            if s > 0.12:
                sims.append((s * rw.get(rid, 1.0), rid, r))
        sims.sort(reverse=True)
        top = sims[:6]
        conf = sum(s for s, _, _ in top)
        pred = sum(s * r for s, _, r in top) / conf if conf else None
        if top:
            best = [x for x in top if x[2] >= 4][:3]
            if best:
                why.append({"kind": "similar", "text": "Like " + ", ".join(f"{rid} ({r}★)" for _, rid, r in best), "how": "shares tags/themes"})
            low = [x for x in top if x[2] <= 2][:2]
            if low:
                why.append({"kind": "unlike", "text": "Also like " + ", ".join(f"{rid} ({'✗' if r == 1 and db_status(rid) else str(r) + '★'})" for _, rid, r in low), "how": "which you rated low"})
        # visual neighbours (CLIP): only close ones count, small weight
        vn = [(o, s, r) for o, s, r in vis.get(v["id"], []) if s >= VIS_MIN][:4]
        vpred = None
        if vn:
            wsum = sum(s for _, s, _ in vn)
            vpred = sum(s * r for _, s, r in vn) / wsum
            good = [x for x in vn if x[2] >= 4][:2]
            if good:
                why.append({"kind": "looks", "text": "Looks like " + ", ".join(f"{o} ({r}★)" for o, _, r in good), "how": "similar frames"})
        no_ids = [tid for tid, src in vt.get(v["id"], {}).items() if src == "no"]
        if not tm and conf < 0.25 and not vn:
            out[v["id"]] = {"no": no_ids, "m": None, "why": [{"kind": "info", "text": "Not enough info yet", "how": "no theme matches and nothing similar rated"}], "themes": [], "pred": None}
            continue
        score = 50 + max(-8, min(6, pts)) * 5
        if pred is not None:
            score += (pred - 3) * 11 * min(1.0, conf / 0.8)
        if vpred is not None:
            score += (vpred - 3) * 4
        out[v["id"]] = {"no": no_ids, "m": int(max(1, min(99, round(score)))), "why": why[:6],
                        "themes": [{"id": tid, "src": src} for tid, (src, _) in tm.items()],
                        "pred": round(pred, 2) if pred else None}
    return out


_rejected = set()


def db_status(rid):
    if not _rejected:
        _rejected.update(r["id"] for r in db.q("SELECT id FROM videos WHERE status='rejected'"))
    return rid in _rejected


def accuracy(scores=None):
    """How well match % tracks your real ratings (leave-one-out). Honest number for the Taste screen."""
    scores = scores or compute()
    pairs = [(scores[r["id"]]["m"], r["rating"]) for r in db.q("SELECT id, rating FROM videos WHERE rating>0")
             if r["id"] in scores and scores[r["id"]]["m"] is not None]
    if len(pairs) < 8:
        return {"n": len(pairs), "corr": None}
    xs, ys = zip(*pairs)
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    cov = sum((x - mx) * (y - my) for x, y in pairs)
    vx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    vy = math.sqrt(sum((y - my) ** 2 for y in ys))
    hi = [x for x, y in pairs if y >= 4]
    lo = [x for x, y in pairs if y <= 3]
    return {"n": len(pairs), "corr": round(cov / (vx * vy), 2) if vx and vy else None,
            "avg_loved": round(sum(hi) / len(hi)) if hi else None, "avg_rest": round(sum(lo) / len(lo)) if lo else None}


def theme_stats(scores=None):
    scores = scores or compute()
    vids = {r["id"]: dict(r) for r in db.q("SELECT id, rating, status FROM videos")}
    st = defaultdict(lambda: {"videos": 0, "rated": 0, "sum": 0, "rejected": 0})
    for vid, s in scores.items():
        for t in s["themes"]:
            x = st[t["id"]]
            x["videos"] += 1
            v = vids.get(vid) or {}
            if v.get("status") == "rejected":
                x["rejected"] += 1
            elif v.get("rating"):
                x["rated"] += 1
                x["sum"] += v["rating"]
    return {tid: {**x, "avg": round(x["sum"] / x["rated"], 2) if x["rated"] else None} for tid, x in st.items()}


def score_text(title, tags=()):
    """Theme-only score for things not in the library yet (Finds suggestions)."""
    ths = themes()
    text = (title or "").lower() + " " + " ".join(tags).lower()
    pts, hits, pos_n = 0.0, [], 0
    for t in sorted(ths, key=lambda t: -abs(LEVEL_W[t["level"]])):
        if t["keywords"] and _kw_hit(text, t["keywords"]) and not _kw_hit(text, t["unless"]):
            w = LEVEL_W[t["level"]]
            if w > 0:  # same diminishing returns as library matches
                w *= 0.5 ** pos_n
                pos_n += 1
            pts += w
            hits.append(t["name"])
    if not hits:
        return None, []
    return int(max(1, min(99, round(50 + max(-8, min(6, pts)) * 5)))), hits


# ---------------- rules: smart watchlist ----------------
def rules():
    return json.loads(db.setting("taste_rules") or "[]")


def save_rules(rs):
    db.set_setting("taste_rules", json.dumps(rs))
    return rs


def apply_rules(scores=None):
    """Each rule: {name, min, kind: any|file|link, action: watchlist, on: bool}. Only touches unrated 'new' videos."""
    scores = scores or compute()
    moved = []
    for rule in rules():
        if not rule.get("on"):
            continue
        for r in db.q("SELECT id, file_path FROM videos WHERE status='new' AND rating=0 AND blocked=0 AND inbox IS NULL AND wl_at IS NULL"):
            s = scores.get(r["id"])
            if not s or s["m"] is None or s["m"] < int(rule.get("min", 80)):
                continue
            if rule.get("kind") == "file" and not r["file_path"]:
                continue
            if rule.get("kind") == "link" and r["file_path"]:
                continue
            if rule.get("action", "watchlist") == "watchlist":
                db.x("UPDATE videos SET wl_at=?, updated_at=? WHERE id=? AND wl_at IS NULL", (db.now(), db.now(), r["id"]))
                db.log(r["id"], "watchlist", {"rule": rule.get("name")})
                moved.append(r["id"])
    return moved
