"""Where your videos live. Moving the Afterhours folder moves every file the app manages and updates the library."""
import json
import os
import shutil
import threading
from pathlib import Path

import db

state = {"running": False, "done": 0, "total": 0, "bytes": 0, "total_bytes": 0, "current": None,
         "failed": [], "finished": None, "target": None}


def _under(path, folder):
    try:
        Path(path).resolve().relative_to(Path(folder).resolve())
        return True
    except (ValueError, OSError):
        return False


def _free(path):
    p = Path(path)
    while not p.exists() and p.parent != p:
        p = p.parent
    try:
        return shutil.disk_usage(p).free
    except OSError:
        return None


def summary():
    cur = db.setting("download_dir")
    rows = db.q("SELECT id,file_path,size FROM videos WHERE file_path IS NOT NULL")
    inside = [r for r in rows if _under(r["file_path"], cur)]
    outside = [r for r in rows if not _under(r["file_path"], cur)]
    size = lambda rs: sum((r["size"] or (os.path.getsize(r["file_path"]) if os.path.exists(r["file_path"]) else 0)) for r in rs)
    by_folder = {}
    for r in outside:
        by_folder.setdefault(str(Path(r["file_path"]).parent), 0)
        by_folder[str(Path(r["file_path"]).parent)] += 1
    drives = {}
    for letter in "CDEFGH":
        root = f"{letter}:/"
        if os.path.exists(root):
            u = shutil.disk_usage(root)
            drives[f"{letter}:"] = {"free": u.free, "total": u.total}
    return {"folder": cur, "inside": len(inside), "inside_bytes": size(inside),
            "outside": len(outside), "outside_bytes": size(outside), "outside_folders": by_folder,
            "drives": drives, "job": state}


def plan(parent, gather):
    """parent = folder the user picked. The Afterhours folder goes inside it (unless they picked one named Afterhours)."""
    parent = Path(parent)
    target = parent if parent.name.lower() == "afterhours" else parent / "Afterhours"
    cur = db.setting("download_dir")
    rows = db.q("SELECT id,file_path,size FROM videos WHERE file_path IS NOT NULL")
    files = [r for r in rows if os.path.exists(r["file_path"]) and not _under(r["file_path"], target)
             and (gather or _under(r["file_path"], cur))]
    need = sum(os.path.getsize(r["file_path"]) for r in files)
    # Files already on the target drive only get renamed, which needs no space.
    same_drive = lambda p: Path(p).drive.lower() == target.drive.lower()
    need_space = sum(os.path.getsize(r["file_path"]) for r in files if not same_drive(r["file_path"]))
    return {"target": str(target), "files": len(files), "bytes": need, "needs_free": need_space,
            "free": _free(target), "enough": (_free(target) or 0) > need_space + 500_000_000}


def _move_all(target, gather):
    state.update(running=True, done=0, bytes=0, failed=[], finished=None, target=str(target), current=None)
    try:
        target.mkdir(parents=True, exist_ok=True)
        cur = db.setting("download_dir")
        rows = [r for r in db.q("SELECT id,file_path FROM videos WHERE file_path IS NOT NULL")
                if os.path.exists(r["file_path"]) and not _under(r["file_path"], target)
                and (gather or _under(r["file_path"], cur))]
        state.update(total=len(rows), total_bytes=sum(os.path.getsize(r["file_path"]) for r in rows))
        for r in rows:
            src = Path(r["file_path"])
            dst = target / src.name
            n = 1
            while dst.exists():
                dst = target / f"{src.stem} ({n}){src.suffix}"
                n += 1
            state["current"] = src.name
            try:
                size = src.stat().st_size
                shutil.move(str(src), str(dst))  # rename on the same drive, copy + delete across drives
                if not dst.exists() or dst.stat().st_size != size:
                    raise OSError("size mismatch after move")
                db.x("UPDATE videos SET file_path=?, file_name=? WHERE id=?", (str(dst), dst.name, r["id"]))
                db.log(r["id"], "moved", {"from": str(src), "to": str(dst)})
                state["bytes"] += size
            except Exception as e:  # e.g. the file is open in VLC
                state["failed"].append({"id": r["id"], "file": src.name, "error": str(e)[:160]})
            state["done"] += 1
        # clips move along with the videos (they live in <download folder>\\Clips)
        try:
            for c in db.q("SELECT id, file FROM clips WHERE file IS NOT NULL"):
                src = Path(c["file"])
                if src.exists() and _under(str(src), cur) and not _under(str(src), target):
                    (target / "Clips").mkdir(parents=True, exist_ok=True)
                    dst = target / "Clips" / src.name
                    shutil.move(str(src), str(dst))
                    db.x("UPDATE clips SET file=? WHERE id=?", (str(dst), c["id"]))
        except Exception as e:  # noqa: BLE001
            state["failed"].append({"id": "clips", "file": "Clips", "error": str(e)[:160]})
        db.set_setting("download_dir", str(target))
        dirs = json.loads(db.setting("scan_dirs") or "[]")
        if str(target) not in dirs:
            db.set_setting("scan_dirs", json.dumps(dirs + [str(target)]))
        # Remove the old Afterhours folder if the move left it empty.
        try:
            if Path(cur) != target and Path(cur).exists() and not any(Path(cur).iterdir()):
                Path(cur).rmdir()
        except OSError:
            pass
    finally:
        state.update(running=False, current=None, finished=db.now())


def start_move(parent, gather):
    if state["running"]:
        raise RuntimeError("A move is already running")
    if db.q("SELECT 1 FROM downloads WHERE status IN ('queued','running')", one=True):
        raise RuntimeError("Wait for downloads to finish first")
    p = plan(parent, gather)
    if not p["enough"]:
        raise RuntimeError("Not enough free space on that drive")
    threading.Thread(target=_move_all, args=(Path(p["target"]), gather), daemon=True).start()
    return p


def _norm_title(t):
    import re
    t = re.sub(r"(_|\|)\s*(xhamster|xvideos|pornhub).*$", "", (t or "").lower())
    return re.sub(r"[^a-z0-9]", "", t)[:50]


def analyse():
    """Where the space goes, and what could be freed. Favourites are never suggested."""
    rows = [dict(r) for r in db.q("""SELECT id,title,category,series,rating,status,favorite,file_path,size,duration,
                                     height,bitrate,times_opened FROM videos WHERE file_path IS NOT NULL""")]
    files = []
    for r in rows:
        try:
            r["size"] = os.path.getsize(r["file_path"])
        except OSError:
            continue
        r["drive"] = Path(r["file_path"]).drive.upper()
        r["mb_per_min"] = round(r["size"] / 1e6 / (r["duration"] / 60), 1) if r.get("duration") else None
        files.append(r)
    total = sum(f["size"] for f in files)
    group = lambda key: sorted(({"name": k, "bytes": sum(f["size"] for f in fs), "count": len(fs)}
                                for k, fs in _groupby(files, key).items()), key=lambda x: -x["bytes"])
    drives = {}
    for letter in "CDEFGH":
        root = f"{letter}:/"
        if os.path.exists(root):
            u = shutil.disk_usage(root)
            mine = sum(f["size"] for f in files if f["drive"] == f"{letter}:")
            drives[f"{letter}:"] = {"total": u.total, "used": u.used, "free": u.free, "videos": mine}
    slim = lambda f: {k: f.get(k) for k in ("id", "title", "size", "rating", "status", "favorite", "height", "duration", "mb_per_min", "category")}
    keep = lambda f: not f.get("favorite")
    # Duplicates: same normalised title, or same length (±1 s) and size within 3 %.
    dups, seen = [], set()
    for i, a in enumerate(files):
        for b in files[i + 1:]:
            if (a["id"], b["id"]) in seen:
                continue
            close_len = a.get("duration") and b.get("duration") and abs(a["duration"] - b["duration"]) <= 3
            same_title = close_len and _norm_title(a["title"]) and _norm_title(a["title"]) == _norm_title(b["title"])
            # Same video saved twice: length within 0.2 s and size within 1 %. Looser rules caught different clips.
            same_len = a.get("duration") and b.get("duration") and abs(a["duration"] - b["duration"]) <= 0.2 \
                and abs(a["size"] - b["size"]) <= 0.01 * max(a["size"], b["size"])
            if same_title or same_len:
                small, big = sorted([a, b], key=lambda f: (bool(f.get("favorite")), f.get("rating") or 0, f["size"]))
                dups.append({"remove": slim(small), "keep": slim(big), "why": "same title" if same_title else "same length and size"})
                seen.add((a["id"], b["id"]))
    # Visual duplicates (same frames, any quality) from the fingerprint, merged in.
    try:
        import visual
        byid = {f["id"]: f for f in files}
        have = {tuple(sorted((d["remove"]["id"], d["keep"]["id"]))) for d in dups}
        for d in visual.duplicates():
            if d["kind"] != "same" or tuple(sorted((d["a"], d["b"]))) in have or d["a"] not in byid or d["b"] not in byid:
                continue
            small, big = sorted([byid[d["a"]], byid[d["b"]]], key=lambda f: (bool(f.get("favorite")), f.get("rating") or 0, f.get("height") or 0, f["size"]))
            dups.append({"remove": slim(small), "keep": slim(big), "why": f"same frames ({d['frames']}/12)"})
    except Exception:
        pass
    low = [slim(f) for f in files if keep(f) and 0 < (f.get("rating") or 0) <= 2]
    heavy = [slim(f) for f in files if keep(f) and (f.get("height") or 0) > 1080]
    import keep as K  # not "keep": that name is the favourites guard above
    over = [slim(v) | {"why": f"{v['height']}p, level needs {cap}p" if cap else "smaller copy"} for v, cap in K.oversize()]
    kcfg = K.config()
    nofile = {l["key"] for l in kcfg["levels"] if not l.get("file")}
    full = {r["id"]: db.row_to_dict(r) for r in db.q("SELECT * FROM videos WHERE file_path IS NOT NULL")}
    todel = [slim(f) | {"why": (K.level(K.effective(full[f["id"]], kcfg) or "", kcfg) or {}).get("label", "")}
             for f in files if keep(f) and f["id"] in full and (K.effective(full[f["id"]], kcfg) in nofile or f.get("status") == "rejected")]
    nclips = {r[0]: r[1] for r in db.q("SELECT video_id, COUNT(*) FROM clips GROUP BY 1")}
    for t in todel:
        t["clips"] = nclips.get(t["id"], 0)
    suggestions = [
        {"key": "todelete", "title": "To delete · not your best", "note": "Their keep level says link only (by default: 3★ and below). Clip the parts you want first (✂), then delete the files. The links, ratings and notes stay.", "items": todel, "clip": True},
        {"key": "shrink", "title": "Bigger than its keep level needs", "note": "Shrink makes a smaller copy (re-download, or re-encode if the link is dead). The old file goes to the Recycle Bin only after the new one checks out.", "items": over, "action": "shrink"},
        {"key": "low", "title": "Rated 1–2★", "note": "You didn't like these. Deleting the file keeps the entry, rating and link.", "items": low},
        {"key": "dups", "title": "Duplicates", "note": "Same footage. The smaller or lower-rated copy is listed; the other one stays.", "items": [d["remove"] | {"why": d["why"], "other": d["keep"]["id"]} for d in dups if keep(d["remove"])]},
        {"key": "heavy", "title": "Bigger than 1080p", "note": "1440p/4K files. Re-downloading at 1080p usually saves 50–70 %.", "items": heavy},
    ]
    for s in suggestions:
        s["bytes"] = sum(i["size"] for i in s["items"])
    return {"total": total, "count": len(files), "drives": drives,
            "by_category": group(lambda f: f.get("category") or "Other"),
            "by_rating": group(lambda f: "Favourites" if f.get("favorite") else (f"{f['rating']}★" if f.get("rating") else "Unrated")),
            "by_quality": group(lambda f: f"{f['height']}p" if f.get("height") else "Unknown"),
            "biggest": [slim(f) for f in sorted(files, key=lambda f: -f["size"])[:30]],
            "suggestions": suggestions}


def _groupby(items, key):
    out = {}
    for it in items:
        out.setdefault(key(it), []).append(it)
    return out


def delete_files(ids):
    """Send files to the Recycle Bin but keep each video's entry, rating, note and link."""
    from send2trash import send2trash
    freed, done = 0, []
    for vid in ids:
        v = db.get_video(vid)
        if not v or not v.get("file_path") or v.get("favorite"):
            continue
        p = Path(v["file_path"])
        if p.exists():
            freed += p.stat().st_size
            send2trash(str(p))
        db.x("UPDATE videos SET file_path=NULL, file_name=NULL, thumb=0, sprite=0, updated_at=? WHERE id=?", (db.now(), vid))
        db.log(vid, "file_deleted", {"file": str(p)})
        done.append(vid)
    return {"deleted": done, "freed": freed}
