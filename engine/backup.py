"""Moving Afterhours to another laptop: one backup file, restore, and re-finding the video files.

Backup  = the library database (consistent copy), thumbnails/frames (media/), bot context, browser prefs,
          plus a manifest. Not included: videos (copy the Afterhours folder yourself), AI models (downloaded
          again), logs, daily backups.
Restore = unpacked into data/_restore; swapped in on the next start (before the database opens), the old
          data kept in data/backups/before-restore-<time>/.
Relink  = after copying the video folder, find each video's file by its file name (and size) under a folder.
"""
import json
import os
import re
import shutil
import sqlite3
import threading
import time
import zipfile
from datetime import datetime
from pathlib import Path

import db

state = {"running": False, "done": 0, "total": 0, "file": None, "error": None, "size": 0}
SKIP_DIRS = {"backups", "models", "_restore", "tmp"}
SKIP_FILES = re.compile(r"\.(log|tmp)$|^library\.db(-wal|-shm)?$|^adblock", re.I)


def _manifest():
    one = lambda s: db.q(s, one=True)[0]
    return {"app": "Afterhours", "format": 1, "made": db.now(), "data_dir": str(db.DATA),
            "download_dir": db.setting("download_dir"), "videos": one("SELECT COUNT(*) FROM videos"),
            "files": one("SELECT COUNT(*) FROM videos WHERE file_path IS NOT NULL"),
            "rated": one("SELECT COUNT(*) FROM videos WHERE rating>0")}


def _export(dest):
    try:
        tmp = db.DATA / "tmp"
        tmp.mkdir(exist_ok=True)
        snap = tmp / "library.db"
        src = sqlite3.connect(str(db.DB_PATH))
        out = sqlite3.connect(str(snap))
        src.backup(out)  # consistent copy while the app keeps running
        out.close()
        src.close()
        files = [p for p in db.DATA.rglob("*") if p.is_file()
                 and not (set(p.relative_to(db.DATA).parts[:1]) & SKIP_DIRS) and not SKIP_FILES.search(p.name)]
        state.update(total=len(files) + 1, done=0)
        with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED, compresslevel=5) as z:
            z.writestr("manifest.json", json.dumps(_manifest(), indent=2))
            z.write(snap, "library.db")
            state["done"] += 1
            for p in files:
                # images are already compressed: store them as-is (much faster)
                ct = zipfile.ZIP_STORED if p.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp") else zipfile.ZIP_DEFLATED
                z.write(p, str(p.relative_to(db.DATA)), compress_type=ct)
                state["done"] += 1
        snap.unlink()
        state.update(file=str(dest), size=Path(dest).stat().st_size)
    except Exception as e:  # noqa: BLE001
        state["error"] = str(e)[:300]
    state["running"] = False


def export(folder):
    if state["running"]:
        raise RuntimeError("A backup is already running")
    folder = Path(folder)
    if not folder.is_dir():
        raise RuntimeError("Folder not found")
    dest = folder / f"Afterhours backup {datetime.now():%Y-%m-%d %H%M}.zip"
    state.update(running=True, done=0, total=0, file=None, error=None, size=0)
    threading.Thread(target=_export, args=(dest,), daemon=True).start()
    return {"file": str(dest)}


def inspect(zip_path):
    with zipfile.ZipFile(zip_path) as z:
        if "manifest.json" not in z.namelist() or "library.db" not in z.namelist():
            raise RuntimeError("This isn't an Afterhours backup")
        m = json.loads(z.read("manifest.json"))
        m["bytes"] = sum(i.file_size for i in z.infolist())
        return m


def stage_restore(zip_path):
    m = inspect(zip_path)
    st = db.DATA / "_restore"
    shutil.rmtree(st, ignore_errors=True)
    with zipfile.ZipFile(zip_path) as z:
        for info in z.infolist():  # no paths outside the folder
            target = (st / info.filename).resolve()
            if not str(target).startswith(str(st.resolve())):
                raise RuntimeError("Unsafe path in backup")
        z.extractall(st)
    return m


def apply_pending_restore():
    """Called at start-up before the database is opened."""
    st = db.DATA / "_restore"
    if not (st / "library.db").exists():
        return False
    keep = db.DATA / "backups" / f"before-restore-{datetime.now():%Y%m%d-%H%M%S}"
    keep.mkdir(parents=True, exist_ok=True)
    for name in ("library.db", "library.db-wal", "library.db-shm", "bot-context.md", "browser-prefs.json", "media"):
        p = db.DATA / name
        if p.exists():
            shutil.move(str(p), str(keep / name))
    for p in st.iterdir():
        if p.name == "manifest.json":
            continue
        shutil.move(str(p), str(db.DATA / p.name))
    shutil.rmtree(st, ignore_errors=True)
    (db.DATA / "restored.flag").write_text(time.strftime("%Y-%m-%d %H:%M"), encoding="utf-8")
    return True


# ---------------- video files after a move ----------------
def missing():
    rows = db.q("SELECT id, file_path, file_name FROM videos WHERE file_name IS NOT NULL AND file_name!=''")
    return [dict(r) for r in rows if not r["file_path"] or not os.path.exists(r["file_path"])]


def relink(folder):
    import importer
    folder = Path(folder)
    index = {}
    for p in folder.rglob("*"):
        if p.is_file() and p.suffix.lower() in importer.VIDEO_EXT:
            index.setdefault(p.name.lower(), []).append(p)
    found = 0
    for v in missing():
        full = db.q("SELECT size FROM videos WHERE id=?", (v["id"],), one=True)
        cands = index.get(v["file_name"].lower(), [])
        if len(cands) > 1 and full["size"]:
            cands = [c for c in cands if c.stat().st_size == full["size"]] or cands
        if cands:
            db.x("UPDATE videos SET file_path=? WHERE id=?", (str(cands[0]), v["id"]))
            found += 1
    if found:
        db.set_setting("download_dir", str(folder))
    left = len(missing())
    return {"found": found, "still_missing": left, "folder": str(folder)}


def status():
    flag = db.DATA / "restored.flag"
    return {"state": state, "missing": len(missing()), "restored": flag.read_text(encoding="utf-8") if flag.exists() else None,
            "data_dir": str(db.DATA), "videos": db.q("SELECT COUNT(*) FROM videos", one=True)[0]}
