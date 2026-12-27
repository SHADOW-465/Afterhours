"""Keep levels: what happens to each video's file. Fully customisable from Settings.

A level has: key, label, colour, file (keep a file?), quality (download quality for it).
The rating / heart suggests a level; the user's own choice (videos.keep) always wins.
"""
import json
import os
import re
import shutil
import subprocess
import threading
from pathlib import Path

import db

DEFAULT_LEVELS = [
    {"key": "forever", "label": "♥ Forever", "color": "#ff4d7d", "file": True, "quality": "best", "protect": True},
    {"key": "file", "label": "Keep file", "color": "#5fd38d", "file": True, "quality": "720"},
    {"key": "link", "label": "Link only", "color": "#8fb3ff", "file": False, "quality": None},
    {"key": "reject", "label": "Not for me", "color": "#ff5d5d", "file": False, "quality": None},
]
DEFAULT_MAP = {"fav": "forever", "5": "file", "4": "file", "3": "link", "2": "reject", "1": "reject", "0": ""}
QUAL_H = {"best": 99999, "1080": 1080, "720": 720, "480": 480, "360": 360, "smallest": 0}


def init():
    if "keep" not in {r[1] for r in db.q("PRAGMA table_info(videos)")}:
        db.x("ALTER TABLE videos ADD COLUMN keep TEXT")
    db.CORE_FIELDS.add("keep")


def config():
    return {"levels": json.loads(db.setting("keep_levels") or "null") or DEFAULT_LEVELS,
            "map": {**DEFAULT_MAP, **json.loads(db.setting("keep_map") or "{}")},
            "downgrade": db.setting("keep_downgrade") or "ask",   # ask | auto | never
            "suggest": db.setting("keep_suggest") or "show"}       # show | apply


def save(cfg):
    if "levels" in cfg:
        keys = [l["key"] for l in cfg["levels"]]
        if len(set(keys)) != len(keys) or not all(re.fullmatch(r"[a-z0-9_]{1,24}", k) for k in keys):
            raise ValueError("Each level needs a unique short key")
        db.set_setting("keep_levels", json.dumps(cfg["levels"]))
    if "map" in cfg:
        db.set_setting("keep_map", json.dumps(cfg["map"]))
    for k in ("downgrade", "suggest"):
        if k in cfg:
            db.set_setting(f"keep_{k}", cfg[k])
    return config()


def level(key, cfg=None):
    return next((l for l in (cfg or config())["levels"] if l["key"] == key), None)


def suggested(v, cfg=None):
    cfg = cfg or config()
    if v.get("favorite") and cfg["map"].get("fav"):
        return cfg["map"]["fav"]
    if v.get("status") == "rejected":
        return "reject" if level("reject", cfg) else None
    return cfg["map"].get(str(v.get("rating") or 0)) or None


def effective(v, cfg=None):
    return v.get("keep") or suggested(v, cfg)


def quality_for(v):
    """Download quality for this video: its level's quality, else the global default."""
    cfg = config()
    lv = level(effective(v, cfg) or "", cfg)
    return (lv or {}).get("quality") or db.setting("download_quality") or "1080"


def oversize(cfg=None):
    """Files bigger than their level needs (e.g. 1080p on a 720p level)."""
    cfg = cfg or config()
    out = []
    for r in db.q("SELECT * FROM videos WHERE file_path IS NOT NULL AND height IS NOT NULL"):
        v = db.row_to_dict(r)
        lv = level(effective(v, cfg) or "", cfg)
        if not lv or not lv.get("file") or not lv.get("quality"):
            continue
        cap = QUAL_H.get(str(lv["quality"]), 99999)
        if v["height"] > cap + 8 and not lv.get("protect"):
            out.append((v, int(cap)))
    return out


# ---------------- shrink: re-download smaller (or re-encode if the link is dead) ----------------
reencode_state = {"running": False, "current": None, "done": 0, "total": 0, "failed": []}
_rq = []


def shrink(ids, method="auto"):
    """Queue smaller copies. The old file is removed only after the new one is complete."""
    import downloads
    queued, reenc = [], []
    for vid in ids:
        v = db.get_video(vid)
        if not v or not v.get("file_path"):
            continue
        q = quality_for(v)
        h = QUAL_H.get(str(q), 720)
        alive = v.get("url") and v.get("link_status") not in ("dead",)
        if method == "download" or (method == "auto" and alive):
            downloads.enqueue(v["url"], vid, downloads.QUALITY.get(str(q), downloads.QUALITY["720"]), replace=v["file_path"])
            queued.append(vid)
        else:
            _rq.append((vid, h))
            reenc.append(vid)
    if reenc and not reencode_state["running"]:
        threading.Thread(target=_reencode_worker, daemon=True).start()
    return {"redownload": queued, "reencode": reenc}


def _reencode_worker():
    import media
    from send2trash import send2trash
    reencode_state.update(running=True, done=0, total=len(_rq), failed=[])
    while _rq:
        vid, h = _rq.pop(0)
        v = db.get_video(vid)
        src = Path(v["file_path"])
        reencode_state["current"] = src.name
        tmp = src.with_name(src.stem + f".{h}p.tmp.mp4")
        try:
            r = subprocess.run([media.FFMPEG, "-y", "-v", "error", "-i", str(src), "-vf", f"scale=-2:{h}",
                                "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-c:a", "aac", "-b:a", "128k",
                                str(tmp)], capture_output=True, creationflags=0x08000000)
            info = media.probe(str(tmp)) if tmp.exists() else None
            if r.returncode != 0 or not info or not info.get("duration") or abs(info["duration"] - (v["duration"] or info["duration"])) > 3:
                raise RuntimeError((r.stderr or b"").decode("utf-8", "replace")[-200:] or "check failed")
            final = src.with_name(src.stem + ".mp4") if src.suffix.lower() != ".mp4" else src
            send2trash(str(src))
            os.replace(tmp, final)
            db.x("UPDATE videos SET file_path=?, file_name=?, height=?, width=?, size=?, bitrate=?, thumb=0, sprite=0 WHERE id=?",
                 (str(final), final.name, info["height"], info["width"], final.stat().st_size, info.get("bitrate"), vid))
            db.log(vid, "shrunk", {"to": f"{h}p", "how": "re-encode"})
        except Exception as e:
            reencode_state["failed"].append({"id": vid, "error": str(e)[:160]})
            if tmp.exists():
                tmp.unlink()
        reencode_state["done"] += 1
    reencode_state.update(running=False, current=None)


# ---------------- weekly link health ----------------
health_state = {"running": False, "checked": 0, "dead": [], "at": None}


def link_health(force=False):
    import meta
    import time
    from datetime import datetime, timedelta
    last = db.setting("link_health_at")
    if not force and last and datetime.now() - datetime.fromisoformat(last) < timedelta(days=7):
        return
    cfg = config()
    watch = {l["key"] for l in cfg["levels"] if l.get("protect") or not l.get("file")} - {"reject"}
    rows = [db.row_to_dict(r) for r in db.q("SELECT * FROM videos WHERE url LIKE 'http%' AND status!='rejected'")]
    rows = [v for v in rows if effective(v, cfg) in watch]
    health_state.update(running=True, checked=0, dead=[])
    for v in rows:
        try:
            st = meta.from_page(meta.mirror(v["url"]))["status"]
        except Exception:
            st = "error"
        if st == "dead" and v.get("link_status") != "dead":
            db.x("UPDATE videos SET link_status='dead' WHERE id=?", (v["id"],))
            db.log(v["id"], "dead_link", {"by": "weekly check"})
            health_state["dead"].append(v["id"])
        health_state["checked"] += 1
        time.sleep(2)
    db.set_setting("link_health_at", datetime.now().isoformat(timespec="seconds"))
    health_state.update(running=False, at=db.now())
