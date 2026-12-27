"""Phase 3: transcripts (local Whisper), search inside speech.

Queue order: speech-heavy first (JOI / encouragement / story / talk words, your speech-type themes),
then favourites and 4–5★, then shorter videos first (quick wins). One video at a time, low priority.
"""
import json
import os
import re
import subprocess
import sys
import threading
import time
from pathlib import Path

import db

NO_WINDOW, BELOW_NORMAL = 0x08000000, 0x00004000
SPEECHY = re.compile(r"\b(joi|jerk off instruction|instruction|encourag\w*|cei|pov|talk\w*|dirty talk|story|interview|"
                     r"roleplay|role play|tease|denial|chastity|humiliat\w*|asmr|audio|countdown|reminder|confession|"
                     r"keyholder|mistress|goddess|ntr|netorare|drama)\b", re.I)
state = {"running": False, "paused": False, "current": None, "current_title": None, "progress": 0.0, "done": 0,
         "queue": 0, "last_speed": None, "error": None}
_wake = threading.Event()
_proc = {"p": None}
_skip = {"id": None}


def init():
    _init_tables()
    cols = {r[1] for r in db.q("PRAGMA table_info(transcripts)")}
    if "edited" not in cols:
        db.x("ALTER TABLE transcripts ADD COLUMN edited INTEGER DEFAULT 0")
    if "qpos" not in cols:
        db.x("ALTER TABLE transcripts ADD COLUMN qpos REAL")
    # videos that failed only because of the column-count bug go back into the queue
    db.x("DELETE FROM transcripts WHERE status='error' AND error LIKE '%columns but%values were supplied%'")
    repair()


def repair():
    """Videos whose transcript lines were saved but whose transcript record was lost (an old bug: the record failed,
    the lines were committed anyway). They looked untranscribed: listed in the queue while the transcript showed.
    Rebuild the record from the lines, so they count as done and leave the queue."""
    rows = db.q("""SELECT s.video_id, COUNT(*) n, MIN(s.start) a, MAX(s.end) b, SUM(s.end - s.start) sp,
                          GROUP_CONCAT(s.text, ' ') txt, v.duration
                   FROM segments s JOIN videos v ON v.id=s.video_id
                   LEFT JOIN transcripts t ON t.video_id=s.video_id
                   WHERE t.status IS NULL OR t.status NOT IN ('ok','none')
                   GROUP BY s.video_id""")
    for r in rows:
        words = len((r["txt"] or "").split())
        db.x("""INSERT OR REPLACE INTO transcripts(video_id, model, lang, duration, speech, words, secs, status, error, at, edited, qpos)
                VALUES(?,?,?,?,?,?,?,?,?,?,0,NULL)""",
             (r["video_id"], "base.en", "en", r["duration"], round(r["sp"] or 0, 1), words, None, "ok", None, db.now()))
        db.log(r["video_id"], "transcript_repaired", {"lines": r["n"], "words": words})
    if rows:
        print(f"speech: repaired {len(rows)} transcript records", flush=True)
    return len(rows)


def _init_tables():
    db.conn().executescript("""
    CREATE TABLE IF NOT EXISTS transcripts(
      video_id TEXT PRIMARY KEY, model TEXT, lang TEXT, duration REAL, speech REAL, words INTEGER,
      secs REAL, status TEXT, error TEXT, at TEXT);
    CREATE TABLE IF NOT EXISTS segments(video_id TEXT, start REAL, end REAL, text TEXT);
    CREATE INDEX IF NOT EXISTS seg_vid ON segments(video_id);
    CREATE INDEX IF NOT EXISTS seg_vid2 ON segments(video_id, start);
    CREATE VIRTUAL TABLE IF NOT EXISTS seg_fts USING fts5(text, video_id UNINDEXED, start UNINDEXED, tokenize='porter unicode61');
    """)


def settings():
    def num(k):
        try:
            return float(db.setting(k) or 0)
        except ValueError:
            return 0.0
    return {"enabled": db.setting("speech_enabled") != "0", "model": db.setting("speech_model") or "base.en",
            "scope": db.setting("speech_scope") or "speechy", "threads": int(db.setting("speech_threads") or 3),
            "order": db.setting("speech_order") or "speechy",
            "min_len": num("speech_min_len"), "max_len": num("speech_max_len")}  # minutes, 0 = no limit


LAST = 1e6  # qpos at/above this = "do these last"


def _ts_num(s):
    try:
        return float(re.sub(r"\D", "", s or "")[:14] or 0)
    except ValueError:
        return 0.0


ORDERS = {
    "speechy": lambda r: (-priority(r), r.get("duration") or 9e9),
    "short": lambda r: (r.get("duration") or 9e9,),
    "long": lambda r: (-(r.get("duration") or 0),),
    "new": lambda r: (-_ts_num(r.get("created_at")),),
    "rated": lambda r: (-(r.get("favorite") or 0), -(r.get("rating") or 0), -priority(r)),
}


def priority(v):
    text = f"{v['title']} {' '.join(json.loads(v['tags'] or '[]'))} {v.get('note') or ''}"
    p = 0
    if SPEECHY.search(text):
        p += 10
    if v.get("favorite"):
        p += 3
    if (v.get("rating") or 0) >= 4:
        p += 2
    if v.get("status") == "rejected":
        p -= 50
    return p


def pending():
    """The real order Whisper works through: your picks (in your order) → automatic (by the rules) → 'do last'."""
    s = settings()
    rows = [dict(r) for r in db.q("""SELECT v.*, t.status AS t_status, t.qpos AS t_qpos, t.at AS t_at
                                    FROM videos v LEFT JOIN transcripts t ON t.video_id=v.id
                                    WHERE v.file_path IS NOT NULL AND v.blocked=0 AND v.status!='rejected'
                                    AND (t.video_id IS NULL OR t.status='queued')
                                    AND NOT EXISTS (SELECT 1 FROM segments s WHERE s.video_id=v.id)""")]
    top, last, auto = [], [], []
    for r in rows:
        if r["t_status"] == "queued":
            q = r["t_qpos"] if r["t_qpos"] is not None else -1  # older "transcribe next" clicks: very first
            (last if q >= LAST else top).append(r)
            r["group"] = "last" if q >= LAST else "pick"
            r["_q"] = (q, r["t_at"] or "")
        else:
            r["group"] = "auto"
            auto.append(r)
    if s["scope"] == "manual":
        auto = []
    elif s["scope"] == "speechy":
        auto = [r for r in auto if priority(r) >= 10]
    elif s["scope"] == "rated":
        auto = [r for r in auto if priority(r) >= 10 or (r.get("rating") or 0) >= 3 or r.get("favorite")]
    lo, hi = s["min_len"] * 60, s["max_len"] * 60
    auto = [r for r in auto if (not lo or (r.get("duration") or 0) >= lo) and (not hi or (r.get("duration") or 0) <= hi)]
    top.sort(key=lambda r: r["_q"])
    last.sort(key=lambda r: r["_q"])
    auto.sort(key=ORDERS.get(s["order"], ORDERS["speechy"]))
    return top + auto + last


def _slim(r, i=None):
    return {"id": r["id"], "title": r["title"], "duration": r.get("duration"), "rating": r.get("rating"),
            "favorite": r.get("favorite"), "group": r.get("group"), "pos": i}


def queue_view():
    """Everything the Transcripts manager shows: queue (real order), never, done, failed, left out by the rules."""
    q = pending()
    cur = state.get("current")
    def rows(sql):
        return [dict(r) for r in db.q(sql)]
    never = rows("""SELECT v.id, v.title, v.duration, v.rating, v.favorite, t.at FROM transcripts t JOIN videos v ON v.id=t.video_id
                    WHERE t.status='skip' ORDER BY t.at DESC""")
    done = rows("""SELECT v.id, v.title, v.duration, v.rating, v.favorite, t.words, t.status, t.edited, t.model, t.at
                   FROM transcripts t JOIN videos v ON v.id=t.video_id WHERE t.status IN ('ok','none') ORDER BY t.at DESC""")
    failed = rows("""SELECT v.id, v.title, v.duration, t.error, t.at FROM transcripts t JOIN videos v ON v.id=t.video_id
                     WHERE t.status='error' ORDER BY t.at DESC""")
    queued = {r["id"] for r in q}
    known = {r["video_id"] for r in db.q("SELECT video_id FROM transcripts WHERE status!='queued'")}
    left_out = [_slim(dict(r)) for r in db.q("""SELECT id, title, duration, rating, favorite FROM videos
                    WHERE file_path IS NOT NULL AND blocked=0 AND status!='rejected' ORDER BY id""")
                if r["id"] not in queued and r["id"] not in known and r["id"] != cur]
    return {"current": cur, "queue": [_slim(r, i) for i, r in enumerate(q) if r["id"] != cur],
            "never": never, "done": done, "failed": failed, "left_out": left_out,
            "state": state, "settings": settings()}


def _interrupt(ids):
    """Stop the running one if it's in ids (no error is recorded; the worker moves on)."""
    if state.get("current") in ids and _proc["p"]:
        _skip["id"] = state["current"]
        subprocess.run(["taskkill", "/PID", str(_proc["p"].pid), "/T", "/F"], capture_output=True, creationflags=NO_WINDOW)


def act(action, ids):
    """Queue changes from the Transcripts manager / Library / video window."""
    ids = list(dict.fromkeys(ids or []))
    now = db.now()
    def put(vid, status, qpos):
        if db.q("SELECT 1 FROM transcripts WHERE video_id=? AND status IN ('ok','none')", (vid,), one=True):
            return  # already transcribed: use redo
        db.x("INSERT OR REPLACE INTO transcripts(video_id,status,qpos,at) VALUES(?,?,?,?)", (vid, status, qpos, now))
    picks = [r["video_id"] for r in db.q("""SELECT video_id FROM transcripts WHERE status='queued' AND (qpos IS NULL OR qpos<?)
                                             ORDER BY COALESCE(qpos,-1), at""", (LAST,))]
    if action in ("top", "order"):
        # top: these go first, in this order. order: the exact order of the first N rows after a drag.
        new = ids + [x for x in picks if x not in ids]
        for i, vid in enumerate(new):
            put(vid, "queued", float(i))
    elif action == "bottom":
        mx = db.q("SELECT MAX(qpos) m FROM transcripts WHERE status='queued' AND qpos>=?", (LAST,), one=True)["m"] or LAST
        for i, vid in enumerate(ids):
            put(vid, "queued", mx + 1 + i)
        _interrupt(ids)
    elif action in ("auto", "unskip", "retry"):
        with db._lock:
            c = db.conn()
            c.executemany("DELETE FROM transcripts WHERE video_id=? AND status IN ('queued','skip','error')", [(v,) for v in ids])
            c.commit()
    elif action == "skip":
        for vid in ids:
            put(vid, "skip", None)
        _interrupt(ids)
    elif action in ("redo", "forget"):
        with db._lock:
            c = db.conn()
            for vid in ids:
                c.execute("DELETE FROM segments WHERE video_id=?", (vid,))
                c.execute("DELETE FROM seg_fts WHERE video_id=?", (vid,))
                c.execute("DELETE FROM transcripts WHERE video_id=?", (vid,))
            c.commit()
        for vid in ids:
            sub = db.DATA / "subs" / f"{vid}.srt"
            if sub.exists():
                sub.unlink()
        if action == "redo":
            act("top", ids)
        else:
            for vid in ids:
                put(vid, "skip", None)
    else:
        raise ValueError("unknown action")
    _wake.set()
    return {"ok": True, "n": len(ids)}


def _store(vid, segs, done, model):
    with db._lock:
        c = db.conn()
        try:
            _store_rows(c, vid, segs, done, model)
        except Exception:
            c.rollback()  # never leave the lines saved without their record (that is how 27 videos got lost)
            raise
    db.log(vid, "transcribed", {"words": done.get("words"), "speech": done.get("speech")})


def _store_rows(c, vid, segs, done, model):
    if True:
        c.execute("DELETE FROM segments WHERE video_id=?", (vid,))
        c.execute("DELETE FROM seg_fts WHERE video_id=?", (vid,))
        c.executemany("INSERT INTO segments VALUES(?,?,?,?)", [(vid, a, b, t) for a, b, t in segs])
        c.executemany("INSERT INTO seg_fts(text, video_id, start) VALUES(?,?,?)", [(t, vid, a) for a, b, t in segs])
        # named columns: the table has grown (edited, qpos) and positional VALUES broke every new transcript
        c.execute("""INSERT OR REPLACE INTO transcripts(video_id, model, lang, duration, speech, words, secs, status, error, at, edited)
                     VALUES(?,?,?,?,?,?,?,?,?,?,0)""",
                  (vid, model, done.get("lang"), done.get("duration"), done.get("speech"), done.get("words"),
                   done.get("secs"), "ok" if segs else "none", None, db.now()))
        c.commit()


def transcribe(v):
    s = settings()
    worker = Path(__file__).with_name("speech_worker.py")
    import media
    p = subprocess.Popen([sys.executable, str(worker), v["file_path"], s["model"], str(s["threads"]), media.FFMPEG],
                         stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8",
                         creationflags=NO_WINDOW | BELOW_NORMAL)
    _proc["p"] = p
    segs, done, err = [], None, None
    dur = v.get("duration") or 1
    for line in p.stdout:
        try:
            msg = json.loads(line)
        except ValueError:
            continue
        if "seg" in msg:
            segs.append(tuple(msg["seg"]))
            state["progress"] = min(0.99, msg["seg"][1] / dur)
        elif "done" in msg:
            done = msg["done"]
        elif "error" in msg:
            err = msg["error"]
    p.wait()
    _proc["p"] = None
    if _skip["id"] == v["id"]:
        _skip["id"] = None
        return "skipped"
    if state["paused"] and not done:
        return "paused"
    if done:
        _store(v["id"], segs, done, s["model"])
        if done.get("secs"):
            state["last_speed"] = round((done.get("duration") or dur) / done["secs"], 2)
        return "ok"
    db.x("INSERT OR REPLACE INTO transcripts(video_id,model,status,error,at) VALUES(?,?,?,?,?)",
         (v["id"], s["model"], "error", err or f"exit {p.returncode}", db.now()))
    state["error"] = err
    return "error"


def worker():
    while True:
        s = settings()
        rows = pending() if s["enabled"] and not state["paused"] else []
        state["queue"] = len(rows)
        if not rows:
            state.update(running=False, current=None, current_title=None, progress=0)
            _wake.wait(300)
            _wake.clear()
            continue
        v = rows[0]
        state.update(running=True, current=v["id"], current_title=v["title"], progress=0)
        try:
            r = transcribe(v)
            if r == "ok":
                state["done"] += 1
        except Exception as e:  # noqa: BLE001
            state["error"] = str(e)[:200]
            db.x("INSERT OR REPLACE INTO transcripts(video_id,status,error,at) VALUES(?,?,?,?)", (v["id"], "error", str(e)[:200], db.now()))
        time.sleep(1)


def pause(on):
    state["paused"] = bool(on)
    if on and _proc["p"]:
        subprocess.run(["taskkill", "/PID", str(_proc["p"].pid), "/T", "/F"], capture_output=True, creationflags=NO_WINDOW)
    _wake.set()


def queue_first(vid):
    act("top", [vid])


def kick():
    _wake.set()


def start():
    init()
    threading.Thread(target=worker, daemon=True).start()


# ---------------- reading + search ----------------
def get(vid):
    t = db.q("SELECT * FROM transcripts WHERE video_id=?", (vid,), one=True)
    segs = [dict(r) for r in db.q("SELECT start, end, text FROM segments WHERE video_id=? ORDER BY start", (vid,))]
    return {"meta": dict(t) if t else None, "segments": segs}


def save_edit(vid, segs):
    clean = []
    for g in segs:
        t = re.sub(r"\s+", " ", str(g.get("text") or "")).strip()
        if not t:
            continue
        a, b = float(g["start"]), float(g.get("end") or g["start"] + 2)
        if b <= a:
            b = a + 1.5
        clean.append((round(a, 2), round(b, 2), t[:1000]))
    clean.sort()
    if not db.q("SELECT 1 FROM transcripts WHERE video_id=?", (vid,), one=True):
        raise ValueError("No transcript to edit")
    with db._lock:
        c = db.conn()
        c.execute("DELETE FROM segments WHERE video_id=?", (vid,))
        c.execute("DELETE FROM seg_fts WHERE video_id=?", (vid,))
        c.executemany("INSERT INTO segments VALUES(?,?,?,?)", [(vid, a, b, t) for a, b, t in clean])
        c.executemany("INSERT INTO seg_fts(text, video_id, start) VALUES(?,?,?)", [(t, vid, a) for a, b, t in clean])
        c.execute("UPDATE transcripts SET edited=1, words=?, status=? WHERE video_id=?",
                  (sum(len(t.split()) for *_, t in clean), "ok" if clean else "none", vid))
        c.commit()
    db.log(vid, "transcript_edited", {"lines": len(clean)})
    write_srt(vid)  # keep the subtitle file in step
    return get(vid)


def _ts(x):
    ms = int(round(x * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def srt(vid):
    rows = db.q("SELECT start, end, text FROM segments WHERE video_id=? ORDER BY start", (vid,))
    out = []
    for i, r in enumerate(rows, 1):
        end = r["end"]
        nxt = rows[i]["start"] if i < len(rows) else None
        if nxt is not None and end > nxt:
            end = nxt - 0.05  # no overlapping subtitles
        out.append(f"{i}\n{_ts(r['start'])} --> {_ts(max(end, r['start'] + 0.8))}\n{r['text']}\n")
    return "\n".join(out)


def write_srt(vid, next_to_video=False):
    """Subtitle file for VLC. Default: data/subs/<id>.srt (passed to VLC on play). Optionally next to the video."""
    body = srt(vid)
    if not body:
        return None
    if next_to_video:
        v = db.get_video(vid)
        if not v or not v.get("file_path"):
            return None
        p = Path(v["file_path"]).with_suffix(".srt")
    else:
        p = db.DATA / "subs" / f"{vid}.srt"
        p.parent.mkdir(exist_ok=True)
    p.write_text(body, encoding="utf-8-sig")
    return p


def text_of(vid, limit=4000):
    return " ".join(r["text"] for r in db.q("SELECT text FROM segments WHERE video_id=? ORDER BY start", (vid,)))[:limit]


def all_text(limit=4000):
    out = {}
    for r in db.q("SELECT video_id, group_concat(text, ' ') t FROM (SELECT video_id, text FROM segments ORDER BY video_id, start) GROUP BY video_id"):
        out[r["video_id"]] = (r["t"] or "")[:limit]
    return out


def search(q, limit=60):
    q = q.strip()
    if not q:
        return []
    words = re.findall(r"[\w']+", q)
    if not words:
        return []
    fts = " ".join(f'"{w}"' for w in words) if len(words) > 1 and not q.startswith('"') else (q if q.startswith('"') else f'"{words[0]}"*')
    try:
        rows = db.q("""SELECT video_id, start, snippet(seg_fts, 0, '[[', ']]', '…', 14) snip, bm25(seg_fts) rank
                       FROM seg_fts WHERE seg_fts MATCH ? ORDER BY rank LIMIT ?""", (fts, limit))
    except Exception:
        return []
    out = []
    for r in rows:
        v = db.q("SELECT title, rating, favorite FROM videos WHERE id=?", (r["video_id"],), one=True)
        if v:
            out.append({"id": r["video_id"], "start": r["start"], "snippet": r["snip"], "title": v["title"],
                        "rating": v["rating"], "favorite": v["favorite"]})
    return out


def stats():
    one = lambda s: db.q(s, one=True)[0]
    return {"done": one("SELECT COUNT(*) FROM transcripts WHERE status IN ('ok','none')"),
            "with_speech": one("SELECT COUNT(*) FROM transcripts WHERE status='ok'"),
            "errors": one("SELECT COUNT(*) FROM transcripts WHERE status='error'"),
            "queue": len(pending()), "local": one("SELECT COUNT(*) FROM videos WHERE file_path IS NOT NULL AND status!='rejected'"),
            "words": one("SELECT COALESCE(SUM(words),0) FROM transcripts")}
