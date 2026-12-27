"""Phase 3: watch tracking in VLC.

Each play starts VLC with its built-in HTTP interface on 127.0.0.1 (random port + password, never exposed).
A small thread polls the position every 2 s and records which parts you watched and which you replayed.
If VLC can't be reached (e.g. you set it to one-instance mode), playback still works, just untracked.
"""
import base64
import json
import os
import secrets
import socket
import subprocess
import threading
import time
import urllib.request

import db

BUCKET = 5  # seconds
active = {}  # video_id -> {"port", "started", "pos", "length"}


def init():
    db.conn().executescript("""
    CREATE TABLE IF NOT EXISTS watch(id INTEGER PRIMARY KEY AUTOINCREMENT, video_id TEXT, started TEXT, ended TEXT,
      watched REAL, coverage REAL, max_pos REAL, replays TEXT, tracked INTEGER);
    CREATE INDEX IF NOT EXISTS watch_vid ON watch(video_id);
    """)
    cols = {r[1] for r in db.q("PRAGMA table_info(videos)")}
    for c, t in [("watch_pct", "REAL"), ("watched_at", "TEXT"), ("watch_secs", "REAL DEFAULT 0")]:
        if c not in cols:
            db.x(f"ALTER TABLE videos ADD COLUMN {c} {t}")


def _free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def _status(port, pw):
    req = urllib.request.Request(f"http://127.0.0.1:{port}/requests/status.json",
                                 headers={"Authorization": "Basic " + base64.b64encode(f":{pw}".encode()).decode()})
    with urllib.request.urlopen(req, timeout=3) as r:
        return json.loads(r.read().decode("utf-8", "ignore"))


def play(v, start=0, hidden=False):
    vlc = db.setting("vlc_path")
    port, pw = _free_port(), secrets.token_hex(8)
    args = [vlc, "--extraintf=http", "--http-host=127.0.0.1", f"--http-port={port}", f"--http-password={pw}", "--no-one-instance"]
    if hidden:  # tests only: no window, no sound
        args += ["--intf=dummy", "--vout=dummy", "--aout=dummy"]
    if start:
        args.append(f"--start-time={int(start)}")
    if db.setting("subs_in_vlc") != "0":  # the transcript as subtitles (switch off in Settings → AI viewer)
        try:
            import speech
            sub = speech.write_srt(v["id"])
            if sub:
                args += [f"--sub-file={sub}", "--sub-track=0"]
        except Exception as e:  # noqa: BLE001
            print("subtitles failed", e, flush=True)
    p = subprocess.Popen(args + [v["file_path"]])
    threading.Thread(target=_track, args=(v["id"], p, port, pw, v.get("duration")), daemon=True).start()
    return p


def _regions(counts, length):
    """Replayed stretches: consecutive buckets watched 2+ times."""
    out, cur = [], None
    for i, c in enumerate(counts):
        if c >= 2:
            if cur and cur[1] == i:
                cur[1] = i + 1
                cur[2] = max(cur[2], c)
            else:
                cur = [i, i + 1, c]
                out.append(cur)
        else:
            cur = None
    regs = [{"start": a * BUCKET, "end": min(length or b * BUCKET, b * BUCKET), "times": c} for a, b, c in out if (b - a) * BUCKET >= 10]
    return sorted(regs, key=lambda r: (-r["times"], -(r["end"] - r["start"])))[:6]


def _track(vid, proc, port, pw, length):
    started = db.now()
    n = int((length or 3600) // BUCKET) + 2
    counts = [0] * n
    last_t, last_bucket, fails, ok_once = None, None, 0, False
    watched = 0.0
    active[vid] = {"port": port, "started": started, "pos": 0, "length": length}
    while proc.poll() is None:
        time.sleep(2)
        try:
            st = _status(port, pw)
            fails = 0
            ok_once = True
        except Exception:
            fails += 1
            if fails > 15 and not ok_once:
                break  # no HTTP interface: playback continues untracked
            continue
        if st.get("length") and st["length"] > 0 and (length is None or abs(st["length"] - (length or 0)) > 5):
            length = st["length"]
            need = int(length // BUCKET) + 2
            if need > len(counts):
                counts += [0] * (need - len(counts))
        t = st.get("time")
        if st.get("state") != "playing" or t is None:
            last_t = t
            continue
        b = int(t // BUCKET)
        if last_t is not None and 0 <= t - last_t <= 6:
            watched += t - last_t
            if b != last_bucket and b < len(counts):
                counts[b] += 1
        elif b < len(counts) and b != last_bucket:
            counts[b] += 1  # jumped here (seek)
        last_t, last_bucket = t, b
        active[vid]["pos"] = t
    active.pop(vid, None)
    if not ok_once:
        db.x("INSERT INTO watch(video_id,started,ended,tracked) VALUES(?,?,?,0)", (vid, started, db.now()))
        return
    seen = sum(1 for c in counts if c)
    total = max(1, int((length or 0) // BUCKET) + 1)
    coverage = round(min(1.0, seen / total), 3)
    regs = _regions(counts, length)
    db.x("INSERT INTO watch(video_id,started,ended,watched,coverage,max_pos,replays,tracked) VALUES(?,?,?,?,?,?,?,1)",
         (vid, started, db.now(), round(watched, 1), coverage, (max(i for i, c in enumerate(counts) if c) * BUCKET) if seen else 0,
          json.dumps(regs)))
    db.x("""UPDATE videos SET watch_pct=MAX(COALESCE(watch_pct,0), ?), watched_at=?, watch_secs=COALESCE(watch_secs,0)+? WHERE id=?""",
         (coverage, db.now(), round(watched, 1), vid))
    if watched >= 30:
        db.log(vid, "watched", {"secs": round(watched), "coverage": coverage, "replays": len(regs)})


def summary(vid):
    rows = [dict(r) for r in db.q("SELECT * FROM watch WHERE video_id=? AND tracked=1 ORDER BY id DESC", (vid,))]
    agg = {}
    for r in rows:
        for g in json.loads(r["replays"] or "[]"):
            k = (g["start"] // 15) * 15
            a = agg.setdefault(k, {"start": g["start"], "end": g["end"], "times": 0})
            a["times"] += g["times"]
            a["end"] = max(a["end"], g["end"])
    hot = sorted(agg.values(), key=lambda g: -g["times"])[:5]
    return {"sessions": len(rows), "best_coverage": max((r["coverage"] or 0 for r in rows), default=0),
            "total_secs": sum(r["watched"] or 0 for r in rows), "last": rows[0]["ended"] if rows else None,
            "replayed": sorted(hot, key=lambda g: g["start"]), "now": active.get(vid)}
