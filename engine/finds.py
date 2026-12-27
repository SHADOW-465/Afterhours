"""Basket + suggestion pool ("finds").

How the pool works
- On every video page the app records the related/suggested videos shown under it
  (an edge: candidate -> source page).
- A candidate's strength is computed at read time from the *current* ratings of the
  source videos, so rating a video later instantly re-scores everything it suggested.
- Weak candidates are deleted after `pool_days` (default 7). Strong ones, basket items
  and dismissed markers are kept.
"""
import json
from datetime import datetime, timedelta

import db

SCHEMA = """
CREATE TABLE IF NOT EXISTS candidates(
  key TEXT PRIMARY KEY, url TEXT, title TEXT, thumb TEXT, duration REAL, site TEXT,
  status TEXT DEFAULT 'pool', first_seen TEXT, last_seen TEXT, basket_at TEXT
);
CREATE TABLE IF NOT EXISTS suggestions(
  cand_key TEXT, source_key TEXT, at TEXT, PRIMARY KEY(cand_key, source_key)
);
CREATE INDEX IF NOT EXISTS sugg_src ON suggestions(source_key);
"""

# Weight of one suggestion, by what you thought of the video it appeared under.
def source_weight(rating, status):
    if status == "rejected":
        return -2.0
    if rating:
        return {5: 3.0, 4: 2.0, 3: 0.5, 2: -0.5, 1: -1.0}[rating]
    if status == "kept":
        return 1.0
    if status == "watchlist":
        return 0.5
    if status in ("new", "later"):
        return 0.25
    return 0.1  # page you visited but never saved

STRONG_SCORE = 4.0
STRONG_GOOD_SOURCES = 2  # sources rated 4 stars or more


def init():
    db.conn().executescript(SCHEMA)
    cols = [r[1] for r in db.q("PRAGMA table_info(visits)")]
    if "url_key" not in cols:
        db.x("ALTER TABLE visits ADD COLUMN url_key TEXT")
        for r in db.q("SELECT id,url FROM visits"):
            db.x("UPDATE visits SET url_key=? WHERE id=?", (db.url_key(r["url"]), r["id"]))
    db.x("CREATE INDEX IF NOT EXISTS visits_key ON visits(url_key)")
    if db.setting("pool_days") is None:
        db.set_setting("pool_days", "7")


def seed_visits_from_chrome(path):
    """One-time: import visited video pages from the Chrome history export."""
    if db.setting("chrome_visits_seeded") == "1":
        return 0
    from openpyxl import load_workbook
    n = 0
    try:
        ws = load_workbook(path, read_only=True)["Porn"]
    except Exception:
        return 0
    for r in list(ws.iter_rows(values_only=True))[1:]:
        at, _times, title, _site, url = (list(r) + [None] * 5)[:5]
        if not url or "/search" in url.lower():
            continue
        db.x("INSERT INTO visits(url,title,video_id,at,url_key) VALUES(?,?,?,?,?)",
             (url, title, None, str(at or "")[:16] or db.now(), db.url_key(url)))
        n += 1
    db.set_setting("chrome_visits_seeded", "1")
    return n


def record(source_url, related):
    """Store suggestions seen under one video page."""
    src = db.url_key(source_url)
    now = db.now()
    lib = {r["url_key"] for r in db.q("SELECT url_key FROM videos")}
    n = 0
    for item in related[:80]:
        key = db.url_key(item.get("url"))
        if not key or key == src or key in lib:
            continue
        db.x("""INSERT INTO candidates(key,url,title,thumb,duration,site,status,first_seen,last_seen)
                VALUES(?,?,?,?,?,?,?,?,?)
                ON CONFLICT(key) DO UPDATE SET last_seen=excluded.last_seen,
                  title=COALESCE(candidates.title, excluded.title),
                  thumb=COALESCE(excluded.thumb, candidates.thumb),
                  duration=COALESCE(candidates.duration, excluded.duration)""",
             (key, item["url"], (item.get("title") or "")[:300] or None, item.get("thumb"),
              item.get("duration"), db.site_of(item["url"]), "pool", now, now))
        db.x("INSERT OR IGNORE INTO suggestions VALUES(?,?,?)", (key, src, now))
        n += 1
    return n


def _sources(keys):
    """cand_key -> list of {key,id,title,rating,status,weight} for its source pages."""
    if not keys:
        return {}
    out = {k: [] for k in keys}
    marks = ",".join("?" * len(keys))
    rows = db.q(f"""SELECT s.cand_key, s.source_key, v.id, v.title, v.rating, v.status
                    FROM suggestions s LEFT JOIN videos v ON v.url_key = s.source_key
                    WHERE s.cand_key IN ({marks})""", tuple(keys))
    for r in rows:
        out[r["cand_key"]].append({
            "key": r["source_key"], "id": r["id"], "title": r["title"], "rating": r["rating"] or 0,
            "status": r["status"], "weight": source_weight(r["rating"] or 0, r["status"]),
        })
    return out


def _score(sources):
    score = sum(s["weight"] for s in sources)
    good = sum(1 for s in sources if s["rating"] >= 4)
    return round(score, 2), good, score >= STRONG_SCORE and good >= STRONG_GOOD_SOURCES


def listing(kind):
    lib = {r["url_key"] for r in db.q("SELECT url_key FROM videos")}
    if kind == "basket":
        rows = db.q("SELECT * FROM candidates WHERE status='basket' ORDER BY basket_at")
    else:
        rows = db.q("""SELECT c.* FROM candidates c JOIN suggestions s ON s.cand_key=c.key
                       WHERE c.status='pool' GROUP BY c.key HAVING COUNT(*) >= 2""")
    rows = [dict(r) for r in rows if r["key"] not in lib]
    src = _sources([r["key"] for r in rows])
    for r in rows:
        r["sources"] = src.get(r["key"], [])
        r["score"], r["good_sources"], r["strong"] = _score(r["sources"])
        r["seen_under"] = len(r["sources"])
    if kind == "suggested":
        rows.sort(key=lambda r: (r["strong"], r["score"], r["seen_under"]), reverse=True)
    return rows


def pool_stats():
    one = lambda sql: db.q(sql, one=True)[0]
    return {
        "pool": one("SELECT COUNT(*) FROM candidates WHERE status='pool'"),
        "basket": one("SELECT COUNT(*) FROM candidates WHERE status='basket'"),
        "dismissed": one("SELECT COUNT(*) FROM candidates WHERE status='dismissed'"),
        "pages_read": one("SELECT COUNT(DISTINCT source_key) FROM suggestions"),
        "pool_days": int(db.setting("pool_days") or 7),
        "strong_rule": f"score ≥ {STRONG_SCORE:g} and suggested under ≥ {STRONG_GOOD_SOURCES} videos you rated 4★+",
    }


def add_basket(item):
    key = db.url_key(item["url"])
    now = db.now()
    db.x("""INSERT INTO candidates(key,url,title,thumb,duration,site,status,first_seen,last_seen,basket_at)
            VALUES(?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(key) DO UPDATE SET status='basket', basket_at=excluded.basket_at,
              title=COALESCE(candidates.title, excluded.title), thumb=COALESCE(candidates.thumb, excluded.thumb),
              duration=COALESCE(candidates.duration, excluded.duration)""",
         (key, item["url"], (item.get("title") or "")[:300] or None, item.get("thumb"), item.get("duration"),
          db.site_of(item["url"]), "basket", now, now, now))
    return key


def set_status(key, status):
    db.x("UPDATE candidates SET status=? WHERE key=?", (status, key))


def prune(force=False):
    """Delete weak pool entries older than pool_days (or all weak ones if force)."""
    days = int(db.setting("pool_days") or 7)
    cutoff = (datetime.now() - timedelta(days=0 if force else days)).strftime("%Y-%m-%d %H:%M:%S")
    old = [r["key"] for r in db.q("SELECT key FROM candidates WHERE status='pool' AND last_seen <= ?", (cutoff,))]
    src = _sources(old)
    drop = [k for k in old if not _score(src.get(k, []))[2]]
    for k in drop:
        db.x("DELETE FROM suggestions WHERE cand_key=?", (k,))
        db.x("DELETE FROM candidates WHERE key=?", (k,))
    # Dismissed markers only need to live long enough to stop the same video resurfacing.
    db.x("DELETE FROM candidates WHERE status='dismissed' AND last_seen <= ?",
         ((datetime.now() - timedelta(days=90)).strftime("%Y-%m-%d %H:%M:%S"),))
    return len(drop)


def link_status(keys):
    """Extra badge info for links not in the library: basket, strong suggestion, last visit."""
    if not keys:
        return {}
    keys = list(keys)
    marks = ",".join("?" * len(keys))
    out = {}
    for r in db.q(f"SELECT key,status FROM candidates WHERE key IN ({marks})", tuple(keys)):
        out.setdefault(r["key"], {})["cand"] = r["status"]
    src = _sources([k for k, v in out.items() if v.get("cand") == "pool"])
    for k, s in src.items():
        score, good, strong = _score(s)
        if strong:
            out[k]["strong"] = len(s)
    for r in db.q(f"SELECT url_key, MAX(at) at FROM visits WHERE url_key IN ({marks}) GROUP BY url_key", tuple(keys)):
        out.setdefault(r["url_key"], {})["visited"] = r["at"]
    return out
