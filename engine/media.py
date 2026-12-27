"""Background media jobs: probe, thumbnail and hover-scrub sprite via ffmpeg."""
import json
import os
import shutil
import subprocess
import threading
import time
from pathlib import Path

import db

FFMPEG = os.environ.get("AH_FFMPEG") or shutil.which("ffmpeg") or str(Path.home() / "AppData/Local/hermes/tools/ffmpeg-9.0.1-win32-x64/bin/ffmpeg.exe")
FFPROBE = os.environ.get("AH_FFPROBE") or shutil.which("ffprobe") or FFMPEG.replace("ffmpeg.exe", "ffprobe.exe")
SPRITE_FRAMES = 12
NO_WINDOW = 0x08000000  # CREATE_NO_WINDOW on Windows

state = {"running": False, "current": None, "done": 0, "total": 0, "errors": 0}
_wake = threading.Event()


def _run(args, timeout=120):
    return subprocess.run(args, capture_output=True, timeout=timeout, creationflags=NO_WINDOW)


def probe(path):
    r = _run([FFPROBE, "-v", "error", "-print_format", "json", "-show_format", "-show_streams", path], 60)
    info = json.loads(r.stdout or b"{}")
    fmt = info.get("format", {})
    vs = next((s for s in info.get("streams", []) if s.get("codec_type") == "video"), {})
    return {
        "duration": float(fmt.get("duration") or 0) or None,
        "size": int(fmt.get("size") or 0) or None,
        "bitrate": int(fmt.get("bit_rate") or 0) or None,
        "width": vs.get("width"), "height": vs.get("height"),
    }


def frame(path, t, out, width=480):
    _run([FFMPEG, "-y", "-v", "error", "-ss", f"{t:.2f}", "-i", path, "-frames:v", "1",
          "-vf", f"scale={width}:-2", "-q:v", "4", str(out)], 60)
    return Path(out).exists()


def process(v):
    path = v["file_path"]
    folder = db.MEDIA / v["id"]
    folder.mkdir(parents=True, exist_ok=True)
    info = probe(path)
    db.x("UPDATE videos SET duration=?,size=?,bitrate=?,width=?,height=? WHERE id=?",
         (info["duration"], info["size"], info["bitrate"], info["width"], info["height"], v["id"]))
    dur = info["duration"] or 60
    ok = frame(path, dur * 0.18, folder / "thumb.jpg", 640)
    tmp = folder / "tmp"
    tmp.mkdir(exist_ok=True)
    for i in range(SPRITE_FRAMES):
        frame(path, dur * (i + 0.5) / SPRITE_FRAMES, tmp / f"f{i:02d}.jpg", 320)
    have = sorted(tmp.glob("f*.jpg"))
    sprite_ok = False
    if len(have) == SPRITE_FRAMES:
        _run([FFMPEG, "-y", "-v", "error", "-i", str(tmp / "f%02d.jpg"),
              "-vf", f"scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:(ow-iw)/2:(oh-ih)/2,tile={SPRITE_FRAMES}x1",
              "-q:v", "5", str(folder / "sprite.jpg")], 60)
        sprite_ok = (folder / "sprite.jpg").exists()
    shutil.rmtree(tmp, ignore_errors=True)
    db.x("UPDATE videos SET thumb=?, sprite=? WHERE id=?", (int(ok), int(sprite_ok), v["id"]))


def pending():
    return db.q("SELECT id,file_path FROM videos WHERE file_path IS NOT NULL AND thumb=0 AND blocked=0 ORDER BY id")


def worker():
    while True:
        todo = [v for v in pending() if Path(v["file_path"]).exists()]
        if not todo:
            state.update(running=False, current=None)
            _wake.wait(30)
            _wake.clear()
            continue
        state.update(running=True, total=state["done"] + len(todo))
        for v in todo:
            state["current"] = v["id"]
            try:
                process(v)
            except Exception as e:  # keep going; mark so we don't loop forever
                state["errors"] += 1
                db.x("UPDATE videos SET thumb=-1 WHERE id=?", (v["id"],))
                db.log(v["id"], "media_error", {"error": str(e)[:300]})
            state["done"] += 1
            time.sleep(0.05)


def kick():
    _wake.set()


def start():
    threading.Thread(target=worker, daemon=True).start()
