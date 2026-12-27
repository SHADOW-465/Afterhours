"""SQLite storage for the library. One file: data/library.db."""
import json
import os
import re
import shutil
import sqlite3
import threading
from datetime import datetime, date
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ.get("AH_DATA") or ROOT / "data")  # installed app: set by the shell
DB_PATH = DATA / "library.db"
MEDIA = DATA / "media"
BACKUPS = DATA / "backups"

_lock = threading.RLock()
_conn = None

SCHEMA = """
CREATE TABLE IF NOT EXISTS videos(
  id TEXT PRIMARY KEY,
  title TEXT, short_title TEXT, category TEXT, tags TEXT DEFAULT '[]',
  performers TEXT, studio TEXT, site TEXT,
  url TEXT, url_key TEXT UNIQUE,
  duration REAL, width INTEGER, height INTEGER, bitrate INTEGER, size INTEGER,
  status TEXT DEFAULT 'new', rating INTEGER DEFAULT 0, note TEXT DEFAULT '',
  last_visit TEXT, times_opened INTEGER DEFAULT 0,
  file_path TEXT, file_name TEXT, thumb INTEGER DEFAULT 0, sprite INTEGER DEFAULT 0,
  remote_thumb TEXT, blocked INTEGER DEFAULT 0,
  custom TEXT DEFAULT '{}', created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY AUTOINCREMENT, video_id TEXT, kind TEXT, data TEXT, at TEXT
);
CREATE INDEX IF NOT EXISTS ev_vid ON events(video_id);
CREATE TABLE IF NOT EXISTS fields(
  key TEXT PRIMARY KEY, name TEXT, type TEXT, options TEXT DEFAULT '[]', position INTEGER
);
CREATE TABLE IF NOT EXISTS views(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, spec TEXT, position INTEGER
);
CREATE TABLE IF NOT EXISTS visits(
  id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT, title TEXT, video_id TEXT, at TEXT
);
CREATE TABLE IF NOT EXISTS downloads(
  id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT, video_id TEXT, status TEXT,
  progress REAL DEFAULT 0, speed TEXT, eta TEXT, file_path TEXT, error TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
"""

CORE_FIELDS = {"title", "short_title", "category", "tags", "performers", "studio", "site",
               "url", "status", "rating", "note", "favorite", "series", "part"}

DEFAULT_SETTINGS = {
    "scan_dirs": json.dumps([str(Path.home() / "Downloads"), "D:/New folder/New folder (2)"]),
    "download_dir": str(Path.home() / "Videos" / "Afterhours"),
    "vlc_path": "C:/Program Files/VideoLAN/VLC/vlc.exe",
    "chrome_path": "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "chrome_profile": "Profile 5",
}


def now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def conn():
    global _conn
    if _conn is None:
        DATA.mkdir(parents=True, exist_ok=True)  # new laptop: %LOCALAPPDATA%\Afterhours\data
        MEDIA.mkdir(exist_ok=True)
        _conn = sqlite3.connect(DB_PATH, check_same_thread=False)
        _conn.row_factory = sqlite3.Row
        _conn.execute("PRAGMA journal_mode=WAL")
        _conn.executescript(SCHEMA)
        for k, v in DEFAULT_SETTINGS.items():
            _conn.execute("INSERT OR IGNORE INTO settings VALUES(?,?)", (k, v))
        _conn.commit()
    return _conn


def q(sql, args=(), one=False):
    with _lock:
        cur = conn().execute(sql, args)
        rows = cur.fetchall()
        return (rows[0] if rows else None) if one else rows


def x(sql, args=()):
    with _lock:
        c = conn()
        cur = c.execute(sql, args)
        c.commit()
        return cur


def setting(key):
    r = q("SELECT value FROM settings WHERE key=?", (key,), one=True)
    return r["value"] if r else DEFAULT_SETTINGS.get(key)


def set_setting(key, value):
    x("INSERT OR REPLACE INTO settings VALUES(?,?)", (key, value))


def backup_daily(keep=14):
    """Copy the database once per day; keep the last `keep` copies."""
    BACKUPS.mkdir(parents=True, exist_ok=True)
    target = BACKUPS / f"library-{date.today().isoformat()}.db"
    if DB_PATH.exists() and not target.exists():
        with _lock:
            dst = sqlite3.connect(target)
            conn().backup(dst)
            dst.close()
    for old in sorted(BACKUPS.glob("library-*.db"))[:-keep]:
        old.unlink(missing_ok=True)


# ---------- URLs and sites ----------
SITE_PATTERNS = [
    (r"(^|\.)xhamster\d*\.|(^|\.)xhall\.|xhaccess\.", "xHamster"), (r"xmegadrive", "xMegaDrive"), (r"xvideos|xvv1deos", "xVideos"),
    (r"faphouse", "FaPHouse"), (r"redtube", "RedTube"), (r"eroprofile", "EroProfile"),
    (r"camstreams", "CamStreams"), (r"ok\.porn", "ok.porn"), (r"pornhub", "Pornhub"),
    (r"spankbang", "SpankBang"), (r"xnxx", "XNXX"), (r"eporner", "Eporner"),
]


def site_of(url):
    host = urlsplit(url if "//" in url else "https://" + url).netloc.lower()
    for pat, name in SITE_PATTERNS:
        if re.search(pat, host):
            return name
    return host.removeprefix("www.") or "unknown"


REDIRECT_PARAMS = ("url", "u", "to", "redirect", "target")
ID_PARAMS = ("v", "viewkey", "id", "vid")


def unwrap(url):
    """Follow redirect wrappers like /fh/out?url=%2Fvideos%2F... to the real link."""
    from urllib.parse import parse_qs, urljoin
    for _ in range(3):
        parts = urlsplit(url if "//" in url else "https://" + url)
        qs = parse_qs(parts.query)
        inner = next((qs[p][0] for p in REDIRECT_PARAMS if p in qs and qs[p][0].startswith(("/", "http"))), None)
        if not inner:
            return url
        url = urljoin(f"{parts.scheme}://{parts.netloc}/", inner)
    return url


def url_key(url):
    """Same video on mirror domains (xhamster46.desi vs xhamster.com) gets the same key."""
    if not url:
        return None
    from urllib.parse import parse_qs
    url = unwrap(url)
    parts = urlsplit(url if "//" in url else "https://" + url)
    path = parts.path.rstrip("/").lower()
    qs = parse_qs(parts.query)
    ident = next((f"?{p}={qs[p][0]}" for p in ID_PARAMS if p in qs), "")
    return f"{site_of(url).lower()}{path}{ident}"


# ---------- rows ----------
def row_to_dict(r):
    d = dict(r)
    d["tags"] = json.loads(d.get("tags") or "[]")
    d["custom"] = json.loads(d.get("custom") or "{}")
    d["local"] = bool(d.get("file_path"))
    return d


def next_id():
    r = q("SELECT id FROM videos ORDER BY CAST(SUBSTR(id,2) AS INTEGER) DESC LIMIT 1", one=True)
    n = int(r["id"][1:]) + 1 if r else 1
    return f"V{n:03d}"


SOURCES = {"excel import": "excel", "pasted": "pasted", "disk": "disk", "browser": "browser", "download": "download",
           "chrome": "chrome", "basket": "browser", "finds": "browser"}


def log(video_id, kind, data=None):
    x("INSERT INTO events(video_id,kind,data,at) VALUES(?,?,?,?)",
      (video_id, kind, json.dumps(data or {}), now()))
    if kind == "found" and video_id:
        # How the video got into the library, shown as the Source column.
        try:
            x("UPDATE videos SET source=COALESCE(source, ?) WHERE id=?",
              (SOURCES.get((data or {}).get("source"), (data or {}).get("source") or "other"), video_id))
        except sqlite3.OperationalError:
            pass


def get_video(vid):
    r = q("SELECT * FROM videos WHERE id=?", (vid,), one=True)
    if not r:
        return None
    d = row_to_dict(r)
    try:  # categories (several per video); 'no' = ones you refused
        rows = q("SELECT cat, src FROM video_cats WHERE video_id=? ORDER BY score DESC", (vid,))
        d["cats"] = [{"c": x["cat"], "src": x["src"]} for x in rows if x["src"] != "no"]
        d["cats_no"] = [x["cat"] for x in rows if x["src"] == "no"]
        d["folders"] = [x["folder_id"] for x in q("SELECT folder_id FROM folder_items WHERE video_id=? ORDER BY added_at", (vid,))]
    except sqlite3.OperationalError:
        pass
    return d


def set_field(vid, field, value, record=True):
    """Set a core field or custom.<key>. Records an undoable edit event."""
    v = get_video(vid)
    if not v:
        raise KeyError(vid)
    if field.startswith("custom."):
        key = field[7:]
        old = v["custom"].get(key)
        if value is None:
            v["custom"].pop(key, None)
        else:
            v["custom"][key] = value
        x("UPDATE videos SET custom=?, updated_at=? WHERE id=?", (json.dumps(v["custom"]), now(), vid))
    else:
        if field not in CORE_FIELDS:
            raise ValueError(f"field {field} not editable")
        old = v[field]
        store = json.dumps(value) if field == "tags" else value
        if field == "url":
            key = url_key(value)
            clash = q("SELECT id FROM videos WHERE url_key=? AND id!=?", (key, vid), one=True)
            if clash:
                raise ValueError(f"That link is already {clash['id']}")
            x("UPDATE videos SET url=?, url_key=?, site=?, updated_at=? WHERE id=?", (value, key, site_of(value), now(), vid))
        elif field == "favorite":
            x("UPDATE videos SET favorite=?, fav_at=?, updated_at=? WHERE id=?", (1 if value else 0, now() if value else None, now(), vid))
            log(vid, "favorite" if value else "unfavorite", {})
        else:
            x(f"UPDATE videos SET {field}=?, updated_at=? WHERE id=?", (store, now(), vid))
    if record and old != value:
        log(vid, "edit", {"field": field, "old": old, "new": value})
    return get_video(vid)


def undo_last():
    ev = q("SELECT * FROM events WHERE kind='edit' ORDER BY id DESC LIMIT 1", one=True)
    if not ev:
        return None
    d = json.loads(ev["data"])
    set_field(ev["video_id"], d["field"], d["old"], record=False)
    x("DELETE FROM events WHERE id=?", (ev["id"],))
    return {"video_id": ev["video_id"], **d}


def rekey_all():
    """Recompute site + url_key after site patterns change."""
    for r in q("SELECT id,url FROM videos"):
        try:
            x("UPDATE videos SET url_key=? WHERE id=?", (url_key(r["url"]), r["id"]))
        except sqlite3.IntegrityError:
            pass


def copy_db_to(path):
    shutil.copy(DB_PATH, path)
