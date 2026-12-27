"""Watch the Windows Downloads folder for videos you saved by hand in a browser.

Nothing happens on its own: each new video shows in the Downloads tray as "New video found", with a guess of
which library/Inbox link it came from (title + length). "Add to library" moves the file into the Afterhours
folder and attaches it to that link (or makes a new entry). "Not a video for the library" hides it.
"""
import difflib
import re
import shutil
import threading
import time
from pathlib import Path

import db
import media
import meta
import orphans
from importer import VIDEO_EXT
from safety import blocked

state = {"items": [], "checked": None, "error": None}
_sizes = {}  # path -> size seen last scan (a file still growing is still downloading)
_wake = threading.Event()
PARTIAL = (".crdownload", ".part", ".tmp", ".download", ".opdownload")


def init():
    with db._lock:
        c = db.conn()
        c.execute("""CREATE TABLE IF NOT EXISTS dlwatch(path TEXT PRIMARY KEY, size INTEGER, state TEXT, video_id TEXT, at TEXT)""")
        c.commit()
    if not db.setting("dlwatch_since"):  # first run: look back a week, not at years of old downloads
        db.set_setting("dlwatch_since", str(int(time.time()) - 7 * 86400))


def folder():
    return Path(db.setting("dlwatch_dir") or (Path.home() / "Downloads"))


def enabled():
    return (db.setting("dlwatch_on") or "1") == "1"


def _known_paths():
    return {(r["file_path"] or "").lower() for r in db.q("SELECT file_path FROM videos WHERE file_path IS NOT NULL")}


def _guess(title, dur):
    """Best library/Inbox link without a file whose title matches (and length, when both are known)."""
    key = orphans.N(title)
    if len(key) < 8:
        return None
    best = None
    for r in db.q("SELECT id, title, url, site, duration, inbox FROM videos WHERE file_path IS NULL AND blocked=0 AND url IS NOT NULL"):
        t = orphans.N(r["title"])
        if not t or t == orphans.N(r["url"]):
            continue
        if key[:30] not in t and t[:30] not in key:
            sim = difflib.SequenceMatcher(None, key[:80], t[:80]).ratio()
            if sim < 0.72:
                continue
        else:
            sim = 0.95
        length_ok = bool(dur and r["duration"] and abs(dur - r["duration"]) <= 4)
        if dur and r["duration"] and not length_ok:
            continue  # same title, different length: probably another part
        score = sim + (0.5 if length_ok else 0)
        if not best or score > best[0]:
            best = (score, {"id": r["id"], "title": r["title"], "url": r["url"], "site": r["site"], "inbox": r["inbox"] is not None, "sure": length_ok})
    return best[1] if best else None


def scan():
    if not enabled():
        state.update(items=[], checked=db.now()); return
    d = folder()
    if not d.exists():
        state.update(items=[], checked=db.now(), error=f"{d} doesn't exist"); return
    since = int(db.setting("dlwatch_since") or 0)
    known = _known_paths()
    seen = {r["path"]: dict(r) for r in db.q("SELECT * FROM dlwatch")}
    out = []
    try:
        entries = list(d.iterdir())
    except OSError as e:
        state.update(items=[], checked=db.now(), error=str(e)[:200]); return
    for f in entries:
        try:
            if not f.is_file() or f.suffix.lower() not in VIDEO_EXT or f.name.lower().endswith(PARTIAL):
                continue
            st = f.stat()
        except OSError:
            continue
        p = str(f)
        if st.st_mtime < since or p.lower() in known or st.st_size < 1_000_000:
            continue
        if seen.get(p, {}).get("state") in ("dismissed", "added"):
            continue
        if _sizes.get(p) != st.st_size:  # still being written: wait for the next scan
            _sizes[p] = st.st_size
            continue
        prev = seen.get(p)
        if not prev or prev.get("size") != st.st_size:
            title, site, stars = orphans.title_from_file(f.name)
            info = media.probe(p) or {}
            g = _guess(title, info.get("duration"))
            db.x("INSERT OR REPLACE INTO dlwatch(path,size,state,video_id,at) VALUES(?,?,?,?,?)", (p, st.st_size, "new", g["id"] if g else None, db.now()))
            prev = {"guess": g, "title": title, "duration": info.get("duration"), "height": info.get("height")}
            _cache[p] = prev
        c = _cache.get(p) or {}
        if not c:
            title, _, _ = orphans.title_from_file(f.name)
            info = media.probe(p) or {}
            c = _cache[p] = {"guess": _guess(title, info.get("duration")), "title": title, "duration": info.get("duration"), "height": info.get("height")}
        out.append({"path": p, "name": f.name, "size": st.st_size, "mtime": int(st.st_mtime), **c})
    out.sort(key=lambda x: -x["mtime"])
    state.update(items=out, checked=db.now(), error=None)


_cache = {}


def add(path, video_id=None):
    """Move the file into the Afterhours folder and attach it to video_id (or a new entry)."""
    src = Path(path)
    if not src.exists():
        raise FileNotFoundError("The file isn't there any more")
    dest_dir = Path(db.setting("download_dir"))
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / src.name
    n = 1
    while dest.exists():
        dest = dest_dir / f"{src.stem} ({n}){src.suffix}"; n += 1
    shutil.move(str(src), str(dest))
    info = media.probe(str(dest)) or {}
    if video_id:
        v = db.get_video(video_id)
        if not v:
            raise KeyError(video_id)
        db.x("""UPDATE videos SET file_path=?, file_name=?, size=?, duration=COALESCE(duration,?), width=?, height=?, bitrate=?, thumb=0, sprite=0,
                inbox=NULL, status=CASE WHEN status='rejected' THEN 'new' ELSE status END, updated_at=? WHERE id=?""",
             (str(dest), dest.name, dest.stat().st_size, info.get("duration"), info.get("width"), info.get("height"), info.get("bitrate"), db.now(), video_id))
        db.log(video_id, "downloaded", {"file": str(dest), "how": "your Downloads folder"})
        vid = video_id
    else:
        title, site, stars = orphans.title_from_file(src.name)
        vid = db.next_id()
        db.x("""INSERT INTO videos(id,title,category,tags,performers,site,status,duration,width,height,bitrate,size,file_path,file_name,blocked,cat_auto,custom,created_at,updated_at)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
             (vid, title[:300], "Other", "[]", stars, site or "Unknown", "new", info.get("duration"), info.get("width"), info.get("height"),
              info.get("bitrate"), dest.stat().st_size, str(dest), dest.name, 1 if blocked(title, src.name) else 0, 1, "{}", db.now(), db.now()))
        db.log(vid, "found", {"source": "disk", "how": "your Downloads folder"})
    db.x("UPDATE dlwatch SET state='added', video_id=? WHERE path=?", (vid, path))
    state["items"] = [x for x in state["items"] if x["path"] != path]
    media.kick()
    meta.kick()
    return db.get_video(vid)


def dismiss(path):
    db.x("INSERT OR REPLACE INTO dlwatch(path,size,state,video_id,at) VALUES(?,?,?,?,?)", (path, 0, "dismissed", None, db.now()))
    state["items"] = [x for x in state["items"] if x["path"] != path]


def kick():
    _wake.set()


def _loop():
    while True:
        try:
            scan()
        except Exception as e:  # noqa: BLE001
            state["error"] = str(e)[:200]
        _wake.wait(20)
        _wake.clear()


def start():
    threading.Thread(target=_loop, daemon=True, name="dlwatch").start()
