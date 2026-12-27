"""Trail: which video led to which.

Sources
- chrome: rebuilt from Chrome Profile 5's own history (visits.opener_visit / from_visit), ~90 days back.
- app:    recorded live by the in-app browser (new tab from a page, or clicking through in the same tab).
Also imports how long you stayed on each video page in Chrome (visit_duration), a free taste signal.
"""
import os
import re
import shutil
import sqlite3
import tempfile
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path

import db

VID_PATH = re.compile(r"/(videos?|watch|v|movies?)[/.]|/video[\w.-]*/|^/\d{5,}/?$|view_video\.php", re.I)
SKIP = re.compile(r"/(search|tags?|categories|channels|pornstars|users?|login|signup)(/|$)|[?&](k|q|search)=", re.I)


def is_video_url(url):
    from urllib.parse import urlsplit
    try:
        p = urlsplit(url)
    except ValueError:
        return False
    return p.scheme.startswith("http") and bool(VID_PATH.search(p.path + ("?" + p.query if p.query else ""))) \
        and not SKIP.search(p.path + "?" + p.query)


def init():
    db.conn().executescript("""
    CREATE TABLE IF NOT EXISTS trail(
      from_key TEXT, to_key TEXT, from_url TEXT, to_url TEXT, at TEXT, source TEXT,
      PRIMARY KEY(from_key, to_key, at)
    );
    CREATE INDEX IF NOT EXISTS trail_from ON trail(from_key);
    CREATE INDEX IF NOT EXISTS trail_to ON trail(to_key);
    """)
    cols = {r[1] for r in db.q("PRAGMA table_info(visits)")}
    for c, t in [("dwell", "REAL"), ("source", "TEXT")]:
        if c not in cols:
            db.x(f"ALTER TABLE visits ADD COLUMN {c} {t}")


def record(from_url, to_url, source="app"):
    if not (from_url and to_url and is_video_url(from_url) and is_video_url(to_url)):
        return False
    a, b = db.url_key(from_url), db.url_key(to_url)
    if a == b:
        return False
    db.x("INSERT OR IGNORE INTO trail VALUES(?,?,?,?,?,?)", (a, b, from_url, to_url, db.now(), source))
    return True


def _chrome_time(us):
    return (datetime(1601, 1, 1) + timedelta(microseconds=us)).strftime("%Y-%m-%d %H:%M:%S")


def chrome_history_path():
    prof = db.setting("chrome_profile") or "Profile 5"
    return Path(os.environ.get("LOCALAPPDATA", "")) / "Google" / "Chrome" / "User Data" / prof / "History"


def sync_chrome():
    """Import trail edges + time-on-page from Chrome. Returns new video pages not in the library."""
    src = chrome_history_path()
    if not src.exists():
        raise FileNotFoundError(f"Chrome history not found at {src}")
    tmp = Path(tempfile.mkdtemp()) / "History"
    shutil.copy2(src, tmp)  # Chrome keeps the file open; a copy is readable
    c = sqlite3.connect(tmp)
    c.row_factory = sqlite3.Row
    rows = c.execute("""SELECT v.id, v.visit_time, v.from_visit, v.opener_visit, v.visit_duration, u.url, u.title
                        FROM visits v JOIN urls u ON u.id = v.url""").fetchall()
    c.close()
    shutil.rmtree(tmp.parent, ignore_errors=True)
    by_id = {r["id"]: r for r in rows}
    lib = {r["url_key"]: r["id"] for r in db.q("SELECT id,url_key FROM videos")}
    have_visits = {(r["url_key"], (r["at"] or "")[:16]) for r in db.q("SELECT url_key, at FROM visits")}
    edges = visits_added = 0
    unseen = defaultdict(lambda: {"dwell": 0.0, "visits": 0, "title": None, "last": None})
    for r in rows:
        url = r["url"]
        if not is_video_url(url):
            continue
        key, at = db.url_key(url), _chrome_time(r["visit_time"])
        dwell = (r["visit_duration"] or 0) / 1e6
        if (key, at[:16]) not in have_visits:
            db.x("INSERT INTO visits(url,title,video_id,at,url_key,dwell,source) VALUES(?,?,?,?,?,?,?)",
                 (url, r["title"], lib.get(key), at, key, dwell, "chrome"))
            have_visits.add((key, at[:16]))
            visits_added += 1
        parent = by_id.get(r["opener_visit"] or 0) or by_id.get(r["from_visit"] or 0)
        if parent and is_video_url(parent["url"]):
            pk = db.url_key(parent["url"])
            if pk != key:
                db.x("INSERT OR IGNORE INTO trail VALUES(?,?,?,?,?,?)", (pk, key, parent["url"], url, at, "chrome"))
                edges += db.q("SELECT changes()", one=True)[0]
        if key not in lib:
            u = unseen[url]
            u["dwell"] += dwell
            u["visits"] += 1
            u["title"] = r["title"] or u["title"]
            u["last"] = at
    db.set_setting("chrome_synced_at", db.now())
    # One entry per video (mirror domains collapse to one key); longest-watched first.
    best = {}
    for url, u in unseen.items():
        k = db.url_key(url)
        if k not in best or u["dwell"] > best[k]["dwell"]:
            best[k] = {"url": url, **u}
    # Chrome counts a tab left open as time on page, so cap each visit's weight at 30 min.
    for u in best.values():
        u["dwell"] = min(u["dwell"], 1800 * u["visits"])
    new = sorted(best.values(), key=lambda u: (u["visits"], u["dwell"]), reverse=True)
    return {"edges_added": edges, "visits_added": visits_added, "not_in_library": new}


def _label(key, url=None):
    v = db.q("SELECT id,title,rating,status,url FROM videos WHERE url_key=?", (key,), one=True)
    if v:
        return {"key": key, "id": v["id"], "title": v["title"], "rating": v["rating"], "status": v["status"], "url": v["url"]}
    t = db.q("SELECT title,url FROM visits WHERE url_key=? AND title IS NOT NULL ORDER BY id DESC LIMIT 1", (key,), one=True)
    return {"key": key, "id": None, "title": (t["title"] if t else None), "url": url or (t["url"] if t else None)}


def neighbours(vid):
    v = db.q("SELECT url_key FROM videos WHERE id=?", (vid,), one=True)
    if not v:
        return {"from": [], "to": []}
    k = v["url_key"]
    came = db.q("SELECT from_key k, from_url u, COUNT(*) n, MAX(at) at FROM trail WHERE to_key=? GROUP BY from_key ORDER BY at DESC", (k,))
    led = db.q("SELECT to_key k, to_url u, COUNT(*) n, MAX(at) at FROM trail WHERE from_key=? GROUP BY to_key ORDER BY at DESC", (k,))
    return {"from": [{**_label(r["k"], r["u"]), "times": r["n"], "at": r["at"]} for r in came],
            "to": [{**_label(r["k"], r["u"]), "times": r["n"], "at": r["at"]} for r in led]}


def best_starts(limit=12, depth=3):
    """Videos whose trails (up to `depth` steps) led to the most keepers (rated 4★+)."""
    edges = defaultdict(set)
    for r in db.q("SELECT from_key, to_key FROM trail"):
        edges[r["from_key"]].add(r["to_key"])
    good = {r["url_key"]: r["rating"] for r in db.q("SELECT url_key, rating FROM videos WHERE rating >= 4")}
    out = []
    for start in edges:
        seen, frontier = {start}, {start}
        for _ in range(depth):
            frontier = {n for f in frontier for n in edges.get(f, ())} - seen
            seen |= frontier
        reached = seen - {start}
        keepers = [k for k in reached if k in good]
        if keepers:
            out.append({**_label(start), "reached": len(reached), "keepers": len(keepers),
                        "keeper_ids": [db.q("SELECT id FROM videos WHERE url_key=?", (k,), one=True)["id"] for k in keepers][:8]})
    out.sort(key=lambda x: (x["keepers"], x["keepers"] / max(1, x["reached"])), reverse=True)
    return out[:limit]


def stats():
    one = lambda s: db.q(s, one=True)[0]
    return {"edges": one("SELECT COUNT(*) FROM trail"), "from_chrome": one("SELECT COUNT(*) FROM trail WHERE source='chrome'"),
            "from_app": one("SELECT COUNT(*) FROM trail WHERE source='app'"), "synced_at": db.setting("chrome_synced_at")}
