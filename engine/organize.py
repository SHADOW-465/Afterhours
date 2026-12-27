"""Unified folder layout for every video file, and series (Part 1, Part 2 …).

Layout inside the Afterhours folder (scheme "category_series"):
    Afterhours/<Category>/<Series name>/<file>      for videos in a series
    Afterhours/<Category>/<file>                    for the rest
Other schemes: "category" (no series folders) and "flat".
With auto-organise on, a file moves when you change its category or series, and new downloads land in place.
"""
import os
import re
import shutil
import threading
from collections import defaultdict
from pathlib import Path

import db

state = {"running": False, "done": 0, "total": 0, "bytes": 0, "total_bytes": 0, "current": None, "failed": [], "finished": None}
PART_RX = re.compile(r"\b(?:part|pt|ep|episode|chapter|chap|vol|volume|scene|day)\.?\s*(\d{1,3})\b|#\s*(\d{1,3})\b|\((\d{1,2})\)\s*$|\s(\d{1,2})\s*$", re.I)


def init():
    cols = {r[1] for r in db.q("PRAGMA table_info(videos)")}
    for c, t in [("series", "TEXT"), ("part", "INTEGER")]:
        if c not in cols:
            db.x(f"ALTER TABLE videos ADD COLUMN {c} {t}")
    if "series" not in db.CORE_FIELDS:
        db.CORE_FIELDS.update({"series", "part"})


def _safe(name):
    name = re.sub(r'[\\/:*?"<>|]+', " - ", name or "").strip(" .")
    return re.sub(r"\s{2,}", " ", name)[:80] or "Unsorted"


def split_part(title):
    m = PART_RX.search(title or "")
    if not m:
        return None, None
    n = next(int(g) for g in m.groups() if g)
    base = (title[:m.start()] + " " + title[m.end():]).strip(" -–_:,.")
    return base, n


def suggest_series():
    """Groups of 2+ videos whose titles differ only by a part number."""
    groups = defaultdict(list)
    for r in db.q("SELECT id,title,series FROM videos WHERE status!='rejected' AND (series IS NULL OR series='')"):
        base, n = split_part(r["title"])
        if base and len(base) >= 4:
            groups[re.sub(r"[^a-z0-9]", "", base.lower())].append((r["id"], r["title"], base, n))
    out = []
    for items in groups.values():
        if len(items) >= 2:
            items.sort(key=lambda x: x[3])
            out.append({"name": items[0][2], "videos": [{"id": i, "title": t, "part": n} for i, t, _, n in items]})
    return sorted(out, key=lambda g: -len(g["videos"]))


def set_series(ids, name):
    for i, vid in enumerate(ids, 1):
        v = db.get_video(vid)
        part = split_part(v["title"])[1] if name else None
        db.set_field(vid, "series", name or None)
        db.x("UPDATE videos SET part=? WHERE id=?", (part or (i if name else None), vid))
        if db.setting("organize_auto") == "1":
            place(vid)
    return {"ok": True}


def target_for(v, scheme=None):
    scheme = scheme or db.setting("organize_scheme") or "category_series"
    root = Path(db.setting("download_dir"))
    name = Path(v["file_path"]).name
    if scheme == "flat":
        return root / name
    folder = root / _safe(v.get("category") or "Unsorted")
    if scheme == "category_series" and v.get("series"):
        folder = folder / _safe(v["series"])
    return folder / name


def plan(scheme="category_series"):
    moves, need_space = [], 0
    root = Path(db.setting("download_dir"))
    tree = defaultdict(int)
    for r in db.q("SELECT id,title,category,series,file_path FROM videos WHERE file_path IS NOT NULL"):
        v = dict(r)
        if not os.path.exists(v["file_path"]):
            continue
        dst = target_for(v, scheme)
        tree[str(dst.parent.relative_to(root)) if dst.parent != root else "."] += 1
        if Path(v["file_path"]).resolve() != dst.resolve():
            size = os.path.getsize(v["file_path"])
            moves.append((v["id"], size))
            if Path(v["file_path"]).drive.lower() != dst.drive.lower():
                need_space += size
    free = shutil.disk_usage(root.anchor).free if root.anchor and os.path.exists(root.anchor) else None
    return {"root": str(root), "scheme": scheme, "moves": len(moves), "bytes": sum(s for _, s in moves),
            "needs_free": need_space, "free": free, "enough": free is None or free > need_space + 500_000_000,
            "folders": sorted(tree.items(), key=lambda x: (x[0] == ".", x[0].lower()))}


def _move(vid, dst):
    v = db.get_video(vid)
    src = Path(v["file_path"])
    if src.resolve() == dst.resolve():
        return False
    dst.parent.mkdir(parents=True, exist_ok=True)
    final, n = dst, 1
    while final.exists():
        final = dst.with_name(f"{dst.stem} ({n}){dst.suffix}")
        n += 1
    size = src.stat().st_size
    shutil.move(str(src), str(final))
    if final.stat().st_size != size:
        raise OSError("size mismatch after move")
    db.x("UPDATE videos SET file_path=?, file_name=? WHERE id=?", (str(final), final.name, vid))
    db.log(vid, "moved", {"from": str(src), "to": str(final)})
    # Leave no empty folders behind inside the Afterhours folder.
    root = Path(db.setting("download_dir")).resolve()
    p = src.parent
    try:
        while p.resolve() != root and root in p.resolve().parents and not any(p.iterdir()):
            p.rmdir()
            p = p.parent
    except OSError:
        pass
    return True


def place(vid):
    """Put one video's file where the current layout says it belongs (used by auto-organise)."""
    v = db.get_video(vid)
    if not v or not v.get("file_path") or not os.path.exists(v["file_path"]):
        return False
    root = Path(db.setting("download_dir")).resolve()
    if root not in Path(v["file_path"]).resolve().parents:
        return False  # only manage files already inside the Afterhours folder
    try:
        return _move(vid, target_for(v))
    except Exception as e:
        print("place failed", vid, e, flush=True)
        return False


def _run(scheme):
    state.update(running=True, done=0, bytes=0, failed=[], finished=None, current=None)
    try:
        rows = [dict(r) for r in db.q("SELECT id,title,category,series,file_path FROM videos WHERE file_path IS NOT NULL")
                if os.path.exists(r["file_path"])]
        todo = [(v, target_for(v, scheme)) for v in rows]
        todo = [(v, d) for v, d in todo if Path(v["file_path"]).resolve() != d.resolve()]
        state.update(total=len(todo), total_bytes=sum(os.path.getsize(v["file_path"]) for v, _ in todo))
        for v, dst in todo:
            state["current"] = Path(v["file_path"]).name
            try:
                size = os.path.getsize(v["file_path"])
                _move(v["id"], dst)
                state["bytes"] += size
            except Exception as e:
                state["failed"].append({"id": v["id"], "file": Path(v["file_path"]).name, "error": str(e)[:160]})
            state["done"] += 1
        db.set_setting("organize_scheme", scheme)
        db.set_setting("organize_auto", "1")
    finally:
        state.update(running=False, current=None, finished=db.now())


def start(scheme="category_series"):
    if state["running"]:
        raise RuntimeError("Already organising")
    if db.q("SELECT 1 FROM downloads WHERE status IN ('queued','running')", one=True):
        raise RuntimeError("Wait for downloads to finish first")
    p = plan(scheme)
    if not p["enough"]:
        raise RuntimeError("Not enough free space on the Afterhours drive")
    threading.Thread(target=_run, args=(scheme,), daemon=True).start()
