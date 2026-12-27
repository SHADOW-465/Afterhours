"""Phase 4: discovery. Visits the pages of videos you loved (slowly, in the background), reads the
"related videos" on them, and feeds those into the Finds pool. A find becomes strong when 2+ loved pages
point to it; the New finds shelf shows strong ones ranked by your themes. Nothing is added without your OK.
"""
import html
import json
import re
import threading
import time
import urllib.request
from datetime import datetime, timedelta
from urllib.parse import urljoin, urlsplit

import db
import finds
import meta
import safety
import trail

state = {"running": False, "done": 0, "total": 0, "current": None, "found": 0, "at": None}
_wake = threading.Event()
IMG = re.compile(r"\.(jpe?g|png|webp|gif)(\?|$)", re.I)
JSON_ITEM = re.compile(r'\{"id":\d+,[^{}]*?"pageURL":"[^"]+"[^{}]*?\}')
A_BLOCK = re.compile(r'<a\b([^>]*?)href="([^"]+)"([^>]*)>(.*?)</a>', re.S | re.I)


def settings():
    return {"enabled": db.setting("discover_enabled") != "0", "min_rating": int(db.setting("discover_min") or 4),
            "per_day": int(db.setting("discover_per_day") or 40), "refresh_days": int(db.setting("discover_refresh") or 21)}


def _attr(s, name):
    m = re.search(name + r'="([^"]*)"', s, re.I)
    return html.unescape(m.group(1)).strip() if m else None


def related(url):
    """[{url, title, thumb, duration}] from one video page."""
    page = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": meta.UA}), timeout=25).read().decode("utf-8", "ignore")
    host = urlsplit(url).netloc
    me = db.url_key(url)
    out = {}
    for m in JSON_ITEM.finditer(page):  # xHamster-style page data
        try:
            it = json.loads(m.group(0))
        except ValueError:
            continue
        u = it.get("pageURL")
        if u and db.url_key(u) != me:
            out[db.url_key(u)] = {"url": u, "title": it.get("title"), "thumb": it.get("thumbURL"), "duration": it.get("duration")}
    for m in A_BLOCK.finditer(page):  # generic: links to video pages with an image inside
        h = urljoin(url, html.unescape(m.group(2)))
        if urlsplit(h).netloc != host or IMG.search(h) or "/creators/" in h or not trail.is_video_url(h):
            continue
        k = db.url_key(h)
        if k == me or k in out:
            continue
        inner = m.group(4)[:4000]
        img = re.search(r"<img\b[^>]*>", inner, re.I)
        title = _attr(m.group(1) + m.group(3), "title") or (img and _attr(img.group(0), "alt")) or re.sub(r"<[^>]+>|\s+", " ", inner).strip()[:200]
        thumb = img and (_attr(img.group(0), "data-src") or _attr(img.group(0), "data-original") or _attr(img.group(0), "src"))
        if thumb and thumb.startswith("data:"):
            thumb = None
        if not title or len(title) < 4:
            continue
        out[k] = {"url": h, "title": title, "thumb": urljoin(url, thumb) if thumb else None, "duration": None}
    return [r for r in out.values() if not safety.blocked(r.get("title") or "")]


def sources_due():
    s = settings()
    cut = (datetime.now() - timedelta(days=s["refresh_days"])).isoformat(sep=" ", timespec="seconds")
    rows = db.q("""SELECT id, url, rating, favorite, discovered_at FROM videos
                   WHERE url LIKE 'http%' AND blocked=0 AND status!='rejected' AND COALESCE(link_status,'ok')!='dead'
                   AND (rating>=? OR favorite=1) AND (discovered_at IS NULL OR discovered_at < ?)
                   ORDER BY favorite DESC, rating DESC, discovered_at""", (s["min_rating"], cut))
    return [dict(r) for r in rows]


def init():
    if "discovered_at" not in {r[1] for r in db.q("PRAGMA table_info(videos)")}:
        db.x("ALTER TABLE videos ADD COLUMN discovered_at TEXT")


def run_once(limit=None):
    s = settings()
    today = datetime.now().strftime("%Y-%m-%d")
    used = int(db.setting(f"discover_count_{today}") or 0)
    todo = sources_due()[: max(0, (limit or s["per_day"]) - used)]
    state.update(running=True, done=0, total=len(todo), found=0)
    for v in todo:
        state["current"] = v["id"]
        try:
            rel = related(meta.mirror(v["url"]))
            state["found"] += finds.record(v["url"], rel)
        except Exception as e:  # noqa: BLE001
            print("discover", v["id"], e, flush=True)
        db.x("UPDATE videos SET discovered_at=? WHERE id=?", (db.now(), v["id"]))
        used += 1
        db.set_setting(f"discover_count_{today}", str(used))
        state["done"] += 1
        time.sleep(3)
    state.update(running=False, current=None, at=db.now())


def worker():
    time.sleep(90)  # let the app settle first
    while True:
        if settings()["enabled"]:
            try:
                run_once()
            except Exception as e:  # noqa: BLE001
                print("discover failed", e, flush=True)
        _wake.wait(3 * 3600)
        _wake.clear()


def kick():
    _wake.set()


def start():
    init()
    threading.Thread(target=worker, daemon=True).start()


def _pool():
    """Every pool candidate seen under at least one page (finds.listing('suggested') needs 2)."""
    lib = {r["url_key"] for r in db.q("SELECT url_key FROM videos")}
    rows = [dict(r) for r in db.q("SELECT * FROM candidates WHERE status='pool'") if r["key"] not in lib]
    src = finds._sources([r["key"] for r in rows])
    for r in rows:
        r["sources"] = src.get(r["key"], [])
        r["score"], r["good_sources"], r["strong"] = finds._score(r["sources"])
        r["seen_under"] = len(r["sources"])
    return rows


def shelf(limit=40):
    """Strong finds ranked by theme match, then by how many loved pages point to them."""
    import taste
    rows, seen = [], set()
    favs = {r["id"] for r in db.q("SELECT id FROM videos WHERE favorite=1")}
    for r in _pool():
        r["match"], r["match_themes"] = taste.score_text(r.get("title") or "")
        r["loved_sources"] = [x["id"] for x in r["sources"] if x["rating"] >= 4 and x["id"]]
        top = [x for x in r["sources"] if x["id"] and (x["rating"] >= 5 or x["id"] in favs)]
        if r["strong"] or r["good_sources"] >= 2:
            r["reason"] = f"{r['good_sources']} videos you loved point here"
        elif top and (r["match"] or 0) >= 72 and not any(x["weight"] < 0 for x in r["sources"]):
            r["reason"] = f"Under your {'♥' if top[0]['id'] in favs else '5★'} {top[0]['id']} + {len(r['match_themes'])} of your themes"
        else:
            continue
        t = re.sub(r"[^a-z0-9]+", " ", (r.get("title") or "").lower()).strip()[:60]
        if t and t in seen:  # same video re-uploaded under another link
            continue
        seen.add(t)
        rows.append(r)
    rows.sort(key=lambda r: ((r["match"] or 50) + 6 * r["good_sources"], r["score"]), reverse=True)
    return rows[:limit]
