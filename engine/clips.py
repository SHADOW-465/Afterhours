"""Clips: keep just the parts you want from a video, as their own small files.

A clip is cut exactly (re-encoded with ffmpeg, H.264 + AAC MP4) and lives in <download folder>\\Clips.
Clips are separate files: deleting the original video's file (to keep only its link) never touches them.
"""
import re
import subprocess
import threading
import time
from pathlib import Path

import db

NO_WINDOW, BELOW_NORMAL = 0x08000000, 0x00004000
state = {"running": False, "current": None, "progress": 0.0}
_wake = threading.Event()


def init():
    db.conn().executescript("""
    CREATE TABLE IF NOT EXISTS clips(
      id INTEGER PRIMARY KEY AUTOINCREMENT, video_id TEXT, name TEXT, start REAL, end REAL,
      file TEXT, size INTEGER, status TEXT, error TEXT, at TEXT);
    CREATE INDEX IF NOT EXISTS clips_vid ON clips(video_id);
    """)
    # a clip that was being made when the app closed starts again
    db.x("UPDATE clips SET status='queued' WHERE status='making'")
    (db.MEDIA / "clips").mkdir(parents=True, exist_ok=True)


def folder():
    return Path(db.setting("download_dir")) / "Clips"


def is_clip(path):
    """True for files in the Clips folder, so the disk scanners never import a clip as a new video."""
    try:
        return folder().resolve() in Path(path).resolve().parents
    except OSError:
        return False


def _ffmpeg():
    import media
    return media.FFMPEG


def _row(r):
    d = dict(r)
    d["length"] = round((d["end"] or 0) - (d["start"] or 0), 2)
    d["exists"] = bool(d.get("file")) and Path(d["file"]).exists()
    d["thumb"] = f"/media/clips/{d['id']}.jpg" if (db.MEDIA / "clips" / f"{d['id']}.jpg").exists() else None
    if d["status"] == "making" and state["current"] == d["id"]:
        d["progress"] = round(state["progress"], 3)
    return d


def listing(video_id=None):
    sql = """SELECT c.*, v.title AS video_title, v.rating AS video_rating, v.favorite AS video_fav,
                    v.file_path IS NOT NULL AS video_local, v.url AS video_url
             FROM clips c LEFT JOIN videos v ON v.id=c.video_id"""
    rows = db.q(sql + " WHERE c.video_id=? ORDER BY c.start", (video_id,)) if video_id else db.q(sql + " ORDER BY c.id DESC")
    return [_row(r) for r in rows]


def get(cid):
    r = db.q("SELECT c.*, v.title AS video_title FROM clips c LEFT JOIN videos v ON v.id=c.video_id WHERE c.id=?", (cid,), one=True)
    return _row(r) if r else None


def add(video_id, start, end, name=None):
    v = db.get_video(video_id)
    if not v or not v.get("file_path") or not Path(v["file_path"]).exists():
        raise ValueError("This video has no file on disk to clip from")
    start, end = max(0.0, float(start)), float(end)
    if v.get("duration"):
        end = min(end, float(v["duration"]))
    if end - start < 1:
        raise ValueError("A clip needs to be at least 1 second long")
    n = db.q("SELECT COUNT(*) FROM clips WHERE video_id=?", (video_id,), one=True)[0]
    name = (name or "").strip() or f"Clip {n + 1}"
    with db._lock:
        cur = db.conn().execute("INSERT INTO clips(video_id,name,start,end,status,at) VALUES(?,?,?,?,?,?)",
                                (video_id, name, start, end, "queued", db.now()))
        db.conn().commit()
    db.log(video_id, "clip_added", {"start": start, "end": end, "name": name})
    _wake.set()
    return get(cur.lastrowid)


def rename(cid, name):
    db.x("UPDATE clips SET name=? WHERE id=?", ((name or "").strip() or "Clip", cid))
    return get(cid)


def delete(cid):
    from send2trash import send2trash
    c = get(cid)
    if not c:
        return {"ok": True}
    if c["exists"]:
        send2trash(c["file"])
    (db.MEDIA / "clips" / f"{cid}.jpg").unlink(missing_ok=True)
    db.x("DELETE FROM clips WHERE id=?", (cid,))
    db.log(c["video_id"], "clip_deleted", {"name": c["name"]})
    return {"ok": True}


def _safe(s, n):
    return re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", s or "").strip(" .")[:n] or "clip"


def _make(c):
    v = db.get_video(c["video_id"])
    if not v or not v.get("file_path") or not Path(v["file_path"]).exists():
        raise RuntimeError("the original file is gone")
    folder().mkdir(parents=True, exist_ok=True)
    out = folder() / f"{c['video_id']} {_safe(v['title'], 60)} - {_safe(c['name'], 40)}.mp4"
    n = 1
    while out.exists():
        out = out.with_name(f"{out.stem.rsplit(' (', 1)[0]} ({n}).mp4")
        n += 1
    tmp = out.with_suffix(".part.mp4")
    length = c["end"] - c["start"]
    # -ss before -i seeks fast and, since we re-encode, still cuts on the exact frame
    args = [_ffmpeg(), "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{c['start']:.3f}", "-i", v["file_path"],
            "-t", f"{length:.3f}", "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
            "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-progress", "pipe:1", "-nostats", str(tmp)]
    p = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, creationflags=NO_WINDOW | BELOW_NORMAL)
    for line in p.stdout:
        if line.startswith("out_time_us=") or line.startswith("out_time_ms="):
            try:
                state["progress"] = min(0.99, int(line.split("=")[1]) / 1e6 / length)
            except ValueError:
                pass
    err = p.stderr.read()
    if p.wait() != 0 or not tmp.exists() or tmp.stat().st_size < 1000:
        tmp.unlink(missing_ok=True)
        raise RuntimeError((err or f"ffmpeg exit {p.returncode}").strip()[-200:])
    tmp.replace(out)
    # thumbnail from the middle of the clip
    thumb = db.MEDIA / "clips" / f"{c['id']}.jpg"
    subprocess.run([_ffmpeg(), "-y", "-loglevel", "error", "-ss", f"{length / 2:.2f}", "-i", str(out), "-frames:v", "1",
                    "-vf", "scale=480:-2", "-q:v", "4", str(thumb)], capture_output=True, creationflags=NO_WINDOW, timeout=60)
    db.x("UPDATE clips SET file=?, size=?, status='ok', error=NULL WHERE id=?", (str(out), out.stat().st_size, c["id"]))
    db.log(c["video_id"], "clipped", {"clip": c["id"], "file": str(out)})


def worker():
    while True:
        r = db.q("SELECT * FROM clips WHERE status='queued' ORDER BY id LIMIT 1", one=True)
        if not r:
            state.update(running=False, current=None, progress=0)
            _wake.wait(600)
            _wake.clear()
            continue
        c = dict(r)
        state.update(running=True, current=c["id"], progress=0)
        db.x("UPDATE clips SET status='making' WHERE id=?", (c["id"],))
        try:
            _make(c)
        except Exception as e:  # noqa: BLE001
            db.x("UPDATE clips SET status='error', error=? WHERE id=?", (str(e)[:200], c["id"]))
        time.sleep(0.2)


def retry(cid):
    db.x("UPDATE clips SET status='queued', error=NULL WHERE id=? AND status='error'", (cid,))
    _wake.set()
    return get(cid)


def start():
    threading.Thread(target=worker, daemon=True).start()
