"""Categories: a full list, several per video, filled in automatically on this laptop.

Sources (all local): site tags, title, page description, your note, what's said (transcripts, talk categories only),
what's seen (CLIP on the frames / thumbnail, only for categories whose picture check was measured to be reliable).
Rows in video_cats: src = tag | title | text | speech | visual (automatic) · manual (you said yes) · no (you said no).
Automatic rows are rebuilt freely; manual and no rows are never touched by the sorter.
"""
import json
from pathlib import Path
import re
import threading
import time

import db

# (name, group, words) — words are regex pieces matched on word boundaries (lower-case text).
# Names already used in the library are kept as they were (Bondage / BDSM, Asian / JAV, Group, …).
TAXONOMY = [
    # Fetish & BDSM
    ("Chastity", "Fetish & BDSM", r"chastity|locked ?up|cock ?cage|keyholder|locktober|denial cage"),
    ("Femdom", "Fetish & BDSM", r"femdom|female ?dom\w*|dominatrix|mistress|goddess worship|domme"),
    ("Bondage / BDSM", "Fetish & BDSM", r"bondage|bdsm|shibari|rope bound|tied ?up|tied|hogtie\w*|bound|restrain\w*|gagged|\bgag\b|cuffed|strappado"),
    ("Spanking & whipping", "Fetish & BDSM", r"spank\w*|whip\w*|flogg\w*|caning|paddl\w*|crop\b"),
    ("Tease & denial", "Fetish & BDSM", r"tease (and|&) denial|orgasm denial|ruined orgasm|edging|edge\b|denied"),
    ("Cuckold", "Fetish & BDSM", r"cuckold\w*|\bcuck\b|cuckquean|hotwife|bull\b|cucked"),
    ("Pegging", "Fetish & BDSM", r"pegg\w*|strap ?on|strapon"),
    ("CBT & ballbusting", "Fetish & BDSM", r"\bcbt\b|ball ?bust\w*|cock and ball"),
    ("Humiliation", "Fetish & BDSM", r"humiliat\w*|degrad\w*|\bsph\b|small penis|loser|pathetic"),
    ("Feminization & sissy", "Fetish & BDSM", r"sissy|feminiz\w*|forced fem|crossdress\w*"),
    ("Foot fetish", "Fetish & BDSM", r"foot ?fetish|feet|\bfoot\b|toes|soles|footjob|foot worship"),
    ("Facesitting & smothering", "Fetish & BDSM", r"face ?sitting|facesit\w*|smother\w*|queening"),
    ("Latex & leather", "Fetish & BDSM", r"latex|leather|rubber|pvc|catsuit"),
    ("Maledom", "Fetish & BDSM", r"maledom|male ?dom\w*|master and slave|\bdom\b(?! ?me)"),
    ("Medical roleplay", "Fetish & BDSM", r"medical|doctor|nurse|clinic|gyno\w*|exam|exams|examination"),
    ("Hypnosis & mind control", "Fetish & BDSM", r"hypno\w*|mind ?control|trance"),
    ("Slave & submission", "Fetish & BDSM", r"slave|submissive|obey|obedien\w*|servant"),
    # Talk & story
    ("JOI", "Talk & story", r"\bjoi\b|jerk ?off instruction\w*|jack ?off instruction\w*|stroke for me|countdown"),
    ("CEI", "Talk & story", r"\bcei\b|cum eating|eat your (own )?cum"),
    ("Encouragement", "Talk & story", r"encourag\w*|\bbi ?encourag\w*|cuck ?encourag\w*"),
    ("Dirty talk", "Talk & story", r"dirty ?talk\w*|talking dirty|moaning|verbal"),
    ("Story & roleplay", "Talk & story", r"story|storyline|roleplay|role ?play|plot|scenario|drama"),
    ("Taboo / step-family", "Talk & story", r"taboo|step ?(mom|mother|sis|sister|dad|father|son|daughter|bro|brother|family|aunt|uncle)\w*|stepmom|stepsis|stepdad|stepson|incest|family strokes"),
    ("NTR & cheating", "Talk & story", r"\bntr\b|netorare|cheat\w*|affair|wife sharing|unfaithful|behind (his|her) back"),
    ("POV", "Talk & story", r"\bpov\b|point of view"),
    ("ASMR & audio", "Talk & story", r"asmr|audio|whisper\w*|\baudio porn"),
    # People
    ("Lesbian", "People", r"lesbian\w*|girl ?on ?girl|\bwlw\b|sapphic|scissor\w*"),
    ("Gay", "People", r"\bgay\b|twink|man ?on ?man"),
    ("Bisexual", "People", r"bisexual|\bbi\b|\bmmf\b"),
    ("Trans", "People", r"\btrans\b|transgender|shemale|ladyboy|tgirl|t-girl|ts\b"),
    ("Solo female", "People", r"solo (girl|female|woman|babe)|masturbat\w* (alone|solo)"),
    ("Solo male", "People", r"solo (male|guy|man)|male masturbat\w*"),
    ("Threesome", "People", r"threesome|\bffm\b|\bmmf\b|3some|three ?way"),
    ("Group", "People", r"group ?sex|orgy|orgies|foursome|swinger\w*|\bgroup\b"),
    ("Gangbang", "People", r"gang ?bang\w*|bukkake|blowbang"),
    ("Interracial", "People", r"interracial|\bbbc\b|\bbwc\b"),
    ("MILF", "People", r"milf|cougar|hot mom|mommy"),
    ("Mature", "People", r"mature|granny|gilf|older woman|\b(4|5|6)0s\b"),
    ("Teen (18+)", "People", r"teen\w*|18 ?yo|19 ?yo|college girl|young (girl|woman)|barely legal"),
    ("Amateur", "People", r"amateur|homemade|real couple|home ?video|onlyfans"),
    ("Pornstar", "People", r"pornstar|porn star"),
    ("Couple", "People", r"\bcouple\b|husband and wife|boyfriend and girlfriend|romantic couple"),
    # Region & style
    ("Asian / JAV", "Region & style", r"\bjav\b|japanese|asian|\b[a-z]{2,5}-\d{3,4}\b|fanza|uncensored jav"),
    ("Korean", "Region & style", r"korean|\bkorea\b|k-?pop"),
    ("Chinese", "Region & style", r"chinese|china|madou|麻豆"),
    ("Indian", "Region & style", r"indian|desi|bhabhi|hindi|tamil|telugu|bollywood"),
    ("Latina", "Region & style", r"latina|latin\b|colombian|brazilian|mexican"),
    ("Ebony", "Region & style", r"ebony|black (girl|woman|babe|teen)"),
    ("European", "Region & style", r"european|german|french|italian|czech|russian|british|spanish|dutch|euro\b"),
    ("Hentai & anime", "Region & style", r"hentai|anime|manga|doujin|cartoon|animated"),
    ("3D & CGI", "Region & style", r"\b3d\b|cgi|sfm|blender|animation"),
    ("Vintage & retro", "Region & style", r"vintage|retro|classic porn|\b(19)?[789]0s\b|old school"),
    ("Uncensored", "Region & style", r"uncensored|no mosaic"),
    ("Homemade", "Region & style", r"homemade|home made|webcam|cam girl|camgirl"),
    # Acts
    ("Anal", "Acts", r"\banal\b|ass ?fuck\w*|butt ?fuck\w*|sodomy"),
    ("Blowjob", "Acts", r"blow ?job\w*|\bbj\b|suck\w* (his |a |the )?(cock|dick)|fellatio|cock ?suck\w*|oral sex"),
    ("Deepthroat", "Acts", r"deep ?throat\w*|throat ?fuck\w*|gagging"),
    ("Cunnilingus", "Acts", r"cunnilingus|pussy ?(eating|licking)|eat\w* (her )?pussy|lick\w* (her )?pussy"),
    ("Rimming", "Acts", r"rimming|rimjob|rim ?job|ass ?lick\w*|lick\w* (his |her )?ass(hole)?|anilingus|butthole"),
    ("Handjob", "Acts", r"hand ?job\w*|stroking"),
    ("Masturbation", "Acts", r"masturbat\w*|jerk\w* off|jack\w* off|fingering|touching (her|him)self|wank\w*"),
    ("Toys", "Acts", r"\btoys?\b|dildo\w*|vibrator\w*|hitachi|sex machine|fleshlight|plug\b|buttplug"),
    ("Squirting", "Acts", r"squirt\w*"),
    ("Creampie", "Acts", r"creampie\w*|cum inside|breed\w*"),
    ("Cumshot & facial", "Acts", r"cumshot\w*|facial\w*|cum on (her )?face|cum ?covered|money shot"),
    ("Swallow", "Acts", r"swallow\w*|cum in mouth|\bcim\b"),
    ("Double penetration", "Acts", r"double penetration|\bdp\b|\bdvp\b|\bdap\b"),
    ("Fisting", "Acts", r"fisting|fisted"),
    ("Massage", "Acts", r"massage\w*|masseuse|oiled"),
    ("Orgasm", "Acts", r"orgasm\w*|real orgasm|shaking|convuls\w*"),
    ("Rough", "Acts", r"rough|brutal|pounding|chok\w*|slap\w*"),
    ("Sensual & romantic", "Acts", r"sensual|romantic|passionate|lovemaking|making love|intimate"),
    ("Kissing", "Acts", r"kiss\w*|making out"),
    # Body
    ("Big tits", "Body", r"big (tits|boobs|breasts)|busty|huge (tits|boobs)"),
    ("Small tits", "Body", r"small (tits|boobs|breasts)|tiny tits|flat ?chest\w*"),
    ("Big ass", "Body", r"big (ass|butt|booty)|\bpawg\b|thick ass|bubble butt"),
    ("Petite", "Body", r"petite|small girl|skinny|slim"),
    ("Curvy & BBW", "Body", r"curvy|\bbbw\b|chubby|thick\b|plump"),
    ("Hairy", "Body", r"hairy|unshaved|natural bush|armpit hair"),
    ("Blonde", "Body", r"blonde?"),
    ("Brunette", "Body", r"brunette"),
    ("Redhead", "Body", r"red ?head\w*|ginger"),
    ("Big cock", "Body", r"big (cock|dick)|huge (cock|dick)|monster (cock|dick)|\bbbc\b"),
    ("Tattoos & piercings", "Body", r"tattoo\w*|inked|pierc\w*"),
    ("Muscular", "Body", r"muscular|muscle|fitness|athletic|gym\b"),
    # Setting & production
    ("Outdoor & public", "Setting & production", r"outdoor\w*|public|outside|beach|park\b|forest|nature|balcony"),
    ("Office", "Setting & production", r"office|boss|secretary|coworker|co-worker|workplace"),
    ("Shower & bath", "Setting & production", r"shower|bath\w*|bathtub|jacuzzi|pool\b"),
    ("Car", "Setting & production", r"\bcar\b|backseat|back seat|taxi|uber"),
    ("Hidden cam & voyeur", "Setting & production", r"hidden ?cam\w*|spy ?cam|voyeur|caught|secretly film\w*"),
    ("Casting & audition", "Setting & production", r"casting|audition|first time on camera|interview"),
    ("Cosplay & uniform", "Setting & production", r"cosplay|uniform|schoolgirl|school ?uniform|police|maid|costume|secretary outfit"),
    ("Lingerie & stockings", "Setting & production", r"lingerie|stocking\w*|pantyhose|nylon\w*|garter|fishnet\w*|heels"),
    ("Compilation & PMV", "Setting & production", r"compilation|\bpmv\b|\bhmv\b|best of|mix\b|montage|cumpilation"),
]
OTHER = "Other"
# For the "main" category: the first group wins (your strongest interests first), then the score.
GROUP_ORDER = ["Fetish & BDSM", "Talk & story", "Region & style", "People", "Acts", "Setting & production", "Body"]
# Only these are looked for in what's said (with several hits needed), everyday words would mislead the rest.
SPEECH = {
    "JOI": (r"stroke (it|your|that)|jerk (it|off)|countdown|cum for me|keep stroking|faster|slower", 4),
    "CEI": (r"eat (your|it|all of)|lick it up|swallow (your|it)|your cum", 3),
    "Chastity": (r"chastity|cage|caged|locked|the key|keyholder", 3),
    "Cuckold": (r"cuckold|\bcuck\b|\bbull\b|watch me with|bigger than you", 3),
    "Humiliation": (r"pathetic|tiny|loser|small dick|little dick|so small", 3),
    "Tease & denial": (r"don't (you )?cum|not allowed to cum|edge|stop stroking|ruin", 3),
    "Feminization & sissy": (r"sissy|panties|good girl|feminine", 3),
    "Femdom": (r"mistress|goddess|worship me|obey|good boy|on your knees", 3),
    "Encouragement": (r"you love it|admit it|you know you (want|love)|good boy|you need (this|it)", 5),
    "Dirty talk": (r"fuck me|so wet|so hard|cum inside|harder", 4),
}
# CLIP descriptions for the picture check. Only kept where calibrate() measures it reliable (see settings cats_visual).
VISUAL = {
    "Outdoor & public": "a photo taken outdoors in nature with trees and sky",
    "Lesbian": "two naked women kissing each other",
    "Group": "a group of many naked people having sex together",
    "Bondage / BDSM": "a woman tied up with ropes in bondage",
    "Asian / JAV": "a japanese woman",
    "Hentai & anime": "an anime cartoon drawing",
    "3D & CGI": "a 3d computer rendered animated character",
    "Vintage & retro": "a grainy faded vintage film photo from the 1970s",
    "Shower & bath": "people in a bathroom shower with water",
    "Office": "an office with a desk and computer",
    "Car": "the inside of a car",
    "Latex & leather": "a woman wearing shiny black latex",
    "Lingerie & stockings": "a woman wearing lingerie and stockings",
    "Redhead": "a woman with red hair",
    "Ebony": "a black woman",
    "Solo female": "a single woman alone on a bed",
    "Massage": "a massage table with oil",
    "Cosplay & uniform": "a woman in a costume uniform",
}
NEUTRAL = ["a photo of people", "a photo of a room", "a photo of a person"]

JUNK_TAGS = re.compile(r"^(porn|sex|video|videos|xxx|hd|free|hot|sexy|default site keywords|pornhub|xvideos?|x ?videos?|"
                       r"xhamster|redtube|youporn|spankbang|eporner|xnxx|.*\.(com|net|tv)|free sex video.*|porn ?videos?|sex ?videos?)$")

state = {"running": False, "done": 0, "total": 0, "at": None, "last": None}
_wake = threading.Event()
_lock = threading.Lock()


def init():
    db.conn().executescript("""
    CREATE TABLE IF NOT EXISTS video_cats(video_id TEXT, cat TEXT, src TEXT, score REAL, at TEXT, PRIMARY KEY(video_id, cat));
    CREATE INDEX IF NOT EXISTS vc_cat ON video_cats(cat);
    CREATE TABLE IF NOT EXISTS custom_cats(name TEXT PRIMARY KEY, grp TEXT, words TEXT, at TEXT);
    """)
    if "cats_at" not in {r[1] for r in db.q("PRAGMA table_info(videos)")}:
        db.x("ALTER TABLE videos ADD COLUMN cats_at TEXT")
    if db.setting("cats_migrated") != "1":
        # Before this, the page reader's guesses were saved as if you had chosen them (cat_auto=0).
        # Yours = from your Excel catalog, or changed by you (an edit event). Everything else becomes automatic.
        mine = {r["video_id"] for r in db.q("SELECT DISTINCT video_id FROM events WHERE kind='edit' AND json_extract(data,'$.field')='category'")}
        for r in db.q("SELECT id, source, category FROM videos"):
            ours = r["id"] in mine or (r["source"] == "excel" and r["category"] not in (None, "", OTHER))
            db.x("UPDATE videos SET cat_auto=? WHERE id=?", (0 if ours else 1, r["id"]))
        db.set_setting("cats_migrated", "1")


# ---------------- the list ----------------
def _overrides():
    try:
        return json.loads(db.setting("cat_words") or "{}")  # {name: "extra|words"} edits from Settings
    except ValueError:
        return {}


_XH = None


def _xhamster():
    """xHamster's own category list (engine/xhamster_categories.json): offered when you type a category."""
    global _XH
    if _XH is None:
        try:
            p = Path(__file__).with_name("xhamster_categories.json")
            _XH = [(n, g) for g, names in json.loads(p.read_text(encoding="utf-8"))["groups"].items() for n in names]
        except Exception:  # noqa: BLE001
            _XH = []
    return _XH


def taxonomy(site=False):
    """site=True adds xHamster's names (only for picking by hand; the sorter never uses them)."""
    over = _overrides()
    out = [{"name": n, "group": g, "words": over.get(n, w), "builtin": True, "edited": n in over} for n, g, w in TAXONOMY]
    for r in db.q("SELECT name, grp, words FROM custom_cats ORDER BY name"):
        out.append({"name": r["name"], "group": r["grp"] or "Your categories", "words": r["words"] or "", "builtin": False, "edited": False})
    # xHamster names the app doesn't already have (same name, or one part of an app name like "Rimming / ass-licking")
    if not site:
        return out
    norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())
    have = set()
    for c in out:
        have.add(norm(c["name"]))
        have.update(norm(p) for p in re.split(r"[/&,]| and ", c["name"]))
    for n, g in _xhamster():
        if norm(n) not in have:
            have.add(norm(n))
            out.append({"name": n, "group": f"xHamster · {g}", "words": "", "builtin": False, "edited": False, "site": "xhamster"})
    return out


_rx_cache = {}


def _rx(words):
    if words not in _rx_cache:
        try:
            _rx_cache[words] = re.compile(r"(?<![a-z0-9])(?:" + words + r")(?![a-z0-9])", re.I) if words.strip() else None
        except re.error:
            _rx_cache[words] = re.compile(r"(?<![a-z0-9])(?:" + "|".join(re.escape(x.strip()) for x in words.split("|") if x.strip()) + r")(?![a-z0-9])", re.I)
    return _rx_cache[words]


def clean_tags(tags):
    out = []
    for t in tags or []:
        t = re.sub(r"\s+", " ", str(t)).strip().lower()
        if t and not JUNK_TAGS.match(t) and len(t) <= 40:
            out.append(t)
    return out


# ---------------- sorting one video ----------------
def _visual_cfg():
    try:
        return json.loads(db.setting("cats_visual") or "{}")  # {cat: {"on": bool, "thr": float, "precision": .., "n": ..}}
    except ValueError:
        return {}


_vis = {"key": None, "t": None, "neutral": None}


def _visual_scores(vids):
    """Picture score per (video, category): best-4-frames similarity minus a neutral baseline."""
    cfg = {c: x for c, x in _visual_cfg().items() if x.get("on")}
    if not cfg:
        return {}
    try:
        import numpy as np
        import visual
        ids, E, frames = visual._all()
    except Exception:  # noqa: BLE001  (no model yet / no fingerprints)
        return {}
    if _vis["key"] != tuple(sorted(cfg)):
        _vis["t"] = {c: visual.embed_text(VISUAL[c]) for c in cfg if c in VISUAL}
        _vis["neutral"] = np.stack([visual.embed_text(t) for t in NEUTRAL]).mean(0)
        _vis["key"] = tuple(sorted(cfg))
    pos = {v: i for i, v in enumerate(ids)}
    out = {}
    for vid in vids:
        if vid not in pos:
            continue
        f = frames.get(vid)
        M = f if f is not None and len(f) else E[pos[vid]][None, :]
        base = M @ _vis["neutral"]
        for c, t in _vis["t"].items():
            d = np.sort(M @ t - base)[::-1][:4].mean()
            out[(vid, c)] = float(d)
    return out


def _speech_text(vid):
    try:
        import speech
        return speech.text_of(vid, 40000)
    except Exception:  # noqa: BLE001
        return ""


def score_video(v, tax=None, vis=None):
    """{category: (score, source)} for one video row (dict)."""
    tax = tax or taxonomy()
    tags = clean_tags(json.loads(v["tags"]) if isinstance(v.get("tags"), str) else v.get("tags"))
    title = (v.get("title") or "").lower()
    desc = " ".join(x for x in [(v.get("description") or ""), (v.get("note") or ""), (v.get("studio") or "")] if x).lower()
    tagtxt = " | ".join(tags)
    found = {}
    speech_txt = None
    for c in tax:
        rx = _rx(c["words"])
        if not rx:
            continue
        hits = []
        if rx.search(tagtxt):
            hits.append((0.9, "tag"))
        if rx.search(title):
            hits.append((0.8, "title"))
        if rx.search(desc):
            hits.append((0.45, "text"))  # page descriptions often list many categories: counts only with another source
        sp = SPEECH.get(c["name"])
        if sp and v.get("file_path"):
            if speech_txt is None:
                speech_txt = _speech_text(v["id"]).lower()
            n = len(re.findall(sp[0], speech_txt)) if speech_txt else 0
            if n >= sp[1]:
                hits.append((min(0.85, 0.55 + 0.05 * n), "speech"))
        if vis and (v["id"], c["name"]) in vis:
            thr = (_visual_cfg().get(c["name"]) or {}).get("thr")
            if thr is not None and vis[(v["id"], c["name"])] >= thr:
                hits.append((0.7, "visual"))
        if hits:
            p = 1.0
            for s, _ in hits:
                p *= 1 - s
            best = max(hits)[1]
            found[c["name"]] = (round(1 - p, 3), best)
    return found


def _main_of(found, tax):
    grp = {c["name"]: c["group"] for c in tax}
    order = {g: i for i, g in enumerate(GROUP_ORDER)}
    good = [(order.get(grp.get(n), 9), -s, n) for n, (s, _) in found.items() if s >= 0.6]
    return min(good)[2] if good else None


def sort_videos(ids=None, force=False):
    """Fill automatic categories. ids=None: everything not sorted since its last change."""
    tax = taxonomy()
    if ids is None:
        rows = [dict(r) for r in db.q("""SELECT id, title, tags, description, note, studio, file_path, category, cat_auto, inbox
                                          FROM videos WHERE blocked=0 AND status!='rejected'
                                          AND (? OR cats_at IS NULL OR cats_at < updated_at OR cats_at < COALESCE(meta_at,''))""", (1 if force else 0,))]
    else:
        qs = ",".join("?" * len(ids))
        rows = [dict(r) for r in db.q(f"""SELECT id, title, tags, description, note, studio, file_path, category, cat_auto, inbox
                                           FROM videos WHERE id IN ({qs})""", tuple(ids))]
    state.update(running=True, done=0, total=len(rows))
    vis = _visual_scores([r["id"] for r in rows])
    keep = {}
    for r in db.q("SELECT video_id, cat, src FROM video_cats WHERE src IN ('manual','no')"):
        keep.setdefault(r["video_id"], {})[r["cat"]] = r["src"]
    now = db.now()
    names = {c["name"] for c in tax}
    # Work in small batches: score without holding the database, then write quickly,
    # so the rest of the app never waits on a long sort.
    for start in range(0, len(rows), 150):
        batch = rows[start:start + 150]
        results = [(v, score_video(v, tax, vis)) for v in batch]
        with db._lock:
            c = db.conn()
            for v, found in results:
                mine = keep.get(v["id"], {})
                c.execute("DELETE FROM video_cats WHERE video_id=? AND src NOT IN ('manual','no')", (v["id"],))
                for name, (s, src) in found.items():
                    if s >= 0.6 and name not in mine:
                        c.execute("INSERT OR REPLACE INTO video_cats VALUES(?,?,?,?,?)", (v["id"], name, src, s, now))
                # main category: yours stays; an automatic one follows the best match
                cur = v.get("category")
                if v.get("cat_auto") or not cur or cur == OTHER or cur not in names and cur not in mine:
                    pick = _main_of({n: x for n, x in found.items() if mine.get(n) != "no"}, tax)
                    yes = [n for n, st in mine.items() if st == "manual"]
                    pick = pick or (yes[0] if yes else None) or OTHER
                    if pick != cur or not v.get("cat_auto"):
                        c.execute("UPDATE videos SET category=?, cat_auto=1 WHERE id=?", (pick, v["id"]))
                c.execute("UPDATE videos SET cats_at=? WHERE id=?", (now, v["id"]))
            c.commit()
        state["done"] = start + len(batch)
        time.sleep(0.05)
    state.update(running=False, at=now, last=len(rows))
    return len(rows)


# ---------------- your changes ----------------
def set_cat(vid, cat, on):
    """on: True = yes (manual), False = no (never auto-add), None = back to automatic."""
    with db._lock:
        c = db.conn()
        c.execute("DELETE FROM video_cats WHERE video_id=? AND cat=?", (vid, cat))
        if on is True:
            c.execute("INSERT INTO video_cats VALUES(?,?,?,?,?)", (vid, cat, "manual", 1.0, db.now()))
        elif on is False:
            c.execute("INSERT INTO video_cats VALUES(?,?,?,?,?)", (vid, cat, "no", 0.0, db.now()))
        c.commit()
    v = db.get_video(vid)
    if on is False and v and v.get("category") == cat:
        db.x("UPDATE videos SET cat_auto=1 WHERE id=?", (vid,))  # the main one was refused: pick another
    db.log(vid, "category", {"cat": cat, "on": on})
    if on is None or on is False:
        sort_videos([vid])
    return db.get_video(vid)


def set_main(vid, cat):
    db.x("UPDATE videos SET category=?, cat_auto=0, updated_at=? WHERE id=?", (cat, db.now(), vid))
    if cat and cat != OTHER:
        db.x("INSERT OR REPLACE INTO video_cats VALUES(?,?,?,?,?)", (vid, cat, "manual", 1.0, db.now()))
    db.log(vid, "edit", {"field": "category", "new": cat})
    return db.get_video(vid)


def cats_map(ids=None):
    """{video_id: [{c, src}]} without the 'no' rows."""
    out = {}
    if ids is not None:
        ids = list(ids)
        rows = []
        for i in range(0, len(ids), 500):
            part = ids[i:i + 500]
            rows += db.q(f"SELECT video_id, cat, src FROM video_cats WHERE src!='no' AND video_id IN ({','.join('?' * len(part))}) "
                         "ORDER BY video_id, score DESC", tuple(part))
    else:
        rows = db.q("SELECT video_id, cat, src FROM video_cats WHERE src!='no' ORDER BY video_id, score DESC")
    for r in rows:
        out.setdefault(r["video_id"], []).append({"c": r["cat"], "src": r["src"]})
    return out


def no_map(vid):
    return [r["cat"] for r in db.q("SELECT cat FROM video_cats WHERE video_id=? AND src='no'", (vid,))]


def counts(inbox=False):
    w = "v.inbox IS NOT NULL" if inbox else "v.inbox IS NULL"
    rows = db.q(f"""SELECT vc.cat, COUNT(*) n, SUM(vc.src='manual') mine FROM video_cats vc JOIN videos v ON v.id=vc.video_id
                    WHERE vc.src!='no' AND v.blocked=0 AND v.status!='rejected' AND {w} GROUP BY vc.cat""")
    return {r["cat"]: {"n": r["n"], "mine": r["mine"]} for r in rows}


# ---------------- measuring the picture check ----------------
def calibrate():
    """For each picture description: how often a high picture score agrees with the words (tags/title).
    Keeps the picture check only where it was right ≥ 80% of the time on at least 20 videos."""
    import numpy as np
    import visual
    ids, E, frames = visual._all()
    if not ids:
        return {}
    tax = taxonomy()
    rows = {r["id"]: dict(r) for r in db.q("SELECT id, title, tags, description, note, studio, file_path FROM videos WHERE blocked=0")}
    text_lab = {}
    for vid in ids:
        if vid in rows:
            v = dict(rows[vid]); v["file_path"] = None  # words only
            text_lab[vid] = set(score_video(v, tax, None))
    neutral = np.stack([visual.embed_text(t) for t in NEUTRAL]).mean(0)
    out = {}
    for cat, desc in VISUAL.items():
        t = visual.embed_text(desc)
        sc = []
        for i, vid in enumerate(ids):
            if vid not in text_lab:
                continue
            f = frames.get(vid)
            M = f if f is not None and len(f) else E[i][None, :]
            sc.append((float(np.sort(M @ t - M @ neutral)[::-1][:4].mean()), cat in text_lab[vid]))
        sc.sort(reverse=True)
        pos = sum(1 for _, p in sc if p)
        best = None
        # the lowest threshold that keeps precision >= 0.8 over at least 20 videos
        hit = 0
        for k, (s, p) in enumerate(sc, 1):
            hit += p
            if k >= 20 and hit / k >= 0.8:
                best = (s, hit / k, k)
        old = _visual_cfg().get(cat) or {}
        out[cat] = {"on": bool(best) and old.get("on", True) is not False if best else False,
                    "thr": round(best[0], 4) if best else None, "precision": round(best[1], 2) if best else None,
                    "n": best[2] if best else 0, "positives": pos, "measured": db.now()}
    db.set_setting("cats_visual", json.dumps(out))
    _vis["key"] = None
    return out


# ---------------- background ----------------
def worker():
    time.sleep(20)
    while True:
        try:
            with _lock:
                if not db.setting("cats_visual"):
                    try:
                        calibrate()
                    except Exception as e:  # noqa: BLE001
                        print("categories: picture check not measured:", e, flush=True)
                sort_videos()
        except Exception as e:  # noqa: BLE001
            state["running"] = False
            print("categories failed:", e, flush=True)
        _wake.wait(600)
        _wake.clear()


def kick():
    _wake.set()


def start():
    init()
    threading.Thread(target=worker, daemon=True).start()


def summary_for_bot():
    """A short line for the bot's context: categories you rate highest."""
    rows = db.q("""SELECT vc.cat, COUNT(*) n, AVG(v.rating) r FROM video_cats vc JOIN videos v ON v.id=vc.video_id
                   WHERE vc.src!='no' AND v.rating>0 GROUP BY vc.cat HAVING n>=3 ORDER BY r DESC, n DESC""")
    return [(r["cat"], r["n"], round(r["r"], 1)) for r in rows]
