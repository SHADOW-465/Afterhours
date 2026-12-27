"""Lists and folders.

Lists: Watchlist and Watch later are on/off marks on a video (wl_at, later_at), separate from the
Decision (status new = To sort, kept, rejected + the keep level). A video can be Keep file AND on the watchlist.

Folders: the user's own folders plus the built-in "Find full version" (kind='full'). A video can be in
several folders; files never move.
"""
import db

FULL = "full"  # key of the built-in "Find full version" folder
COLORS = ["#5fd38d", "#4dd0e1", "#c792ea", "#f2c14e", "#8fb3ff", "#ff8a65", "#a1887f", "#ff4d7d"]


def init():
    cols = {r[1] for r in db.q("PRAGMA table_info(videos)")}
    for c in ("wl_at", "later_at"):
        if c not in cols:
            db.x(f"ALTER TABLE videos ADD COLUMN {c} TEXT")
    with db._lock:
        c = db.conn()
        c.execute("""CREATE TABLE IF NOT EXISTS folders(id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE, name TEXT NOT NULL,
                     color TEXT, kind TEXT DEFAULT 'user', pos INTEGER DEFAULT 0, created_at TEXT)""")
        c.execute("""CREATE TABLE IF NOT EXISTS folder_items(folder_id INTEGER NOT NULL, video_id TEXT NOT NULL, added_at TEXT,
                     PRIMARY KEY(folder_id, video_id))""")
        c.execute("CREATE INDEX IF NOT EXISTS fi_video ON folder_items(video_id)")
        c.commit()
    if not db.q("SELECT 1 FROM folders WHERE key=?", (FULL,), one=True):
        db.x("INSERT INTO folders(key,name,color,kind,pos,created_at) VALUES(?,?,?,?,?,?)",
             (FULL, "Find full version", "#ff8a65", "full", 0, db.now()))
    migrate_lists()


def migrate_lists():
    """Once: status 'watchlist' / 'later' become list marks; the status becomes the decision (new or kept)."""
    if db.setting("lists_v2") == "1":
        return
    with db._lock:
        c = db.conn()
        try:
            c.execute("UPDATE videos SET wl_at=COALESCE(updated_at, created_at), status=CASE WHEN rating>0 THEN 'kept' ELSE 'new' END WHERE status='watchlist'")
            c.execute("UPDATE videos SET later_at=COALESCE(updated_at, created_at), status=CASE WHEN rating>0 THEN 'kept' ELSE 'new' END WHERE status='later'")
            c.execute("INSERT OR REPLACE INTO settings(key,value) VALUES('lists_v2','1')")
            c.commit()
        except Exception:
            c.rollback()
            raise


# ---------------- lists ----------------
def set_list(vid, which, on, until=None):
    col = {"watchlist": "wl_at", "later": "later_at"}[which]
    if which == "later":
        db.x("UPDATE videos SET later_at=?, later_until=?, updated_at=? WHERE id=?", (db.now() if on else None, until if on else None, db.now(), vid))
    else:
        db.x(f"UPDATE videos SET {col}=?, updated_at=? WHERE id=?", (db.now() if on else None, db.now(), vid))
    db.log(vid, which if on else f"un{which}", {"until": until} if until else {})


# ---------------- folders ----------------
def all_folders():
    counts = {r["folder_id"]: r["n"] for r in db.q("""SELECT fi.folder_id, COUNT(*) n FROM folder_items fi JOIN videos v ON v.id=fi.video_id
                                                       WHERE v.blocked=0 GROUP BY fi.folder_id""")}
    return [dict(r) | {"n": counts.get(r["id"], 0)} for r in db.q("SELECT * FROM folders ORDER BY kind='full' DESC, pos, id")]


def create(name, color=None):
    name = (name or "").strip()[:60]
    if not name:
        raise ValueError("A folder needs a name")
    if db.q("SELECT 1 FROM folders WHERE lower(name)=lower(?)", (name,), one=True):
        raise ValueError(f"You already have a folder called “{name}”")
    n = db.q("SELECT COUNT(*) FROM folders", one=True)[0]
    db.x("INSERT INTO folders(name,color,kind,pos,created_at) VALUES(?,?,?,?,?)", (name, color or COLORS[n % len(COLORS)], "user", n, db.now()))
    return db.q("SELECT * FROM folders WHERE name=?", (name,), one=True)["id"]


def update(fid, name=None, color=None):
    if name is not None:
        name = name.strip()[:60]
        if not name:
            raise ValueError("A folder needs a name")
        if db.q("SELECT 1 FROM folders WHERE lower(name)=lower(?) AND id<>?", (name, fid), one=True):
            raise ValueError(f"You already have a folder called “{name}”")
        db.x("UPDATE folders SET name=? WHERE id=?", (name, fid))
    if color is not None:
        db.x("UPDATE folders SET color=? WHERE id=?", (color, fid))


def delete(fid):
    """Removes the folder only; the videos stay in the library."""
    f = db.q("SELECT kind FROM folders WHERE id=?", (fid,), one=True)
    if not f:
        raise KeyError(fid)
    if f["kind"] == "full":
        raise ValueError("Find full version is built in")
    with db._lock:
        c = db.conn()
        c.execute("DELETE FROM folder_items WHERE folder_id=?", (fid,))
        c.execute("DELETE FROM folders WHERE id=?", (fid,))
        c.commit()


def put(fid, ids, on=True):
    with db._lock:
        c = db.conn()
        for vid in ids:
            if on:
                c.execute("INSERT OR IGNORE INTO folder_items(folder_id,video_id,added_at) VALUES(?,?,?)", (fid, vid, db.now()))
            else:
                c.execute("DELETE FROM folder_items WHERE folder_id=? AND video_id=?", (fid, vid))
        c.commit()
    return len(ids)


def full_id():
    return db.q("SELECT id FROM folders WHERE key=?", (FULL,), one=True)["id"]


def folders_map():
    out = {}
    for r in db.q("SELECT video_id, folder_id FROM folder_items ORDER BY added_at"):
        out.setdefault(r["video_id"], []).append(r["folder_id"])
    return out


def short_links(max_secs=240):
    """Short links (probably teasers) not yet in Find full version: candidates to mark in bulk."""
    fid = full_id()
    return [dict(r) for r in db.q("""SELECT id, title, duration, site, url, rating FROM videos
              WHERE inbox IS NULL AND blocked=0 AND file_path IS NULL AND status<>'rejected' AND duration>0 AND duration<?
              AND id NOT IN (SELECT video_id FROM folder_items WHERE folder_id=?) ORDER BY duration""", (max_secs, fid))]
