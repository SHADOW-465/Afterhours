"""Import the existing Excel catalog and match local video files."""
import json
import re
import unicodedata
from pathlib import Path

from openpyxl import load_workbook

import clips
import db
from safety import blocked

VIDEO_EXT = {".mp4", ".mkv", ".webm", ".mov", ".avi", ".m4v", ".wmv", ".flv", ".ts",
             ".mpeg", ".mpg", ".m2ts", ".mts", ".3gp", ".vob", ".ogv"}


def _norm(s):
    s = unicodedata.normalize("NFKD", str(s or "")).lower()
    return re.sub(r"[^a-z0-9]+", "", s)


def scan_files():
    """Map normalized file name -> full path for every video in the scan folders."""
    found = {}
    for d in json.loads(db.setting("scan_dirs")) + [db.setting("download_dir")]:
        p = Path(d)
        if not p.exists():
            continue
        for f in p.rglob("*"):
            if f.suffix.lower() in VIDEO_EXT and f.is_file() and not clips.is_clip(f):
                found.setdefault(_norm(f.name), str(f))
                found.setdefault(_norm(f.stem), str(f))
    return found


def _tags(*cells):
    out = []
    for c in cells:
        for t in str(c or "").split(","):
            t = t.strip().rstrip(".").strip()
            if t and t.lower() not in {x.lower() for x in out} and len(t) < 40:
                out.append(t)
    return out


def import_xlsx(path):
    """Upsert rows from the 'Videos' sheet. Never overwrites ratings/notes/status you changed."""
    ws = load_workbook(path, read_only=True)["Videos"]
    rows = list(ws.iter_rows(values_only=True))
    head = [str(h or "").strip() for h in rows[0]]
    col = {h: i for i, h in enumerate(head)}
    files = scan_files()
    added = matched = skipped = 0
    for r in rows[1:]:
        get = lambda name: r[col[name]] if name in col and col[name] < len(r) else None
        url = get("Link")
        if not url:
            continue
        key = db.url_key(url)
        title = get("Short title") or get("Title tags") or url
        tags = _tags(get("Title tags"))
        if blocked(title, tags, url, get("Local file")):
            skipped += 1
            continue
        local = get("Local file")
        fpath = None
        for part in str(local or "").split(" | "):  # some cells list several files
            part = part.strip()
            if part:
                fpath = files.get(_norm(part)) or files.get(_norm(Path(part).stem))
                if fpath:
                    break
        existing = db.q("SELECT id FROM videos WHERE url_key=?", (key,), one=True)
        if existing:
            if fpath:
                db.x("UPDATE videos SET file_path=COALESCE(file_path,?), file_name=? WHERE id=?",
                     (fpath, Path(fpath).name, existing["id"]))
            continue
        vid = str(get("ID") or db.next_id())
        cat = get("Primary category") or "Other"
        also = [c.strip() for c in str(get("Also matches") or "").split(",") if c.strip() and c.strip() != cat]
        db.x("""INSERT INTO videos(id,title,short_title,category,tags,performers,studio,site,url,url_key,
                 status,last_visit,times_opened,file_path,file_name,custom,created_at,updated_at)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
             (vid, title, get("Short title"), cat, json.dumps(tags + also), get("Performers"),
              get("Studio / channel"), get("Site") or db.site_of(url), url, key, "new",
              str(get("Last visit (IST)") or "") or None, int(get("Times opened") or 0),
              fpath, Path(fpath).name if fpath else None, "{}", db.now(), db.now()))
        db.log(vid, "found", {"source": "excel import", "last_visit": str(get("Last visit (IST)") or "")})
        if fpath:
            matched += 1
            db.log(vid, "downloaded", {"file": fpath})
        added += 1
    return {"added": added, "files_matched": matched, "blocked": skipped}


def rescan():
    """Re-link videos whose file moved, and drop links to files that no longer exist."""
    files = scan_files()
    relinked = lost = 0
    for v in db.q("SELECT id,file_path,file_name FROM videos WHERE file_name IS NOT NULL"):
        if v["file_path"] and Path(v["file_path"]).exists():
            continue
        p = files.get(_norm(v["file_name"])) or files.get(_norm(Path(v["file_name"]).stem))
        if p:
            db.x("UPDATE videos SET file_path=? WHERE id=?", (p, v["id"]))
            relinked += 1
        else:
            db.x("UPDATE videos SET file_path=NULL WHERE id=?", (v["id"],))
            lost += 1
    return {"relinked": relinked, "missing": lost}
