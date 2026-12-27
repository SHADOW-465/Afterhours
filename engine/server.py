"""Afterhours engine: local HTTP API on 127.0.0.1 only."""
import argparse
import json
from datetime import datetime, timedelta
import os
import shutil
import re
import subprocess
import sys
import threading
import time
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import uvicorn
from fastapi import FastAPI, HTTPException, Body, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from send2trash import send2trash

import db
import backup

backup.apply_pending_restore()  # a restored backup is swapped in before anything opens the database

import downloads
import finds
import meta
import storage
import trail
import orphans
import organize
import keep
import taste
import speech
import categories
import clips
import folders
import remote
import dlwatch
import visual
import watch
import discover
import ask
import adapt
import inbox
import hashlib
import importer
import media
from safety import blocked

UI_DIST = Path(os.environ.get("AH_UI") or db.ROOT / "ui" / "dist")
DEFAULT_XLSX = Path.home() / "Desktop" / "Video_links_downloaded_or_not.xlsx"
NO_WINDOW = 0x08000000

app = FastAPI(title="Afterhours engine")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.on_event("startup")
def startup():  # noqa: D401
    db.conn()
    db.backup_daily()
    own_data = db.DATA.resolve() == (db.ROOT / "data").resolve()  # the original project setup, not a fresh install
    if own_data and not db.q("SELECT 1 FROM videos LIMIT 1") and DEFAULT_XLSX.exists():
        res = importer.import_xlsx(DEFAULT_XLSX)
        print("first-run import:", res, flush=True)
    # 1) every module's tables/columns first (a brand-new database has none of the later columns)
    finds.init()
    trail.init()
    meta.init()
    downloads.init()
    organize.init()
    keep.init()
    taste.init()
    watch.init()
    speech.init()
    visual.init()
    categories.init()
    clips.init()
    discover.init()
    inbox.init()
    folders.init()  # lists (watchlist / watch later marks) + folders
    dlwatch.init()
    # 2) one-time upgrades
    if "source" not in {r[1] for r in db.q("PRAGMA table_info(videos)")}:
        db.x("ALTER TABLE videos ADD COLUMN source TEXT")
        for r in db.q("SELECT video_id, json_extract(data,'$.source') s FROM events WHERE kind='found' ORDER BY id"):
            db.x("UPDATE videos SET source=COALESCE(source, ?) WHERE id=?", (db.SOURCES.get(r["s"], r["s"] or "other"), r["video_id"]))
        db.x("UPDATE videos SET source='excel' WHERE source IS NULL")
    if db.setting("meta_duration_backfill") != "1":  # xHamster lengths (fixed reader)
        db.x("UPDATE videos SET meta_at=NULL, meta_tries=0 WHERE duration IS NULL AND url LIKE '%xhamster%'")
        db.set_setting("meta_duration_backfill", "1")
    if "later_until" not in {r[1] for r in db.q("PRAGMA table_info(videos)")}:
        db.x("ALTER TABLE videos ADD COLUMN later_until TEXT")
    later_return()
    if "favorite" not in {r[1] for r in db.q("PRAGMA table_info(videos)")}:
        db.x("ALTER TABLE videos ADD COLUMN favorite INTEGER DEFAULT 0")
        db.x("ALTER TABLE videos ADD COLUMN fav_at TEXT")
    # 3) background workers
    speech.start()
    visual.start()
    categories.start()
    dlwatch.start()
    clips.start()
    discover.start()
    seeded = own_data and finds.seed_visits_from_chrome(Path.home() / "Desktop" / "Chrome_profile5_history.xlsx")
    if seeded:
        print("seeded visits from Chrome history:", seeded, flush=True)
    finds.prune()
    media.start()
    meta.start()
    downloads.start()
    threading.Thread(target=_hourly, daemon=True).start()
    _taste_refresh_bg()  # warm the match scores so the first screen doesn't wait
    threading.Thread(target=_auto_chrome, daemon=True).start()
    # One-time backfill: fetch performers/studio for videos processed before that existed.
    if db.setting("meta_people_backfill") != "1":
        db.x("UPDATE videos SET meta_at=NULL, meta_tries=0 WHERE url LIKE 'http%' AND (performers IS NULL OR performers='')")
        db.set_setting("meta_people_backfill", "1")
        meta.kick()


_chrome_state = {"new": [], "at": None, "error": None}


def _auto_chrome():
    """Check Chrome Profile 5 for new video pages on start and every hour."""
    while True:
        try:
            r = trail.sync_chrome()
            dismissed = set(json.loads(db.setting("chrome_dismissed") or "[]"))
            _chrome_state.update(new=[u for u in r["not_in_library"] if db.url_key(u["url"]) not in dismissed],
                                 at=db.now(), error=None)
        except Exception as e:
            _chrome_state.update(error=str(e)[:200])
        time.sleep(3600)


def _hourly():
    while True:
        time.sleep(3600)
        try:
            finds.prune()
            later_return()
            meta.retry_failed()
            threading.Thread(target=keep.link_health, daemon=True).start()  # runs at most weekly
            try:
                taste.apply_rules(taste_data()["scores"])
            except Exception as e:
                print("rules failed", e, flush=True)
            db.backup_daily()
        except Exception as e:  # never kill the thread
            print("hourly job failed:", e, flush=True)


# ---------------- videos ----------------
@app.get("/api/health")
def health():
    return {"ok": True, "pid": os.getpid()}


@app.post("/api/shutdown")
def shutdown():
    """The app calls this on start when it finds an engine it didn't start itself (a leftover with old code)."""
    threading.Timer(0.3, lambda: os._exit(0)).start()
    return {"ok": True}


def fast(data):
    """Send plain data as JSON directly. FastAPI's own encoder walks every value and took half the time on big lists."""
    return Response(json.dumps(data, ensure_ascii=False, separators=(",", ":")), media_type="application/json")


@app.get("/api/videos")
def videos_get():
    return fast(videos())


def videos():
    """Every Library video (not the Inbox)."""
    cm, fm = categories.cats_map(), folders.folders_map()
    out = []
    for r in db.q("SELECT * FROM videos WHERE blocked=0 AND inbox IS NULL ORDER BY id"):  # Inbox is paged separately
        d = db.row_to_dict(r)
        d["cats"] = cm.get(d["id"], [])
        d["folders"] = fm.get(d["id"], [])
        out.append(d)
    return out


@app.get("/api/videos/{vid}")
def video(vid: str):
    v = db.get_video(vid)
    if not v:
        raise HTTPException(404)
    return v


@app.patch("/api/videos/{vid}")
def edit(vid: str, body: dict = Body(...)):
    try:
        for field, value in body.items():
            if field == "category":  # your main category: never changed by the sorter again
                v = categories.set_main(vid, value)
                continue
            v = db.set_field(vid, field, value)
        if db.setting("organize_auto") == "1" and {"category", "series"} & set(body):
            if organize.place(vid):
                v = db.get_video(vid)
        return v
    except (KeyError, ValueError) as e:
        raise HTTPException(400, str(e))


@app.get("/api/videos/{vid}/events")
def events(vid: str):
    return [dict(r) | {"data": json.loads(r["data"] or "{}")}
            for r in db.q("SELECT * FROM events WHERE video_id=? ORDER BY id", (vid,))]


def later_return():
    """Watch-later videos whose time is up go back to Review."""
    due = db.q("SELECT id FROM videos WHERE later_at IS NOT NULL AND later_until IS NOT NULL AND later_until<=?",
               (datetime.now().strftime("%Y-%m-%d %H:%M:%S"),))
    for r in due:
        db.x("UPDATE videos SET later_at=NULL, later_until=NULL, updated_at=? WHERE id=?", (db.now(), r["id"]))
        db.log(r["id"], "later_returned", {})
    return len(due)


def _decide(vid, action, rating=None, days=None):
    v = db.get_video(vid)
    if not v:
        raise HTTPException(404)
    if v.get("inbox") is not None and action in ("keep", "reject", "watchlist", "later"):
        # deciding on an Inbox video (from the video window) moves it into the Library
        db.x("UPDATE videos SET inbox=NULL, status='new', updated_at=? WHERE id=?", (db.now(), vid))
        db.log(vid, "inbox_kept", {"from": "window"})
    if action == "keep":
        db.x("UPDATE videos SET status='kept', rating=?, updated_at=? WHERE id=?", (rating or v["rating"] or 3, db.now(), vid))
        db.log(vid, "rated", {"rating": rating})
    elif action == "reject":
        trashed = None
        if v["file_path"] and Path(v["file_path"]).exists():
            send2trash(v["file_path"])
            trashed = v["file_path"]
        db.x("UPDATE videos SET status='rejected', file_path=NULL, thumb=0, sprite=0, updated_at=? WHERE id=?", (db.now(), vid))
        db.log(vid, "rejected", {"recycled": trashed})
    elif action == "later":
        # Watch later: parked out of Review/Home. Comes back by itself after `days` (or the Settings default; 0 = never).
        if days is None:
            days = int(db.setting("later_return_days") or 0)
        until = (datetime.now() + timedelta(days=int(days))).strftime("%Y-%m-%d %H:%M:%S") if days else None
        folders.set_list(vid, "later", True, until)
    elif action == "unlater":
        folders.set_list(vid, "later", False)
    elif action == "watchlist":  # a list mark now, independent of the decision
        folders.set_list(vid, "watchlist", True)
    elif action == "unwatchlist":
        folders.set_list(vid, "watchlist", False)
    elif action == "new":  # back to To sort
        db.x("UPDATE videos SET status='new', keep=NULL, updated_at=? WHERE id=?", (db.now(), vid))
        db.log(vid, "new", {})
    else:
        raise HTTPException(400, "unknown action")
    return db.get_video(vid)


@app.post("/api/videos/{vid}/decision")
def decision(vid: str, body: dict = Body(...)):
    """The one Decision field: 'sort' (To sort) or a keep level key. 'reject' goes through /decide (Recycle Bin + undo)."""
    val = body.get("value")
    if not db.get_video(vid):
        raise HTTPException(404)
    db.x("UPDATE videos SET inbox=NULL WHERE id=? AND inbox IS NOT NULL", (vid,))  # an Inbox video moves to the Library
    if val in (None, "", "sort"):
        db.x("UPDATE videos SET status='new', keep=NULL, updated_at=? WHERE id=?", (db.now(), vid))
        db.log(vid, "new", {})
    elif keep.level(val):
        old = db.get_video(vid)["keep"]
        db.x("UPDATE videos SET keep=?, status=CASE WHEN status='rejected' THEN 'kept' WHEN status='new' THEN 'kept' ELSE status END, updated_at=? WHERE id=?",
             (val, db.now(), vid))
        db.log(vid, "edit", {"field": "keep", "old": old, "new": val})
    else:
        raise HTTPException(400, "unknown decision")
    return db.get_video(vid)


@app.post("/api/videos/{vid}/decide")
def decide(vid: str, body: dict = Body(...)):
    return _decide(vid, body.get("action"), body.get("rating"), body.get("days"))


@app.post("/api/bulk")
def bulk(body: dict = Body(...)):
    ids, out = body.get("ids", []), []
    for vid in ids:
        if "action" in body:
            if body["action"] == "download":
                v = db.get_video(vid)
                if v and not v["local"]:
                    downloads.enqueue(v["url"], vid)
            else:
                _decide(vid, body["action"], body.get("rating"), body.get("days"))
        elif body.get("field") == "cats+":
            if body["value"] not in {c["name"] for c in categories.taxonomy(site=True)}:
                db.x("INSERT OR IGNORE INTO custom_cats(name,grp,words,at) VALUES(?,?,?,?)", (body["value"], "Your categories", "", db.now()))
            categories.set_cat(vid, body["value"], True)
        elif body.get("field") == "tags+":
            v = db.get_video(vid)
            if body["value"] not in v["tags"]:
                db.set_field(vid, "tags", v["tags"] + [body["value"]])
        else:
            db.set_field(vid, body["field"], body["value"])
        out.append(vid)
    return {"updated": len(out)}


@app.post("/api/undo")
def undo():
    return db.undo_last() or {}


@app.post("/api/videos/{vid}/play")
def play(vid: str, body: dict = Body(default={})):
    v = db.get_video(vid)
    if not v or not v["file_path"] or not Path(v["file_path"]).exists():
        raise HTTPException(404, "No local file")
    watch.play(v, body.get("start") or 0)  # VLC + watch tracking
    db.x("UPDATE videos SET times_opened=times_opened+1 WHERE id=?", (vid,))
    db.log(vid, "played", {"start": body.get("start", 0)})
    return {"ok": True}


@app.get("/api/videos/{vid}/stream")
def video_stream(vid: str):
    """The file for the in-app player (clipping). Range requests let it seek."""
    v = db.get_video(vid)
    if not v or not v["file_path"] or not Path(v["file_path"]).exists():
        raise HTTPException(404, "No local file")
    return FileResponse(v["file_path"], media_type="video/mp4", content_disposition_type="inline")


# ---------------- play a link inside the app (nothing is saved) ----------------
@app.get("/api/videos/{vid}/remote")
def video_remote(vid: str):
    try:
        info = remote.resolve(vid)
    except LookupError as e:
        raise HTTPException(409, str(e))
    except Exception as e:  # noqa: BLE001  (timeouts, blocked sites)
        raise HTTPException(409, f"Couldn't reach the site: {str(e)[:120]}")
    src = f"/api/remote/{vid}/play.m3u8" if info["kind"] == "hls" else f"/api/remote/{vid}/file"
    return {"kind": info["kind"], "src": src, "height": info.get("height")}


def _proxy(vid, url, request):
    info = remote.resolve(vid)
    try:
        up = remote._open(url, info["headers"], request.headers.get("range"))
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, str(e)[:120])
    keep_h = {k: up.headers[k] for k in ("Content-Type", "Content-Length", "Content-Range", "Accept-Ranges") if up.headers.get(k)}

    def body():
        try:
            while True:
                b = up.read(256 * 1024)
                if not b:
                    break
                yield b
        finally:
            up.close()
    return StreamingResponse(body(), status_code=up.status, headers=keep_h)


@app.get("/api/remote/{vid}/play.m3u8")
def remote_master(vid: str):
    try:
        return Response(remote.playlist(vid), media_type="application/vnd.apple.mpegurl")
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, str(e)[:160])


@app.get("/api/remote/{vid}/pl")
def remote_pl(vid: str, u: str):
    try:
        return Response(remote.playlist(vid, remote.dec(u)), media_type="application/vnd.apple.mpegurl")
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, str(e)[:160])


@app.get("/api/remote/{vid}/seg")
def remote_seg(vid: str, u: str, request: Request):
    return _proxy(vid, remote.dec(u), request)


@app.get("/api/remote/{vid}/file")
def remote_file(vid: str, request: Request):
    return _proxy(vid, remote.resolve(vid)["url"], request)


# ---------------- clips ----------------
@app.get("/api/clips")
def clips_list(video: str = ""):
    return {"clips": clips.listing(video or None), "state": clips.state}


@app.post("/api/clips")
def clips_add(body: dict = Body(...)):
    try:
        return clips.add(body["video_id"], body["start"], body["end"], body.get("name"))
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.patch("/api/clips/{cid}")
def clips_rename(cid: int, body: dict = Body(...)):
    return clips.rename(cid, body.get("name"))


@app.delete("/api/clips/{cid}")
def clips_delete(cid: int):
    return clips.delete(cid)


@app.post("/api/clips/{cid}/retry")
def clips_retry(cid: int):
    return clips.retry(cid)


@app.get("/api/clips/{cid}/stream")
def clips_stream(cid: int):
    c = clips.get(cid)
    if not c or not c["exists"]:
        raise HTTPException(404, "Clip file not found")
    return FileResponse(c["file"], media_type="video/mp4", content_disposition_type="inline")


@app.post("/api/clips/{cid}/play")
def clips_play(cid: int):
    c = clips.get(cid)
    if not c or not c["exists"]:
        raise HTTPException(404, "Clip file not found")
    subprocess.Popen([db.setting("vlc_path"), "--no-one-instance", c["file"]])
    return {"ok": True}


@app.post("/api/clips/{cid}/reveal")
def clips_reveal(cid: int):
    c = clips.get(cid)
    if c and c["exists"]:
        subprocess.Popen(["explorer", "/select,", os.path.normpath(c["file"])])
    return {"ok": True}


@app.post("/api/videos/{vid}/reveal")
def reveal(vid: str):
    v = db.get_video(vid)
    if v and v["file_path"]:
        subprocess.Popen(["explorer", "/select,", os.path.normpath(v["file_path"])])
    return {"ok": True}


@app.post("/api/open-chrome")
def open_chrome(body: dict = Body(...)):
    subprocess.Popen([db.setting("chrome_path"), f"--profile-directory={db.setting('chrome_profile')}", body["url"]])
    return {"ok": True}


# ---------------- fields, views, categories ----------------
@app.get("/api/fields")
def fields():
    return [dict(r) | {"options": json.loads(r["options"] or "[]")} for r in db.q("SELECT * FROM fields ORDER BY position")]


@app.post("/api/fields")
def add_field(body: dict = Body(...)):
    name = body["name"].strip()
    key = "".join(c for c in name.lower().replace(" ", "_") if c.isalnum() or c == "_") or "field"
    base, n = key, 2
    while db.q("SELECT 1 FROM fields WHERE key=?", (key,), one=True):
        key, n = f"{base}_{n}", n + 1
    pos = (db.q("SELECT MAX(position) m FROM fields", one=True)["m"] or 0) + 1
    db.x("INSERT INTO fields VALUES(?,?,?,?,?)", (key, name, body.get("type", "Text"), json.dumps(body.get("options", [])), pos))
    return fields()


@app.patch("/api/fields/{key}")
def edit_field(key: str, body: dict = Body(...)):
    if "name" in body:
        db.x("UPDATE fields SET name=? WHERE key=?", (body["name"], key))
    if "options" in body:
        db.x("UPDATE fields SET options=? WHERE key=?", (json.dumps(body["options"]), key))
    return fields()


@app.delete("/api/fields/{key}")
def del_field(key: str):
    db.x("DELETE FROM fields WHERE key=?", (key,))
    return fields()


@app.get("/api/views")
def views():
    return [dict(r) | {"spec": json.loads(r["spec"])} for r in db.q("SELECT * FROM views ORDER BY position, id")]


@app.post("/api/views")
def add_view(body: dict = Body(...)):
    db.x("INSERT INTO views(name,spec,position) VALUES(?,?,?)", (body["name"], json.dumps(body["spec"]), 99))
    return views()


@app.delete("/api/views/{view_id}")
def del_view(view_id: int):
    db.x("DELETE FROM views WHERE id=?", (view_id,))
    return views()


@app.post("/api/categories/rename")
def rename_category(body: dict = Body(...)):
    ids = [r["id"] for r in db.q("SELECT id FROM videos WHERE category=?", (body["from"],))]
    for vid in ids:
        db.set_field(vid, "category", body["to"])
    return {"updated": len(ids)}


# ---------------- stats, jobs, settings ----------------
@app.get("/api/stats")
def stats():
    n = lambda cond, name: f"COUNT(CASE WHEN {cond} THEN 1 END) {name}"
    r = db.q("SELECT " + ", ".join([  # one pass over the table instead of ten
        n("blocked=0 AND inbox IS NULL", "total"), n("inbox IS NOT NULL", "inbox"), n("file_path IS NOT NULL", "local"), n("rating>0", "rated"),
        n("file_path IS NOT NULL AND status='new' AND inbox IS NULL", "unrated_local"),
        n("later_at IS NOT NULL AND inbox IS NULL AND blocked=0", "later"), n("wl_at IS NOT NULL AND inbox IS NULL AND blocked=0", "watchlist"),
        n("status='new' AND inbox IS NULL AND blocked=0 AND later_at IS NULL", "to_sort"),
        n("status='rejected'", "rejected"), n("status='kept'", "kept")]) + " FROM videos", one=True)
    return {
        **dict(r),
        "clips": db.q("SELECT COUNT(*) FROM clips", one=True)[0],
        **_to_delete(),
    }


def _to_delete():
    """Files whose keep level says link only (or Not for me): waiting in Storage analyser → To delete."""
    cfg = keep.config()
    nofile = {l["key"] for l in cfg["levels"] if not l.get("file")}
    n = b = 0
    for r in db.q("SELECT keep, favorite, status, rating, size FROM videos WHERE file_path IS NOT NULL AND favorite=0"):
        v = dict(r)
        if keep.effective(v, cfg) in nofile or v["status"] == "rejected":
            n += 1
            b += v.get("size") or 0
    return {"to_delete": n, "to_delete_bytes": b}


@app.get("/api/jobs")
def jobs():
    dl = [dict(r) for r in db.q("SELECT d.*, v.title FROM downloads d LEFT JOIN videos v ON v.id=d.video_id "
                                "ORDER BY d.id DESC LIMIT 15")]
    return {"media": media.state, "downloads": dl, "meta": meta.state, "storage": storage.state,
            "orphans": orphans.state, "organize": organize.state, "chrome": _chrome_state,
            "reencode": keep.reencode_state, "health": keep.health_state, "speech": speech.state, "visual": visual.state, "discover": discover.state}


@app.post("/api/downloads")
def add_download(body: dict = Body(...)):
    url = body["url"]
    hit = blocked(body.get("title"), url)
    if hit:
        raise HTTPException(403, f"Blocked by safety filter ({hit})")
    return {"id": downloads.enqueue(url, body.get("video_id"), body.get("fmt"))}


@app.post("/api/downloads/formats")
def download_formats(body: dict = Body(...)):
    try:
        out = downloads.formats(body["url"])
    except Exception as e:
        raise HTTPException(502, f"Couldn't read the sizes from that page: {str(e)[:160]}")
    out["free"] = storage._free(db.setting("download_dir"))
    v = db.get_video(body["video_id"]) if body.get("video_id") else None
    out["default"] = keep.quality_for(v) if v else (db.setting("download_quality") or "1080")
    lv = keep.level(keep.effective(v) or "") if v else None
    out["level"] = lv["label"] if lv else None
    return out


@app.get("/api/storage/analyse")
def storage_analyse():
    return storage.analyse()


@app.post("/api/storage/delete-files")
def storage_delete(body: dict = Body(...)):
    return storage.delete_files(body.get("ids", []))


@app.get("/api/dlwatch")
def dlwatch_state():
    return {"dir": str(dlwatch.folder()), "on": dlwatch.enabled(), **dlwatch.state}


@app.post("/api/dlwatch/add")
def dlwatch_add(body: dict = Body(...)):
    try:
        return dlwatch.add(body["path"], body.get("video_id"))
    except (FileNotFoundError, KeyError) as e:
        raise HTTPException(404, str(e))
    except OSError as e:  # e.g. still open in the browser
        raise HTTPException(409, f"Couldn't move it yet: {str(e)[:120]}")


@app.post("/api/dlwatch/dismiss")
def dlwatch_dismiss(body: dict = Body(...)):
    dlwatch.dismiss(body["path"])
    return {"ok": True}


@app.post("/api/dlwatch/settings")
def dlwatch_settings(body: dict = Body(...)):
    if "dir" in body:
        if not Path(body["dir"]).is_dir():
            raise HTTPException(400, "That folder doesn't exist")
        db.set_setting("dlwatch_dir", body["dir"])
    if "on" in body:
        db.set_setting("dlwatch_on", "1" if body["on"] else "0")
    dlwatch.kick()
    return {"dir": str(dlwatch.folder()), "on": dlwatch.enabled()}


@app.post("/api/downloads/{did}/retry")
def download_retry(did: int):
    d = db.q("SELECT * FROM downloads WHERE id=?", (did,), one=True)
    if not d:
        raise HTTPException(404)
    db.x("DELETE FROM downloads WHERE id=?", (did,))
    return {"id": downloads.enqueue(d["url"], d["video_id"], d["fmt"])}


@app.post("/api/downloads/{did}/cancel")
def cancel_download(did: int):
    return {"ok": True, "partials_removed": downloads.cancel(did)}


@app.delete("/api/downloads/{did}")
def remove_download(did: int):
    downloads.remove(did)
    return {"ok": True}


@app.post("/api/downloads/clear")
def clear_downloads():
    db.x("DELETE FROM downloads WHERE status IN ('done','failed','cancelled','blocked')")
    return {"ok": True}


@app.post("/api/ytdlp/update")
def ytdlp_update():
    """Sites change often; the newest yt-dlp build usually fixes broken downloads."""
    r = subprocess.run([sys.executable, "-m", "pip", "install", "-q", "-U", "--pre", "yt-dlp[default]"],
                       capture_output=True, timeout=300, creationflags=NO_WINDOW)
    v = subprocess.run([sys.executable, "-m", "yt_dlp", "--version"], capture_output=True, text=True,
                       creationflags=NO_WINDOW).stdout.strip()
    return {"ok": r.returncode == 0, "version": v}


@app.get("/api/settings")
def get_settings():
    return {r["key"]: r["value"] for r in db.q("SELECT * FROM settings")}


@app.post("/api/settings/beacon")
async def settings_beacon(request: Request):
    """navigator.sendBeacon on window close (plain-text JSON body)."""
    try:
        body = json.loads((await request.body()).decode("utf-8"))
        for k, v in body.items():
            if k == "ui_prefs":
                db.set_setting(k, v if isinstance(v, str) else json.dumps(v))
    except Exception:  # noqa: BLE001
        pass
    return {"ok": True}


@app.put("/api/settings")
def put_settings(body: dict = Body(...)):
    for k, v in body.items():
        db.set_setting(k, v if isinstance(v, str) else json.dumps(v))
    return get_settings()


@app.post("/api/rescan")
def rescan():
    res = importer.rescan()
    media.kick()
    return res


@app.post("/api/import")
def do_import(body: dict = Body(default={})):
    res = importer.import_xlsx(Path(body.get("path") or DEFAULT_XLSX))
    media.kick()
    return res


@app.get("/api/export.xlsx")
def export():
    from openpyxl import Workbook
    custom = fields()
    cols = ["id", "title", "category", "tags", "performers", "studio", "site", "url", "status", "rating",
            "note", "duration", "height", "last_visit", "times_opened", "file_path"]
    wb = Workbook()
    ws = wb.active
    ws.title = "Library"
    ws.append(cols + [f["name"] for f in custom])
    for v in videos():
        row = [", ".join(v[c]) if c == "tags" else v[c] for c in cols]
        row += [json.dumps(v["custom"].get(f["key"])) if isinstance(v["custom"].get(f["key"]), list)
                else v["custom"].get(f["key"]) for f in custom]
        ws.append(row)
    out = db.DATA / "export.xlsx"
    wb.save(out)
    return FileResponse(out, filename="afterhours-library.xlsx")


# ---------------- built-in browser ----------------
@app.post("/api/browser/page")
def browser_page(body: dict = Body(...)):
    """Called by the app's browser on every page load. Returns what we know about the page and its links."""
    url = body.get("url", "")
    key = db.url_key(url)
    title = body.get("ogTitle") or body.get("title")
    hit = blocked(title, body.get("keywords"), url)
    v = db.q("SELECT * FROM videos WHERE url_key=?", (key,), one=True)
    recorded = 0
    if body.get("isVideo") and not hit:
        last = db.q("SELECT at FROM visits WHERE url_key=? ORDER BY id DESC LIMIT 1", (key,), one=True)
        if not last or last["at"][:13] != db.now()[:13]:  # one visit row per page per hour
            db.x("INSERT INTO visits(url,title,video_id,at,url_key) VALUES(?,?,?,?,?)",
                 (url, title, v["id"] if v else None, db.now(), key))
            if v:
                db.x("UPDATE videos SET last_visit=?, times_opened=times_opened+1 WHERE id=?", (db.now()[:16], v["id"]))
        related = [r for r in body.get("related", []) if not blocked(r.get("title"), r.get("url"))]
        recorded = finds.record(url, related)
    links = {}
    keys = {}
    for href in body.get("links", [])[:600]:
        keys.setdefault(db.url_key(href), []).append(href)
    if keys:
        marks = ",".join("?" * len(keys))
        for r in db.q(f"SELECT id,status,rating,file_path,url_key,wl_at FROM videos WHERE url_key IN ({marks})", tuple(keys)):
            st = "watchlist" if r["wl_at"] and r["status"] != "rejected" else r["status"]  # browser badge
            for href in keys[r["url_key"]]:
                links[href] = {"id": r["id"], "status": st, "rating": r["rating"], "local": bool(r["file_path"])}
        extra = finds.link_status([k for k in keys if not any(h in links for h in keys[k])])
        for k, info in extra.items():
            for href in keys[k]:
                links[href] = info
    cand = db.q("SELECT status FROM candidates WHERE key=?", (key,), one=True)
    return {"video": db.row_to_dict(v) if v else None, "blocked": hit, "links": links,
            "recorded": recorded, "in_basket": bool(cand and cand["status"] == "basket"),
            "basket_count": db.q("SELECT COUNT(*) FROM candidates WHERE status='basket'", one=True)[0]}


# ---------------- finds: basket + suggestion pool ----------------
@app.get("/api/finds")
def finds_list(kind: str = "basket"):
    rows = finds.listing(kind)
    for r in rows:  # taste: theme keywords in the title (Phase 2)
        r["match"], r["match_themes"] = taste.score_text(r.get("title") or "")
    if kind == "suggested":
        rows.sort(key=lambda r: (r["strong"], r["match"] or 0, r["score"]), reverse=True)
    return rows


@app.get("/api/finds/stats")
def finds_stats():
    return finds.pool_stats()


@app.post("/api/finds/basket")
def finds_basket(body: dict = Body(...)):
    hit = blocked(body.get("title"), body.get("url"))
    if hit:
        raise HTTPException(403, f"Blocked by safety filter ({hit})")
    if db.q("SELECT 1 FROM videos WHERE url_key=?", (db.url_key(body["url"]),), one=True):
        return {"ok": True, "already": "library"}
    finds.add_basket(body)
    return {"ok": True}


@app.post("/api/finds/status")
def finds_status(body: dict = Body(...)):
    finds.set_status(body.get("key") or db.url_key(body["url"]), body["status"])
    return {"ok": True}


@app.post("/api/finds/promote")
def finds_promote(body: dict = Body(...)):
    """Move a basket/suggested item into the library: save, watchlist, download or reject."""
    c = db.q("SELECT * FROM candidates WHERE key=?", (body["key"],), one=True)
    if not c:
        raise HTTPException(404)
    action = body.get("action", "save")
    status = {"watchlist": "watchlist", "reject": "reject"}.get(action)
    v = browser_save({"url": c["url"], "title": c["title"], "duration": c["duration"], "image": c["thumb"],
                      "status": status})
    if action == "download":
        downloads.enqueue(c["url"], v["id"])
    return v


@app.post("/api/finds/prune")
def finds_prune(body: dict = Body(default={})):
    return {"removed": finds.prune(force=bool(body.get("force")))}


@app.post("/api/browser/save")
def browser_save(body: dict = Body(...)):
    url = body["url"]
    hit = blocked(body.get("title"), body.get("tags"), url)
    if hit:
        raise HTTPException(403, f"Blocked by safety filter ({hit})")
    r = db.q("SELECT id FROM videos WHERE url_key=?", (db.url_key(url),), one=True)
    if r:
        vid = r["id"]
    else:
        vid = db.next_id()
        db.x("""INSERT INTO videos(id,title,short_title,category,tags,site,url,url_key,status,duration,remote_thumb,
                 last_visit,times_opened,custom,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
             (vid, body.get("title") or url, body.get("title"), "Other", json.dumps(body.get("tags") or []),
              db.site_of(url), url, db.url_key(url), "new", body.get("duration"), body.get("image"),
              db.now()[:16], 1, "{}", db.now(), db.now()))
        db.log(vid, "found", {"source": "browser"})
    db.x("UPDATE candidates SET status='promoted' WHERE key=?", (db.url_key(url),))
    if body.get("status"):
        _decide(vid, body["status"])
    return db.get_video(vid)


# ---------------- add links from anywhere ----------------
URL_RX = re.compile(r"https?://[^\s<>\"'`|,]+", re.I)


def _parse_links(text):
    out, seen = [], set()
    for m in URL_RX.finditer(text or ""):
        url = m.group(0).rstrip(").,;:!?]}'\"")
        key = db.url_key(url)
        if not key or key in seen:
            continue
        seen.add(key)
        r = db.q("SELECT id,title,status FROM videos WHERE url_key=?", (key,), one=True)
        hit = blocked(url)
        out.append({"url": url, "site": db.site_of(url), "state": "blocked" if hit else ("have" if r else "new"),
                    "id": r["id"] if r else None, "title": r["title"] if r else None,
                    "status": r["status"] if r else None, "reason": hit})
    return out


@app.post("/api/links/parse")
def links_parse(body: dict = Body(...)):
    return _parse_links(body.get("text", ""))


@app.post("/api/links/add")
def links_add(body: dict = Body(...)):
    items = [i for i in _parse_links("\n".join(body.get("urls", []))) if i["state"] == "new"]
    added = []
    for i in items:
        vid = db.next_id()
        db.x("""INSERT INTO videos(id,title,category,tags,site,url,url_key,status,custom,created_at,updated_at)
                VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
             (vid, i["url"], (body.get("category") if body.get("category") not in (None, "__auto") else "Other"),
              json.dumps(body.get("tags") or []), i["site"], i["url"],
              db.url_key(i["url"]), "new", "{}", db.now(), db.now()))
        if body.get("status") in ("watchlist", "later"):  # lists are marks now, not statuses
            folders.set_list(vid, body["status"], True)
        if body.get("category") in (None, "__auto"):
            db.x("UPDATE videos SET cat_auto=1 WHERE id=?", (vid,))
        db.log(vid, "found", {"source": body.get("source") or "pasted"})
        added.append(vid)
    meta.kick()
    return {"added": added}


@app.post("/api/meta/retry")
def meta_retry():
    meta.retry_failed()
    return {"ok": True}


@app.post("/api/meta/retry-vpn")
def meta_retry_vpn():
    """After turning a VPN on: try every link set aside as 'needs VPN' again."""
    return {"queued": meta.retry_unreachable()}


@app.post("/api/videos/{vid}/refetch")
def video_refetch(vid: str):
    """Get this video's picture and details again, now."""
    if not db.get_video(vid):
        raise HTTPException(404)
    return {"result": meta.refetch(vid), "video": db.get_video(vid)}


# ---------------- storage: where the Afterhours folder lives ----------------
@app.get("/api/storage")
def storage_summary():
    return storage.summary()


@app.post("/api/storage/plan")
def storage_plan(body: dict = Body(...)):
    return storage.plan(body["parent"], bool(body.get("gather")))


@app.post("/api/storage/move")
def storage_move(body: dict = Body(...)):
    try:
        return storage.start_move(body["parent"], bool(body.get("gather")))
    except RuntimeError as e:
        raise HTTPException(409, str(e))


@app.post("/api/storage/open")
def storage_open():
    path = db.setting("download_dir")
    Path(path).mkdir(parents=True, exist_ok=True)
    os.startfile(path)
    return {"ok": True}


# ---------------- trail + Chrome sync ----------------
@app.post("/api/chrome/sync")
def chrome_sync():
    try:
        return trail.sync_chrome()
    except FileNotFoundError as e:
        raise HTTPException(404, str(e))


@app.post("/api/trail")
def trail_add(body: dict = Body(...)):
    return {"recorded": trail.record(body.get("from"), body.get("to"), body.get("source") or "app")}


@app.get("/api/trail/starts")
def trail_starts():
    return {"stats": trail.stats(), "starts": trail.best_starts()}


@app.get("/api/trail/{vid}")
def trail_of(vid: str):
    return trail.neighbours(vid)


# ---------------- library tools: tags, find & replace, CSV ----------------
@app.get("/api/tags")
def tags_list():
    c = {}
    for r in db.q("SELECT tags FROM videos WHERE status!='rejected'"):
        for t in json.loads(r["tags"] or "[]"):
            c[t] = c.get(t, 0) + 1
    return sorted([{"tag": k, "count": v} for k, v in c.items()], key=lambda x: (-x["count"], x["tag"].lower()))


@app.post("/api/tags/rename")
def tags_rename(body: dict = Body(...)):
    """Rename a tag everywhere. If the new name already exists, the two are merged. Empty new name deletes it."""
    old, new = body["from"], (body.get("to") or "").strip()
    n = 0
    for r in db.q("SELECT id,tags FROM videos"):
        tags = json.loads(r["tags"] or "[]")
        if not any(t.lower() == old.lower() for t in tags):
            continue
        out = []
        for t in tags:
            t2 = new if t.lower() == old.lower() else t
            if t2 and t2.lower() not in {x.lower() for x in out}:
                out.append(t2)
        db.x("UPDATE videos SET tags=?, updated_at=? WHERE id=?", (json.dumps(out), db.now(), r["id"]))
        n += 1
    db.log(None, "tags_rename", {"from": old, "to": new, "videos": n})
    return {"changed": n}


TEXT_FIELDS = {"title", "short_title", "performers", "studio", "note", "category"}


@app.post("/api/replace")
def find_replace(body: dict = Body(...)):
    field, find, repl = body["field"], body["find"], body.get("replace", "")
    if field not in TEXT_FIELDS or not find:
        raise HTTPException(400, "Pick a text field and something to find")
    rx = re.compile(re.escape(find), re.I)
    ids = body.get("ids")
    rows = db.q(f"SELECT id,{field} v FROM videos WHERE {field} LIKE ?", (f"%{find}%",))
    n = 0
    for r in rows:
        if ids and r["id"] not in ids:
            continue
        new = rx.sub(repl, r["v"] or "")
        if body.get("preview"):
            n += 1
            continue
        if new != r["v"]:
            db.set_field(r["id"], field, new)
            n += 1
    return {"matched": n}


@app.get("/api/export.csv")
def export_csv():
    import csv, io
    fields = [dict(f) for f in db.q("SELECT key,name FROM fields ORDER BY position")]
    cols = ["id", "title", "category", "tags", "site", "url", "duration", "status", "rating", "note", "performers",
            "studio", "file_path", "views", "link_status", "last_visit"]
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(cols + [f["name"] for f in fields])
    for r in db.q("SELECT * FROM videos ORDER BY id"):
        v = db.row_to_dict(r)
        w.writerow([", ".join(v[c]) if c == "tags" else v.get(c) for c in cols] + [v["custom"].get(f["key"]) for f in fields])
    from fastapi.responses import Response
    return Response(buf.getvalue().encode("utf-8-sig"), media_type="text/csv",
                    headers={"Content-Disposition": "attachment; filename=afterhours-library.csv"})


# ---------------- Chrome inbox, orphan files, folder organising ----------------
@app.get("/api/chrome/inbox")
def chrome_inbox():
    return _chrome_state


@app.post("/api/chrome/dismiss")
def chrome_dismiss(body: dict = Body(...)):
    keys = set(json.loads(db.setting("chrome_dismissed") or "[]")) | {db.url_key(u) for u in body.get("urls", [])}
    db.set_setting("chrome_dismissed", json.dumps(sorted(keys)))
    _chrome_state["new"] = [u for u in _chrome_state["new"] if db.url_key(u["url"]) not in keys]
    return {"ok": True}


@app.get("/api/orphans")
def orphans_list():
    fs = orphans.orphan_files()
    return {"count": len(fs), "bytes": sum(f.stat().st_size for f in fs), "sample": [f.name for f in fs[:8]], "job": orphans.state}


@app.post("/api/orphans/import")
def orphans_import(body: dict = Body(default={})):
    try:
        orphans.start(search_sites=body.get("search", True))
    except RuntimeError as e:
        raise HTTPException(409, str(e))
    return {"ok": True}


@app.get("/api/series/suggest")
def series_suggest():
    return organize.suggest_series()


@app.post("/api/series/set")
def series_set(body: dict = Body(...)):
    return organize.set_series(body["ids"], body.get("name"))


@app.post("/api/organize/plan")
def organize_plan(body: dict = Body(default={})):
    return organize.plan(body.get("scheme", "category_series"))


@app.post("/api/organize/run")
def organize_run(body: dict = Body(default={})):
    try:
        organize.start(body.get("scheme", "category_series"))
    except RuntimeError as e:
        raise HTTPException(409, str(e))
    return {"ok": True}


# ---------------- keep levels ----------------
@app.get("/api/keep")
def keep_get():
    return keep.config()


@app.put("/api/keep")
def keep_put(body: dict = Body(...)):
    try:
        return keep.save(body)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/api/storage/shrink")
def storage_shrink(body: dict = Body(...)):
    return keep.shrink(body.get("ids", []), body.get("method", "auto"))


@app.post("/api/keep/health")
def keep_health():
    threading.Thread(target=keep.link_health, args=(True,), daemon=True).start()
    return {"ok": True}


# ---------------- taste engine (Phase 2) ----------------
_taste_cache = {"key": None, "data": None}


def _taste_key():
    a = db.q("SELECT MAX(updated_at), COUNT(*), SUM(rating), SUM(favorite) FROM videos", one=True)
    b = db.q("SELECT COUNT(*), MAX(at) FROM video_themes", one=True)
    c = db.q("SELECT COUNT(*), GROUP_CONCAT(level||keywords||unless||examples) FROM themes", one=True)
    e = db.q("SELECT MAX(id) FROM events", one=True)  # updated_at only has whole seconds: two quick edits would look like one
    return (tuple(a), tuple(b), hash(c[1]), c[0], e[0])


_bot_timer = [None]


def _sync_bot_soon():
    """Rewrite the bot's taste notes once, 20 s after the last change (it reads the whole library, ~0.7 s)."""
    if _bot_timer[0]:
        _bot_timer[0].cancel()
    t = _bot_timer[0] = threading.Timer(20, lambda: _sync_bot_safe(_taste_cache["data"]["scores"]))
    t.daemon = True
    t.start()


def _sync_bot_safe(scores):
    try:
        adapt.sync_bot(scores)
    except Exception as e:  # noqa: BLE001
        print("bot sync failed", e, flush=True)


_taste_busy = threading.Lock()
_taste_compute = threading.Lock()


def _taste_refresh_bg():
    if _taste_busy.acquire(blocking=False):
        def run():
            try:
                taste_data()
            finally:
                _taste_busy.release()
        threading.Thread(target=run, daemon=True).start()


def taste_data(stale_ok=False):
    """stale_ok: return the last scores at once and refresh in the background (big libraries: ~3 s per compute)."""
    k = _taste_key()
    if _taste_cache["key"] != k and stale_ok and _taste_cache["data"] is not None:
        _taste_refresh_bg()
        return _taste_cache["data"]  # last scores at once; the new ones follow in a moment
    if _taste_cache["key"] != k:
        # nothing computed yet since the app started (or the caller needs fresh numbers): compute now, never answer "empty"
        with _taste_compute:
            k = _taste_key()  # may have moved on while waiting for another compute
            if _taste_cache["key"] != k:
                s = taste.compute()
                _taste_cache.update(key=k, data={"scores": s, "accuracy": taste.accuracy(s), "stats": taste.theme_stats(s)})
                _sync_bot_soon()  # bot reads the new taste
    return _taste_cache["data"]


@app.get("/api/taste")
def taste_get():
    d = taste_data()
    return {"themes": taste.themes(), "accuracy": d["accuracy"], "stats": d["stats"], "rules": taste.rules(),
            "drift": adapt.drift(d["scores"]), "half_life": adapt.half_life()}


@app.post("/api/taste/drift/dismiss")
def taste_drift_dismiss(body: dict = Body(...)):
    adapt.dismiss(body["key"])
    return {"ok": True}


@app.post("/api/taste/half-life")
def taste_half_life(body: dict = Body(...)):
    db.set_setting("taste_half_life", str(int(body["days"])))
    _taste_cache["key"] = None
    return {"half_life": adapt.half_life()}


@app.get("/api/taste/scores")
def taste_scores(fresh: int = 0, rev: int | None = None):
    """fresh=1: wait for up-to-date scores (after an edit); else the last ones at once.
    rev: the version the app already has. Unchanged scores then come back as just {rev, same}."""
    s = taste_data(stale_ok=not fresh)["scores"]
    lib = {r["id"] for r in db.q("SELECT id FROM videos WHERE inbox IS NULL")}
    s = {k: v for k, v in s.items() if k in lib}  # the Inbox gets its % through /api/inbox
    if rev is None:
        return fast(s)
    now_rev = zlib.crc32(json.dumps(s, separators=(",", ":")).encode())
    return {"rev": now_rev, "same": True} if now_rev == rev else fast({"rev": now_rev, "scores": s})


@app.post("/api/taste/themes")
def taste_theme_save(body: dict = Body(...)):
    try:
        return taste.save_theme(body)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.delete("/api/taste/themes/{tid}")
def taste_theme_delete(tid: int):
    return taste.delete_theme(tid)


@app.post("/api/taste/tag")
def taste_tag(body: dict = Body(...)):
    taste.tag_video(body["video_id"], int(body["theme_id"]), body.get("on"))
    _taste_refresh_bg()  # match % catches up in a few seconds
    return taste.themes_for(body["video_id"])


@app.put("/api/taste/rules")
def taste_rules_put(body: dict = Body(...)):
    return taste.save_rules(body.get("rules", []))


@app.post("/api/taste/rules/run")
def taste_rules_run():
    return {"moved": taste.apply_rules(taste_data()["scores"])}


@app.get("/api/categories")
def categories_get():
    return fast({"taxonomy": categories.taxonomy(site=True), "counts": categories.counts(), "inbox_counts": categories.counts(inbox=True),
            "state": categories.state, "visual": categories._visual_cfg(), "groups": categories.GROUP_ORDER,
            "other": db.q("SELECT COUNT(*) FROM videos WHERE inbox IS NULL AND blocked=0 AND status!='rejected' AND category='Other'", one=True)[0]})


@app.post("/api/videos/{vid}/cats")
def video_cat(vid: str, body: dict = Body(...)):
    """on: true = yes · false = no (never add it automatically) · null = back to automatic"""
    cat = (body.get("cat") or "").strip()[:60]
    if not cat:
        raise HTTPException(400, "A category needs a name")
    if body.get("on") is True and cat not in {c["name"] for c in categories.taxonomy(site=True)}:
        db.x("INSERT OR IGNORE INTO custom_cats(name,grp,words,at) VALUES(?,?,?,?)", (cat, "Your categories", "", db.now()))  # typed a new one
    return categories.set_cat(vid, cat, body.get("on"))


@app.post("/api/categories/sort")
def categories_sort(body: dict = Body(default={})):
    threading.Thread(target=lambda: categories.sort_videos(force=bool(body.get("all"))), daemon=True).start()
    return {"ok": True}


@app.post("/api/categories/calibrate")
def categories_calibrate():
    return categories.calibrate()


@app.put("/api/categories/visual")
def categories_visual(body: dict = Body(...)):
    cfg = categories._visual_cfg()
    if body["cat"] in cfg:
        cfg[body["cat"]]["on"] = bool(body.get("on"))
        db.set_setting("cats_visual", json.dumps(cfg))
        categories._vis["key"] = None
    return cfg


@app.put("/api/categories/words")
def categories_words(body: dict = Body(...)):
    """Change the words a category is found by. Empty = back to the built-in words."""
    name, words = body["name"], (body.get("words") or "").strip()
    if db.q("SELECT 1 FROM custom_cats WHERE name=?", (name,), one=True):
        db.x("UPDATE custom_cats SET words=? WHERE name=?", (words, name))
    else:
        over = categories._overrides()
        if words:
            over[name] = words
        else:
            over.pop(name, None)
        db.set_setting("cat_words", json.dumps(over))
    db.x("UPDATE videos SET cats_at=NULL")
    categories.kick()
    return categories.taxonomy()


@app.post("/api/categories/custom")
def categories_custom(body: dict = Body(...)):
    name = (body.get("name") or "").strip()
    if not name or name in {c["name"] for c in categories.taxonomy(site=True)}:
        raise HTTPException(400, "That category already exists" if name else "Give it a name")
    db.x("INSERT INTO custom_cats VALUES(?,?,?,?)", (name, body.get("group") or "Your categories", (body.get("words") or "").strip(), db.now()))
    db.x("UPDATE videos SET cats_at=NULL")
    categories.kick()
    return categories.taxonomy()


@app.delete("/api/categories/custom/{name}")
def categories_custom_del(name: str):
    db.x("DELETE FROM custom_cats WHERE name=?", (name,))
    db.x("DELETE FROM video_cats WHERE cat=? AND src NOT IN ('manual')", (name,))
    return categories.taxonomy()


@app.get("/api/categories/suggest")
def categories_suggest():
    out = []
    for r in db.q("SELECT id,title,tags,category FROM videos WHERE (category='Other' OR category IS NULL OR category='') AND status!='rejected'"):
        g = meta.guess_category(r["title"], json.loads(r["tags"] or "[]"))
        if g:
            out.append({"id": r["id"], "title": r["title"], "suggested": g})
    return out


# ---------------- Phase 3: transcripts, visual, watching ----------------
@app.get("/api/speech")
def speech_get():
    return {"state": speech.state, "settings": speech.settings(), "stats": speech.stats()}


@app.put("/api/speech")
def speech_put(body: dict = Body(...)):
    for k in ("enabled", "model", "scope", "threads", "order", "min_len", "max_len"):
        if k in body:
            val = body[k]
            db.set_setting(f"speech_{k}", ("1" if val else "0") if k == "enabled" else str(val))
    if "paused" in body:
        speech.pause(body["paused"])
    speech.kick()
    return speech_get()


@app.get("/api/speech/search")
def speech_search(q: str):
    return speech.search(q)


@app.get("/api/speech/queue")
def speech_queue_view():
    return speech.queue_view()


@app.post("/api/speech/queue/act")
def speech_queue_act(body: dict = Body(...)):
    """action: top | order | bottom | auto | skip | unskip | retry | redo | forget · ids: [video ids]"""
    try:
        return speech.act(body.get("action"), body.get("ids") or [])
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/api/speech/{vid}")
def speech_of(vid: str):
    return speech.get(vid)


@app.put("/api/speech/{vid}")
def speech_save(vid: str, body: dict = Body(...)):
    """Save an edited transcript (lines with start/end/text; empty lines are dropped)."""
    try:
        return speech.save_edit(vid, body.get("segments") or [])
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/api/speech/{vid}/srt-next-to-video")
def speech_srt_export(vid: str):
    p = speech.write_srt(vid, next_to_video=True)
    if not p:
        raise HTTPException(404, "No transcript or no file")
    return {"file": str(p)}


@app.post("/api/speech/{vid}/queue")
def speech_queue(vid: str):
    speech.queue_first(vid)
    return {"ok": True}


@app.get("/api/visual/similar/{vid}")
def visual_similar(vid: str, k: int = 12):
    return visual.similar(vid, k)


@app.get("/api/visual/search")
def visual_search(q: str):
    if not visual.available():
        raise HTTPException(503, "Visual model not downloaded")
    return visual.search_text(q)


@app.get("/api/visual/duplicates")
def visual_duplicates():
    return visual.duplicates()


@app.get("/api/watch/{vid}")
def watch_of(vid: str):
    return watch.summary(vid)


# ---------------- Phase 4: discovery + Ask ----------------
@app.get("/api/discover")
def discover_get():
    return {"shelf": discover.shelf(), "state": discover.state, "settings": discover.settings(), "due": len(discover.sources_due())}


@app.put("/api/discover")
def discover_put(body: dict = Body(...)):
    for k, name in (("enabled", "discover_enabled"), ("min_rating", "discover_min"), ("per_day", "discover_per_day"), ("refresh_days", "discover_refresh")):
        if k in body:
            db.set_setting(name, ("1" if body[k] else "0") if k == "enabled" else str(int(body[k])))
    return discover_get()


@app.post("/api/discover/run")
def discover_run():
    if not discover.state["running"]:
        threading.Thread(target=discover.run_once, daemon=True).start()
    return {"ok": True}


@app.get("/api/ask")
def ask_get(q: str):
    return ask.run(q, taste_data()["scores"])


# ---------------- move to another laptop ----------------
@app.get("/api/backup")
def backup_status():
    return backup.status()


@app.post("/api/backup/export")
def backup_export(body: dict = Body(...)):
    try:
        return backup.export(body["folder"])
    except RuntimeError as e:
        raise HTTPException(400, str(e))


@app.post("/api/backup/inspect")
def backup_inspect(body: dict = Body(...)):
    try:
        return backup.inspect(body["file"])
    except Exception as e:  # noqa: BLE001
        raise HTTPException(400, str(e))


@app.post("/api/backup/restore")
def backup_restore(body: dict = Body(...)):
    """Stages the backup; the shell restarts the app and it's swapped in before the database opens."""
    try:
        return backup.stage_restore(body["file"])
    except Exception as e:  # noqa: BLE001
        raise HTTPException(400, str(e))


@app.post("/api/backup/relink")
def backup_relink(body: dict = Body(...)):
    r = backup.relink(body["folder"])
    media.kick()
    return r


@app.post("/api/backup/restored-seen")
def backup_restored_seen():
    f = db.DATA / "restored.flag"
    if f.exists():
        f.unlink()
    return {"ok": True}


# ---------------- Inbox (big imports) ----------------
@app.get("/api/inbox")
def inbox_list(sort: str = "seen", site: str = "", q: str = "", min_seen: int = 0, unsure: int = 0, dead: str = "hide",
               offset: int = 0, limit: int = 60, cat: str = ""):
    return fast(inbox.listing({"sort": sort, "site": site, "q": q, "min_seen": min_seen, "unsure": unsure, "dead": dead, "cat": cat,
                          "offset": offset, "limit": min(limit, 200)}, taste_data(stale_ok=True)["scores"]))


@app.get("/api/inbox/cats")
def inbox_cats():
    """Inbox Categories view: each category with its count and 4 pictures."""
    return fast(inbox.cat_tiles())


@app.get("/api/inbox/stats")
def inbox_stats():
    return inbox.stats()


@app.get("/api/inbox/opera/preview")
def inbox_opera_preview():
    try:
        return inbox.preview()
    except FileNotFoundError:
        raise HTTPException(404, "Opera profile not found on this laptop")


@app.post("/api/inbox/opera/import")
def inbox_opera_import(body: dict = Body(default={})):
    if inbox.state["running"]:
        raise HTTPException(409, "Import already running")
    threading.Thread(target=inbox.run_import, args=(body.get("skip_sites") or [],), daemon=True).start()
    return {"ok": True}


@app.post("/api/inbox/act")
def inbox_act(body: dict = Body(...)):
    f = body.get("filter")
    r = inbox.act(body.get("ids") or [], body["action"], f if f is not None and not body.get("ids") else None)
    return r


# ---------------- folders ----------------
@app.get("/api/folders/short-links")
def folders_short_links(max_secs: int = 240):
    return folders.short_links(max_secs)


@app.get("/api/folders")
def folders_list():
    return folders.all_folders()


@app.post("/api/folders")
def folders_create(body: dict = Body(...)):
    try:
        fid = folders.create(body.get("name"), body.get("color"))
    except ValueError as e:
        raise HTTPException(400, str(e))
    if body.get("ids"):
        folders.put(fid, body["ids"], True)
    return next(f for f in folders.all_folders() if f["id"] == fid)


@app.patch("/api/folders/{fid}")
def folders_update(fid: int, body: dict = Body(...)):
    try:
        folders.update(fid, body.get("name"), body.get("color"))
    except ValueError as e:
        raise HTTPException(400, str(e))
    return folders.all_folders()


@app.delete("/api/folders/{fid}")
def folders_delete(fid: int):
    try:
        folders.delete(fid)
    except KeyError:
        raise HTTPException(404)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"ok": True}


@app.post("/api/folders/{fid}/items")
def folders_items(fid: int, body: dict = Body(...)):
    if not db.q("SELECT 1 FROM folders WHERE id=?", (fid,), one=True):
        raise HTTPException(404)
    return {"n": folders.put(fid, body.get("ids") or [], body.get("on", True))}


# ---------------- PIN lock ----------------
def _pin_hash(pin, salt):
    return hashlib.pbkdf2_hmac("sha256", pin.encode(), salt.encode(), 200_000).hex()


@app.get("/api/pin")
def pin_info():
    return {"set": bool(db.setting("pin_hash")), "idle_min": int(db.setting("pin_idle") or 15)}


@app.post("/api/pin/check")
def pin_check(body: dict = Body(...)):
    h, salt = db.setting("pin_hash"), db.setting("pin_salt") or ""
    return {"ok": not h or _pin_hash(str(body.get("pin", "")), salt) == h}


@app.post("/api/pin/set")
def pin_set(body: dict = Body(...)):
    h, salt = db.setting("pin_hash"), db.setting("pin_salt") or ""
    if h and _pin_hash(str(body.get("old", "")), salt) != h:
        raise HTTPException(403, "Current PIN is wrong")
    if "pin" not in body:  # only changing the idle time
        if body.get("idle_min") is not None:
            db.set_setting("pin_idle", str(int(body["idle_min"])))
        return pin_info()
    new = str(body.get("pin") or "")
    if new and not re.fullmatch(r"\d{4,8}", new):
        raise HTTPException(400, "PIN must be 4–8 digits")
    if new:
        salt = os.urandom(8).hex()
        db.set_setting("pin_salt", salt)
        db.set_setting("pin_hash", _pin_hash(new, salt))
    else:
        db.set_setting("pin_hash", "")
    if body.get("idle_min") is not None:
        db.set_setting("pin_idle", str(int(body["idle_min"])))
    return pin_info()


# ---------------- review history (Previous / Next in Review) ----------------
@app.get("/api/review/history")
def review_history(limit: int = 400):
    """Videos you've already decided on, most recent decision last (oldest first)."""
    rows = db.q("""SELECT e.video_id id, MAX(e.id) eid, MAX(e.at) at,
                          MAX(CASE WHEN e.kind='rejected' AND json_extract(e.data,'$.recycled') IS NOT NULL THEN 1 ELSE 0 END) had_file
                   FROM events e WHERE e.kind IN ('rated','rejected') AND e.video_id IS NOT NULL
                   GROUP BY e.video_id ORDER BY eid DESC LIMIT ?""", (limit,))
    return [{"id": r["id"], "at": r["at"], "had_file": bool(r["had_file"])} for r in reversed(rows)]


# ---------------- private bot (Hermes "afterhours" profile) ----------------
BOT_CTX = db.DATA / "bot-context.md"


@app.get("/api/bot/context")
def bot_ctx_get():
    full = BOT_CTX.read_text(encoding="utf-8") if BOT_CTX.exists() else ""
    m = re.search(re.escape(adapt.START) + r".*?" + re.escape(adapt.END), full, re.S)
    return {"text": adapt.strip_auto(full) if full else "", "auto": m.group(0) if m else "", "path": str(BOT_CTX)}


@app.put("/api/bot/context")
def bot_ctx_put(body: dict = Body(...)):
    if BOT_CTX.exists():
        (db.BACKUPS).mkdir(parents=True, exist_ok=True)
        shutil.copy2(BOT_CTX, db.BACKUPS / "bot-context.prev.md")
    BOT_CTX.write_text(adapt.strip_auto(body.get("text", "")), encoding="utf-8")
    adapt.sync_bot(taste_data()["scores"])  # re-attach the live section
    return {"ok": True}


@app.get("/api/bot/search")
def bot_search(q: str = "", min_rating: int = 0, status: str = "", local: int = -1, category: str = "", limit: int = 20, fav: int = 0):
    out = []
    words = [w for w in q.lower().split() if w]
    for r in db.q("SELECT * FROM videos WHERE blocked=0 ORDER BY rating DESC, id"):
        v = db.row_to_dict(r)
        if min_rating and (v["rating"] or 0) < min_rating: continue
        if fav and not v.get("favorite"): continue
        if status and v["status"] != status: continue
        if not status and v["status"] == "rejected": continue
        if local == 1 and not v["file_path"]: continue
        if local == 0 and v["file_path"]: continue
        if category and (v["category"] or "").lower() != category.lower(): continue
        hay = f"{v['id']} {v['title']} {' '.join(v['tags'])} {v.get('performers') or ''} {v.get('studio') or ''} {v.get('note') or ''} {v.get('series') or ''} {v['category']}".lower()
        if words and not all(w in hay for w in words): continue
        out.append({k: v.get(k) for k in ("id", "title", "rating", "status", "category", "series", "performers", "note", "favorite")}
                   | {"tags": v["tags"][:8], "local": bool(v["file_path"]), "minutes": round((v["duration"] or 0) / 60)})
        if len(out) >= min(limit, 60): break
    return out


@app.get("/api/bot/summary")
def bot_summary():
    one = lambda s: db.q(s, one=True)[0]
    rs = {r["rating"]: r["n"] for r in db.q("SELECT rating, COUNT(*) n FROM videos WHERE rating>0 GROUP BY rating")}
    cats = [dict(r) for r in db.q("SELECT category, COUNT(*) n, ROUND(AVG(NULLIF(rating,0)),2) avg FROM videos WHERE status!='rejected' GROUP BY category ORDER BY n DESC LIMIT 10")]
    recent = [dict(r) for r in db.q("SELECT e.video_id, e.kind, e.at, v.title FROM events e LEFT JOIN videos v ON v.id=e.video_id WHERE e.kind IN ('rated','found','downloaded','rejected') ORDER BY e.id DESC LIMIT 10")]
    return {"videos": one("SELECT COUNT(*) FROM videos WHERE status!='rejected'"), "local": one("SELECT COUNT(*) FROM videos WHERE file_path IS NOT NULL"),
            "ratings": rs, "categories": cats, "tags_top": tags_list()[:20], "recent": recent}


# ---------------- static ----------------
db.MEDIA.mkdir(parents=True, exist_ok=True)
@app.middleware("http")
async def no_stale_ui(request, call_next):
    resp = await call_next(request)
    if request.url.path == "/" or request.url.path.endswith(".html"):
        resp.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"  # assets are hashed; the page isn't
    return resp


app.mount("/media", StaticFiles(directory=str(db.MEDIA)), name="media")
if UI_DIST.exists():
    app.mount("/", StaticFiles(directory=str(UI_DIST), html=True), name="ui")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=47321)
    a = ap.parse_args()
    db.conn()
    db.MEDIA.mkdir(parents=True, exist_ok=True)
    uvicorn.run(app, host="127.0.0.1", port=a.port, log_level="warning")
