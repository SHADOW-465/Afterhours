"""Download queue using yt-dlp. Three videos at once, each in several pieces, so a queue doesn't sit behind one slow file."""
import json
import os
import re
import subprocess
import sys
import threading
from pathlib import Path

import db
import media
from safety import blocked

NO_WINDOW = 0x08000000
_wake = threading.Event()
_procs = {}
PARALLEL = 3  # videos downloading at the same time
FRAGMENTS = 8  # pieces of one video at once (HLS/DASH). One piece is what made speeds low.


def ytdlp(*args):
    return [sys.executable, "-m", "yt_dlp", "--no-warnings", "--ffmpeg-location",
            str(Path(media.FFMPEG).parent), *args]


def init():
    cols = {r[1] for r in db.q("PRAGMA table_info(downloads)")}
    if "fmt" not in cols:
        db.x("ALTER TABLE downloads ADD COLUMN fmt TEXT")
    if "replace_path" not in cols:
        db.x("ALTER TABLE downloads ADD COLUMN replace_path TEXT")


QUALITY = {  # setting value -> yt-dlp format
    "best": "bv*+ba/b",
    "1080": "bv*[height<=1080]+ba/b[height<=1080]/b",
    "720": "bv*[height<=720]+ba/b[height<=720]/b",
    "480": "bv*[height<=480]+ba/b[height<=480]/b",
    "360": "bv*[height<=360]+ba/b[height<=360]/b",
    "smallest": "wv*+wa/w",
}


def formats(url):
    """Download choices for one video: one per height, with an honest size estimate."""
    m = _meta(url)
    dur = m.get("duration") or 0
    fs = m.get("formats") or []
    size = lambda f: f.get("filesize") or f.get("filesize_approx") or ((f.get("tbr") or 0) * 1000 / 8 * dur if dur and f.get("tbr") else None)
    audio = [f for f in fs if f.get("vcodec") == "none" and f.get("acodec") not in (None, "none")]
    best_audio = max((size(f) or 0 for f in audio), default=0)
    by_h = {}
    for f in fs:
        h = f.get("height")
        if not h or f.get("vcodec") == "none":
            continue
        s = size(f)
        if s and f.get("acodec") in (None, "none"):
            s += best_audio
        cur = by_h.get(h)
        if not cur or (s or 0) > (cur["size"] or 0):
            by_h[h] = {"height": h, "size": s, "fps": f.get("fps"), "ext": f.get("ext")}
    opts = []
    for h in sorted(by_h, reverse=True):
        o = by_h[h]
        o["fmt"] = f"bv*[height<={h}]+ba/b[height<={h}]/b"
        o["label"] = f"{h}p" + (f" {int(o['fps'])}fps" if o.get("fps") and o["fps"] > 31 else "")
        o["exact"] = bool(o["size"])
        opts.append(o)
    return {"title": m.get("title"), "duration": dur, "options": opts}


def enqueue(url, video_id=None, fmt=None, replace=None):
    if not video_id:
        r = db.q("SELECT id FROM videos WHERE url_key=?", (db.url_key(url),), one=True)
        video_id = r["id"] if r else None
    busy = db.q("SELECT id FROM downloads WHERE url=? AND status IN ('queued','running')", (url,), one=True)
    if busy:
        return busy["id"]
    if not fmt:
        q = db.setting("download_quality") or "1080"
        if video_id:
            import keep
            q = keep.quality_for(db.get_video(video_id) or {})
        fmt = QUALITY.get(str(q), QUALITY["1080"])
    cur = db.x("INSERT INTO downloads(url,video_id,status,created_at,fmt,replace_path) VALUES(?,?,?,?,?,?)",
               (url, video_id, "queued", db.now(), fmt, replace))
    _wake.set()
    return cur.lastrowid


PARTIAL = re.compile(r"\.(part|ytdl|temp|part-Frag\d+)$|\.f\d+\.\w+$|\.f\d+\.\w+\.part$", re.I)


def _partials(did):
    """Unfinished pieces yt-dlp left for this download (never a finished video)."""
    d = db.q("SELECT video_id FROM downloads WHERE id=?", (did,), one=True)
    if not d or not d["video_id"]:
        return []
    out = Path(db.setting("download_dir"))
    return [f for f in out.glob(f"{d['video_id']} *") if f.is_file() and PARTIAL.search(f.name)]


def cancel(did):
    """Stop a download and delete its half-downloaded pieces."""
    db.x("UPDATE downloads SET status='cancelled' WHERE id=? AND status IN ('queued','running')", (did,))
    p = _procs.get(did)
    if p:
        # yt-dlp starts ffmpeg as a child; kill the whole tree so nothing keeps writing.
        subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True, creationflags=NO_WINDOW)
        try:
            p.wait(timeout=10)
        except Exception:
            pass
    import time
    removed = 0
    for _ in range(5):  # files can stay locked for a moment after the kill
        left = _partials(did)
        for f in left:
            try:
                f.unlink()
                removed += 1
            except OSError:
                pass
        if not _partials(did):
            break
        time.sleep(1)
    return removed


def remove(did):
    """Take a finished, failed or cancelled download off the list (the video itself is untouched)."""
    row = db.q("SELECT status FROM downloads WHERE id=?", (did,), one=True)
    if row and row["status"] in ("queued", "running"):
        cancel(did)
    db.x("DELETE FROM downloads WHERE id=?", (did,))


def _meta(url):
    r = subprocess.run(ytdlp("-J", "--no-playlist", url), capture_output=True, timeout=120,
                       creationflags=NO_WINDOW)
    if r.returncode != 0:
        raise RuntimeError((r.stderr or b"").decode("utf-8", "replace").strip().splitlines()[-1:] or ["yt-dlp failed"])
    return json.loads(r.stdout)


def _ensure_video(url, meta, video_id):
    tags = [t for t in (meta.get("tags") or []) + (meta.get("categories") or []) if t][:25]
    if video_id:
        v = db.get_video(video_id)
        if v and not v["tags"] and tags:
            db.set_field(video_id, "tags", tags, record=False)
        return video_id
    vid = db.next_id()
    db.x("""INSERT INTO videos(id,title,short_title,category,tags,performers,studio,site,url,url_key,status,
             duration,remote_thumb,custom,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
         (vid, meta.get("title") or url, meta.get("title"), "Other", json.dumps(tags),
          ", ".join(meta.get("cast") or []) or None, meta.get("uploader"), db.site_of(url), url,
          db.url_key(url), "new", meta.get("duration"), meta.get("thumbnail"), "{}", db.now(), db.now()))
    db.log(vid, "found", {"source": "download"})
    return vid


PROG = re.compile(r"^PROG\s+([\d.]+)%\s+(\S+)\s+(\S+)")


def _run_one(d):
    did, url = d["id"], d["url"]
    db.x("UPDATE downloads SET status='running' WHERE id=?", (did,))
    meta = _meta(url)
    hit = blocked(meta.get("title"), meta.get("tags"), meta.get("categories"), url)
    if hit:
        db.x("UPDATE downloads SET status='blocked', error=? WHERE id=?", (f"safety filter: {hit}", did))
        return
    vid = _ensure_video(url, meta, d["video_id"])
    db.x("UPDATE downloads SET video_id=? WHERE id=?", (vid, did))
    out_dir = Path(db.setting("download_dir"))
    out_dir.mkdir(parents=True, exist_ok=True)
    args = ytdlp("--no-playlist", "--newline", "--progress", "--progress-delta", "1", "-N", str(FRAGMENTS),
                 "-f", d["fmt"] if "fmt" in d.keys() and d["fmt"] else QUALITY["1080"],
                 "--merge-output-format", "mp4",
                 "-o", str(out_dir / f"{vid} %(title).120B.%(ext)s"),
                 "--progress-template", "download:PROG %(progress._percent_str)s %(progress._speed_str)s %(progress._eta_str)s",
                 "--print", "after_move:FILE %(filepath)s", url)
    p = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, creationflags=NO_WINDOW,
                         text=True, encoding="utf-8", errors="replace")
    _procs[did] = p
    final, tail = None, []
    # yt-dlp can't download while its output waits to be read, so never wait on the database here:
    # keep only the newest progress and save it from a side thread once a second.
    latest = {"v": None}
    reading = threading.Event()

    def saver():
        while not reading.wait(1):
            v, latest["v"] = latest["v"], None
            if v:
                try:
                    db.x("UPDATE downloads SET progress=?, speed=?, eta=? WHERE id=?", (*v, did))
                except Exception:  # noqa: BLE001  a busy database only delays the progress bar
                    pass

    threading.Thread(target=saver, daemon=True).start()
    for line in p.stdout:
        line = line.strip()
        m = PROG.match(line)
        if m:
            latest["v"] = (float(m.group(1)), m.group(2), m.group(3))
        elif line.startswith("FILE "):
            final = line[5:].strip()
        elif line:
            tail = (tail + [line])[-5:]
    reading.set()
    p.wait()
    _procs.pop(did, None)
    if db.q("SELECT status FROM downloads WHERE id=?", (did,), one=True)["status"] == "cancelled":
        return
    if p.returncode == 0 and final and Path(final).exists():
        db.x("UPDATE downloads SET status='done', progress=100, file_path=? WHERE id=?", (final, did))
        db.x("UPDATE videos SET file_path=?, file_name=?, thumb=0 WHERE id=?", (final, Path(final).name, vid))
        db.log(vid, "downloaded", {"file": final, "via": "yt-dlp"})
        old = d["replace_path"] if "replace_path" in d.keys() else None
        if old and os.path.exists(old) and os.path.normcase(old) != os.path.normcase(final):
            from send2trash import send2trash
            send2trash(old)  # shrink: the smaller copy is complete, so the old one can go
            db.log(vid, "shrunk", {"from": old, "how": "re-download"})
            info = media.probe(final) or {}
            db.x("UPDATE videos SET height=?, width=?, size=?, bitrate=?, sprite=0 WHERE id=?",
                 (info.get("height"), info.get("width"), info.get("size"), info.get("bitrate"), vid))
        if db.setting("organize_auto") == "1":
            import organize
            organize.place(vid)
        media.kick()
    else:
        db.x("UPDATE downloads SET status='failed', error=? WHERE id=?", (" | ".join(tail)[-400:], did))


def _claim():
    """Take the oldest queued download, or None. Fetch the row before committing: committing
    while RETURNING is still open kills the worker ('SQL statements in progress')."""
    with db._lock:
        c = db.conn()
        row = c.execute("SELECT * FROM downloads WHERE status='queued' ORDER BY id LIMIT 1").fetchone()
        if not row:
            return None
        cur = c.execute("UPDATE downloads SET status='running' WHERE id=? AND status='queued'", (row["id"],))
        c.commit()
        return row if cur.rowcount == 1 else None


def worker():
    while True:
        try:
            d = _claim()
        except Exception as e:  # a bad claim must not kill the thread, or the queue freezes
            print("download claim failed:", e, flush=True)
            _wake.wait(5)
            continue
        if not d:
            _wake.wait(20)
            _wake.clear()
            continue
        try:
            _run_one(d)
        except Exception as e:
            db.x("UPDATE downloads SET status='failed', error=? WHERE id=?", (str(e)[:400], d["id"]))


def start():
    init()
    db.x("UPDATE downloads SET status='queued' WHERE status='running'")  # a restart interrupted these; pick them up
    for _ in range(PARALLEL):
        threading.Thread(target=worker, daemon=True).start()
