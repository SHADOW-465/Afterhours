"""Video files on disk that aren't in the library yet ("orphans"): add them, then find where they came from.

Source finding, most reliable first:
1. Chrome history page titles (current profile, ~90 days)
2. Older exports on the Desktop (Excel/HTML with title + link)
3. xHamster site search by the title in the file name, accepted only if the video length matches
"""
import difflib
import glob
import html
import json
import os
import re
import shutil
import sqlite3
import tempfile
import threading
import time
import urllib.parse
import urllib.request
from pathlib import Path

import clips
import db
import media
import meta
import trail
from importer import VIDEO_EXT
from safety import blocked

state = {"running": False, "phase": None, "done": 0, "total": 0, "found": 0, "added": 0, "finished": None}
N = lambda s: re.sub(r"[^a-z0-9]", "", (s or "").lower())


def title_from_file(name):
    s = re.sub(r"\.[a-z0-9]{2,4}$", "", name, flags=re.I)
    s = re.sub(r"\s*\(\d+\)$", "", s)
    site = None
    m = re.search(r"[_|]\s*(xHamster|xVideos|Pornhub|xMegaDrive|FaPHouse|RedTube|EroProfile)\b", s, re.I)
    if m:
        site = m.group(1)
    parts = [p.strip() for p in re.split(r"\s+[–—-]\s+|\s+_\s+|\s+\|\s+", s) if p.strip()]
    # Drop trailing site/category bits ("Taboo Porn", "xHamster"); keep "Studio - Title" whole.
    parts = [p for p in parts if not re.search(r"^(xhamster|xvideos|pornhub|camstreams\.tv|bdsmstreak)$|\bporn\b|\bsex video\b|\bhd\b", p, re.I)] or parts[:1]
    main = " - ".join(parts[:2]) if len(parts) > 1 and len(parts[0].split()) <= 2 else parts[0]
    stars = None
    fm = re.search(r"\bfeat\.\s*(.+)$", main, re.I)
    if fm:
        stars = fm.group(1).strip()
        main = main[:fm.start()].strip()
    return main or s, site, stars


def orphan_files():
    dirs = json.loads(db.setting("scan_dirs") or "[]") + [db.setting("download_dir")]
    files = {}
    for d in dirs:
        p = Path(d)
        if p.exists():
            for f in p.rglob("*"):
                if f.suffix.lower() in VIDEO_EXT and f.is_file() and not clips.is_clip(f):
                    files[str(f).lower()] = f
    linked = {(r["file_path"] or "").lower() for r in db.q("SELECT file_path FROM videos WHERE file_path IS NOT NULL")}
    return [f for k, f in files.items() if k not in linked]


def _known_titles():
    """(normalised title, url) pairs from Chrome history and Desktop exports."""
    pairs = []
    src = trail.chrome_history_path()
    if src.exists():
        tmp = Path(tempfile.mkdtemp()) / "H"
        shutil.copy2(src, tmp)
        c = sqlite3.connect(tmp)
        pairs += [(N(t), u) for u, t in c.execute("SELECT url,title FROM urls WHERE title IS NOT NULL AND length(title)>8")]
        c.close()
        shutil.rmtree(tmp.parent, ignore_errors=True)
    desk = Path.home() / "Desktop"
    try:
        from openpyxl import load_workbook
        for x in glob.glob(str(desk / "*.xlsx")):
            try:
                for ws in load_workbook(x, read_only=True).worksheets:
                    for row in ws.iter_rows(values_only=True):
                        cells = [str(c) for c in row if c]
                        urls = [c for c in cells if c.startswith("http")]
                        if urls:
                            pairs += [(N(c), urls[0]) for c in cells if not c.startswith("http") and len(c) > 10]
            except Exception:
                pass
    except ImportError:
        pass
    for x in glob.glob(str(desk / "*.html")):
        t = open(x, encoding="utf-8", errors="ignore").read()
        pairs += [(N(title), u) for u, title in re.findall(r'href="(http[^"]+)"[^>]*>([^<]{8,})<', t)]
    return [(n, u) for n, u in pairs if trail.is_video_url(u)]


def _search_xhamster(title, duration):
    q = urllib.parse.quote(title[:80])
    req = urllib.request.Request(f"https://xhamster46.desi/search/{q}", headers={"User-Agent": meta.UA})
    page = urllib.request.urlopen(req, timeout=25).read().decode("utf-8", "ignore")
    best = None
    for dur, t, url in re.findall(r'"duration":(\d+),"created":\d+,"title":"((?:[^"\\]|\\.)*)".*?"pageURL":"([^"]+)"', page):
        t = html.unescape(json.loads(f'"{t}"'))
        sim = difflib.SequenceMatcher(None, title.lower(), t.lower()[:len(title) + 20]).ratio()
        length_ok = duration and abs(int(dur) - duration) <= 4
        score = sim + (0.5 if length_ok else 0)
        if (length_ok and sim >= 0.45) or sim >= 0.9:
            if not best or score > best[0]:
                best = (score, url.replace("\\/", "/"), "title+length" if length_ok else "title")
    return best


def run(search_sites=True):
    state.update(running=True, phase="scanning", done=0, found=0, added=0, finished=None)
    try:
        files = orphan_files()
        state["total"] = len(files)
        known = _known_titles() if files else []
        new_ids = []
        for f in files:
            title, site, stars = title_from_file(f.name)
            info = media.probe(str(f)) or {}
            dur = info.get("duration")
            state["phase"] = "finding sources"
            url, how = None, None
            key = N(title)[:40]
            if len(key) >= 10:
                hit = next((u for n, u in known if n.startswith(key) or key in n), None)
                if hit:
                    url, how = hit, "history"
            if not url and search_sites and (site in (None, "xHamster")):
                try:
                    b = _search_xhamster(title, dur)
                    if b:
                        url, how = b[1], f"site search ({b[2]})"
                    time.sleep(1.5)
                except Exception as e:
                    print("search failed", f.name, e, flush=True)
            owner = db.q("SELECT id,file_path FROM videos WHERE url_key=?", (db.url_key(url),), one=True) if url else None
            if owner and owner["file_path"]:
                # That page already belongs to another file (e.g. Day 1 vs Day 2): keep this one separate, no link.
                url, how = None, None
            if url and owner:
                # Link already in the library without a file: attach the file to it.
                vid = db.q("SELECT id FROM videos WHERE url_key=?", (db.url_key(url),), one=True)["id"]
                db.x("UPDATE videos SET file_path=?, file_name=?, thumb=0, sprite=0 WHERE id=? AND file_path IS NULL",
                     (str(f), f.name, vid))
                db.log(vid, "file_linked", {"file": str(f), "how": how})
                db.x("UPDATE videos SET meta_at=NULL WHERE id=?", (vid,))
            else:
                hit = blocked(title, f.name)
                vid = db.next_id()
                db.x("""INSERT INTO videos(id,title,category,tags,performers,site,url,url_key,status,duration,width,height,
                        bitrate,size,file_path,file_name,blocked,cat_auto,custom,created_at,updated_at)
                        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                     (vid, title[:300], meta.guess_category(title, []) or "Other", "[]", stars,
                      db.site_of(url) if url else (site or "Unknown"), url, db.url_key(url) if url else None, "new",
                      dur, info.get("width"), info.get("height"), info.get("bitrate"), f.stat().st_size, str(f), f.name,
                      1 if hit else 0, 1, "{}", db.now(), db.now()))
                db.log(vid, "found", {"source": "disk", "link_from": how})
                state["added"] += 1
            if url:
                state["found"] += 1
            new_ids.append(vid)
            state["done"] += 1
        media.kick()
        meta.kick()
        return {"files": len(files), "added": state["added"], "sources_found": state["found"]}
    finally:
        state.update(running=False, phase=None, finished=db.now())


def start(search_sites=True):
    if state["running"]:
        raise RuntimeError("Already running")
    threading.Thread(target=run, args=(search_sites,), daemon=True).start()
