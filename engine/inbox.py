"""Big imports land in the Inbox first (videos.inbox = batch name), not in the Library.

Opera import: bookmarks (every folder) + history from the local Opera profile, after sync.
- Only video pages. Adult sites (known or name-matched) go in; video pages on unknown sites go in flagged
  "site_unsure" so whole sites can be rejected in one click. Searches, tags, model pages, Google, movies etc. stay out.
- Downloader wrappers (9xbuddy ...?url=) are unwrapped to the real video page.
- Same video under several links/mirrors = one entry. seen_count = visits + extra bookmark copies
  (bookmarking and opening once is not a repeat). Real dates only: first/last visit, or the bookmark date
  unless sync stamped it with the sync day.
- Videos already in the library just get their seen_count/dates updated.
"""
import json
import os
import re
import shutil
import sqlite3
from collections import Counter
from datetime import datetime, timedelta
from urllib.parse import parse_qs, urlsplit

import db
import safety
import trail

OPERA = os.path.expandvars(r"%APPDATA%\Opera Software\Opera Stable\Default")
ADULT = re.compile(r"xham|xvid|xv\w*deos|porn|sex|xxx|tube8|hentai|hanime|fap|nsfw|onlyfans|xmega|spank|eporner|redtube|youjizz|"
                   r"tnaflix|motherless|camstream|chaturbate|stripchat|eroprofile|beeg|hclips|txxx|upornia|vjav|jav|missav|thisvid|"
                   r"boyfriendtv|drtuber|nuvid|sunporno|porntrex|daftsex|fuq|cumlouder|brazzers|naughty|milf|nude|erotic|femdom|"
                   r"fetish|kink|clips4sale|manyvids|iwank|anysex|vporn|ixxx|empflix|slut|cuck|chastity|faphouse|xnxx|youporn|"
                   r"xtube|lust|bdsm|hypnotube|luxuretv|puretaboo|noodlemagazine|tyler-brown|ukdevilz|xhchannel|xhnews|galleryxh|"
                   r"xhprograms|xhaccess|heavyfetish|efukt", re.I)
WRAPPERS = re.compile(r"9xbuddy|savefrom|ssyoutube|y2mate|downloader", re.I)
NOT_ADULT = re.compile(r"google\.|youtube\.|youtu\.be|gemini|openai|chatgpt|netflix|primevideo|hotstar|imdb|wikipedia|github|"
                       r"amazon\.|flipkart|linkedin|instagram|facebook|twitter|x\.com|reddit\.com/r/(?!.*nsfw)|movie|film|torrent|"
                       r"tamil|telegram|whatsapp|microsoft|opera\.com|apple\.com", re.I)
state = {"running": False, "stage": None, "done": 0, "total": 0, "result": None, "error": None}


def init():
    cols = {r[1] for r in db.q("PRAGMA table_info(videos)")}
    for c, t in [("inbox", "TEXT"), ("seen_count", "INTEGER DEFAULT 0"), ("seen_first", "TEXT"), ("seen_last", "TEXT"),
                 ("site_unsure", "INTEGER DEFAULT 0")]:
        if c not in cols:
            db.x(f"ALTER TABLE videos ADD COLUMN {c} {t}")
    db.x("CREATE INDEX IF NOT EXISTS vid_inbox ON videos(inbox)")
    db.CORE_FIELDS.update({"inbox", "seen_count", "seen_first", "seen_last", "site_unsure"})


def _ct(us):
    try:
        us = int(us)
    except (TypeError, ValueError):
        return None
    return (datetime(1601, 1, 1) + timedelta(microseconds=us)).strftime("%Y-%m-%d %H:%M:%S") if us > 0 else None


def _dom(u):
    return re.sub(r"^https?://(www\.|m\.)?", "", u).split("/")[0].split(":")[0].lower()


def _unwrap(u):
    if WRAPPERS.search(_dom(u)):
        q = parse_qs(urlsplit(u).query)
        for k in ("url", "u", "link"):
            if q.get(k) and q[k][0].startswith("http"):
                return q[k][0], True
    return u, False


def _clean_title(t, url):
    t = (t or "").strip()
    if not t or t.startswith("http") or re.fullmatch(r"[\w.-]+\.[a-z]{2,}", t):  # bare "www.pornhub.com"
        return url
    t = re.sub(r"\s*[|\-–—:]\s*(xHamster|Pornhub\.com|XVIDEOS\.COM|xMegaDrive|Porn.*?Videos?|Free Porn.*|HD Porn.*|watch online)\s*$", "", t, flags=re.I)
    t = re.sub(r"\s+(watch online|Porn Video.*)$", "", t, flags=re.I)
    return t[:300] or url


def read_opera():
    """Distinct candidate videos from Opera, keyed by url_key."""
    bm = json.load(open(os.path.join(OPERA, "Bookmarks"), encoding="utf-8"))
    raw = []

    def walk(n, path):
        if isinstance(n, dict):
            if n.get("type") == "url":
                raw.append(("bookmark", n["url"], n.get("name"), n.get("date_added"), 0, "/".join(path)))
            for c in n.get("children", []):
                walk(c, path + [n.get("name", "")])
    for k, r in bm["roots"].items():
        if k == "custom_root":
            for kk, rr in r.items():
                walk(rr, [kk])
        else:
            walk(r, [k])
    # sync stamps every downloaded bookmark with the sync day: those dates are not real
    stamp = Counter((_ct(r[3]) or "")[:10] for r in raw)
    sync_day = stamp.most_common(1)[0][0] if raw and stamp.most_common(1)[0][1] > 0.5 * len(raw) else None
    tmp = db.DATA / "tmp"
    tmp.mkdir(exist_ok=True)
    hcopy = tmp / "opera_history.db"
    shutil.copy2(os.path.join(OPERA, "History"), hcopy)  # Opera keeps it locked while open
    c = sqlite3.connect(str(hcopy))
    first = dict(c.execute("SELECT u.url, MIN(v.visit_time) FROM urls u JOIN visits v ON v.url=u.id GROUP BY u.id"))
    for u, t, vc, lv in c.execute("SELECT url, title, visit_count, last_visit_time FROM urls"):
        raw.append(("history", u, t, first.get(u) or lv, vc or 0, ""))
    c.close()
    hcopy.unlink()
    items, wrapped = {}, 0
    for src, u, title, d, visits, path in raw:
        if not u or not u.startswith("http") or path.startswith("trash"):
            continue
        u, w = _unwrap(u)
        wrapped += w
        date = _ct(d)
        if src == "bookmark" and date and sync_day and date.startswith(sync_day):
            date = None
        k = db.url_key(u)
        x = items.get(k)
        if not x:
            x = items[k] = {"url": u, "title": "", "dom": _dom(u), "bm": 0, "visits": 0, "first": None, "last": None,
                            "src": set(), "downloaded_via": False}
        x["src"].add(src)
        x["visits"] += visits
        x["bm"] += src == "bookmark"
        x["downloaded_via"] |= w
        if title and len(title) > len(x["title"]) and not title.startswith("http"):
            x["title"] = title
        if date:
            x["first"] = min(filter(None, [x["first"], date]))
            x["last"] = max(filter(None, [x["last"], date]))
    lib_sites = {_dom(r["url"]) for r in db.q("SELECT url FROM videos WHERE url LIKE 'http%' AND inbox IS NULL")}
    for x in items.values():
        x["video"] = trail.is_video_url(x["url"])
        x["adult"] = bool(ADULT.search(x["dom"])) or x["dom"] in lib_sites
        x["seen"] = max(x["visits"], 1) + max(0, x["bm"] - 1)
    return items, {"raw": len(raw), "sync_day": sync_day, "unwrapped": wrapped}


def preview():
    items, meta = read_opera()
    lib = {r["url_key"]: r["id"] for r in db.q("SELECT id, url_key FROM videos")}
    take = [x for x in items.values() if x["video"] and not NOT_ADULT.search(x["dom"])]
    adult = [x for x in take if x["adult"]]
    unsure = [x for x in take if not x["adult"]]
    blocked = [x for x in take if safety.blocked(x["title"] + " " + x["url"])]
    new = [x for x in adult + unsure if db.url_key(x["url"]) not in lib and x not in blocked]
    return {**meta, "distinct": len(items), "video_pages": len(take), "adult": len(adult), "unsure": len(unsure),
            "blocked": len(blocked), "already": sum(1 for x in take if db.url_key(x["url"]) in lib), "new": len(new),
            "new_unsure": sum(1 for x in new if not x["adult"]),
            "skipped_pages": sum(1 for x in items.values() if not x["video"] or NOT_ADULT.search(x["dom"])),
            "by_site": Counter(x["dom"] for x in new).most_common(40),
            "unsure_sites": Counter(x["dom"] for x in new if not x["adult"]).most_common(40),
            "repeats": sorted(Counter(min(x["seen"], 5) for x in new).items()),
            "dated": sum(1 for x in new if x["first"])}


def run_import(skip_sites=()):
    """Snapshot the DB, then add new videos to the Inbox and update seen counts on existing ones."""
    state.update(running=True, stage="backing up", done=0, total=0, result=None, error=None)
    try:
        bdir = db.DATA / "backups"
        bdir.mkdir(exist_ok=True)
        snap = sqlite3.connect(str(bdir / f"before-opera-import-{datetime.now():%Y%m%d-%H%M%S}.db"))
        db.conn().backup(snap)
        snap.close()
        state["stage"] = "reading Opera"
        items, _ = read_opera()
        skip = set(skip_sites)
        lib = {r["url_key"]: dict(r) for r in db.q("SELECT id, url_key, seen_count, seen_first, seen_last FROM videos")}
        batch = f"opera-{datetime.now():%Y-%m-%d}"
        todo = [x for x in items.values() if x["video"] and not NOT_ADULT.search(x["dom"]) and x["dom"] not in skip
                and not safety.blocked(x["title"] + " " + x["url"])]
        state.update(stage="importing", total=len(todo))
        added = updated = 0
        nid = int(db.next_id()[1:])
        c = db.conn()
        with db._lock:
            for x in todo:
                k = db.url_key(x["url"])
                if k in lib:
                    v = lib[k]
                    c.execute("UPDATE videos SET seen_count=MAX(COALESCE(seen_count,0),?), seen_first=COALESCE(MIN(seen_first,?),?,seen_first), "
                              "seen_last=COALESCE(MAX(seen_last,?),?,seen_last) WHERE id=?",
                              (x["seen"], x["first"], x["first"], x["last"], x["last"], v["id"]))
                    updated += 1
                else:
                    vid = f"V{nid:03d}"
                    nid += 1
                    c.execute("""INSERT INTO videos(id,title,category,tags,site,url,url_key,status,custom,created_at,updated_at,
                                 inbox,seen_count,seen_first,seen_last,site_unsure,source,cat_auto)
                                 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)""",
                              (vid, _clean_title(x["title"], x["url"]), "Other", "[]", db.site_of(x["url"]), x["url"], k, "new", "{}",
                               db.now(), db.now(), batch, x["seen"], x["first"], x["last"], 0 if x["adult"] else 1, "opera"))
                    c.execute("INSERT INTO events(video_id,kind,data,at) VALUES(?,?,?,?)",
                              (vid, "found", json.dumps({"source": "opera", "bookmark": x["bm"] > 0, "visits": x["visits"]}), db.now()))
                    lib[k] = {"id": vid}
                    added += 1
                state["done"] += 1
            c.commit()
        state["result"] = {"added": added, "updated": updated, "batch": batch}
        import meta
        meta.kick()
    except Exception as e:  # noqa: BLE001
        state["error"] = str(e)[:300]
    state.update(running=False, stage=None)


# ---------------- Inbox screen ----------------
SORTS = {"seen": "seen_count DESC, seen_last DESC", "newest": "COALESCE(seen_last, created_at) DESC",
         "oldest": "COALESCE(seen_first, '9999') ASC", "title": "title COLLATE NOCASE"}
SLIM = ("id, title, site, url, duration, remote_thumb, thumb, status, link_status, seen_count, seen_first, seen_last, "
        "site_unsure, performers, tags, inbox, meta_at")


def _where(f):
    w, a = ["inbox IS NOT NULL", "blocked=0"], []
    if f.get("site"):
        w.append("site=?")
        a.append(f["site"])
    if f.get("min_seen"):
        w.append("seen_count>=?")
        a.append(int(f["min_seen"]))
    if f.get("q"):
        w.append("(title LIKE ? OR performers LIKE ? OR tags LIKE ? OR id LIKE ?)")
        a += [f"%{f['q']}%"] * 4
    if f.get("unsure"):
        w.append("site_unsure=1")
    if f.get("cat"):
        w.append("id IN (SELECT video_id FROM video_cats WHERE cat=? AND src!='no')")
        a.append(f["cat"])
    if f.get("dead") == "hide":
        w.append("COALESCE(link_status,'ok')!='dead'")
    elif f.get("dead") == "only":
        w.append("link_status='dead'")
    return " AND ".join(w), a


def listing(f, scores):
    w, a = _where(f)
    sort = f.get("sort") or "seen"
    if sort == "match":
        rows = [dict(r) for r in db.q(f"SELECT {SLIM} FROM videos WHERE {w}", tuple(a))]
        rows.sort(key=lambda r: ((scores.get(r["id"]) or {}).get("m") or 0, r["seen_count"] or 0), reverse=True)
        total = len(rows)
        rows = rows[int(f.get("offset", 0)): int(f.get("offset", 0)) + int(f.get("limit", 60))]
    else:
        total = db.q(f"SELECT COUNT(*) FROM videos WHERE {w}", tuple(a), one=True)[0]
        rows = [dict(r) for r in db.q(f"SELECT {SLIM} FROM videos WHERE {w} ORDER BY {SORTS.get(sort, SORTS['seen'])} LIMIT ? OFFSET ?",
                                       tuple(a) + (int(f.get("limit", 60)), int(f.get("offset", 0))))]
    try:
        import categories
        cm = categories.cats_map([r["id"] for r in rows])
    except Exception:  # noqa: BLE001
        cm = {}
    for r in rows:
        r["tags"] = json.loads(r["tags"] or "[]")
        r["m"] = (scores.get(r["id"]) or {}).get("m")
        r["cats"] = cm.get(r["id"], [])
    return {"total": total, "items": rows}


def stats():
    one = lambda s, a=(): db.q(s, a, one=True)[0]
    return {"total": one("SELECT COUNT(*) FROM videos WHERE inbox IS NOT NULL"),
            "details": one("SELECT COUNT(*) FROM videos WHERE inbox IS NOT NULL AND meta_at IS NOT NULL"),
            "dead": one("SELECT COUNT(*) FROM videos WHERE inbox IS NOT NULL AND link_status='dead'"),
            "unsure": one("SELECT COUNT(*) FROM videos WHERE inbox IS NOT NULL AND site_unsure=1"),
            "repeats": one("SELECT COUNT(*) FROM videos WHERE inbox IS NOT NULL AND seen_count>=2"),
            "sites": [dict(r) for r in db.q("SELECT site, COUNT(*) n, SUM(site_unsure) unsure FROM videos WHERE inbox IS NOT NULL "
                                            "GROUP BY site ORDER BY n DESC")],
            "import": state}


def cat_tiles():
    rows = db.q("""SELECT cat, id, remote_thumb, thumb, n FROM (
                     SELECT vc.cat, v.id, v.remote_thumb, v.thumb, COUNT(*) OVER (PARTITION BY vc.cat) n,
                            ROW_NUMBER() OVER (PARTITION BY vc.cat ORDER BY (v.remote_thumb IS NOT NULL OR v.thumb=1) DESC, v.seen_count DESC, v.id) rn
                     FROM video_cats vc JOIN videos v ON v.id=vc.video_id
                     WHERE vc.src!='no' AND v.inbox IS NOT NULL AND v.blocked=0 AND (v.link_status IS NULL OR v.link_status<>'dead'))
                   WHERE rn<=4""")
    out = {}
    for r in rows:
        t = out.setdefault(r["cat"], {"cat": r["cat"], "n": r["n"], "pics": []})
        t["pics"].append({"id": r["id"], "remote_thumb": r["remote_thumb"], "thumb": r["thumb"]})
    return sorted(out.values(), key=lambda t: -t["n"])


def act(ids, action, f=None):
    """keep → Library (status new) · watchlist → Library + watchlist · reject → Library as 'not for me' (so it's never re-imported)."""
    if f is not None and not ids:
        w, a = _where(f)
        ids = [r["id"] for r in db.q(f"SELECT id FROM videos WHERE {w}", tuple(a))]
    status = {"keep": "new", "watchlist": "new", "later": "new", "reject": "rejected"}[action]
    mark = {"watchlist": ", wl_at=?", "later": ", later_at=?"}.get(action, "")
    with db._lock:
        c = db.conn()
        for vid in ids:
            c.execute(f"UPDATE videos SET inbox=NULL, status=?, updated_at=?{mark} WHERE id=? AND inbox IS NOT NULL",
                      (status, db.now(), *([db.now()] if mark else []), vid))
            c.execute("INSERT INTO events(video_id,kind,data,at) VALUES(?,?,?,?)",
                      (vid, {"keep": "inbox_kept", "watchlist": "watchlist", "later": "later", "reject": "rejected"}[action], json.dumps({"from": "inbox"}), db.now()))
        c.commit()
    return {"moved": len(ids)}
