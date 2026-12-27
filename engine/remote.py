"""Play a link's video inside the app (no download).

yt-dlp finds the site's video address; the engine then passes the bytes through (sites refuse direct
requests from the app page: CORS / referer). HLS playlists are rewritten so every piece comes through here.
Nothing is saved to disk.
"""
import base64
import json
import ssl
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request

import certifi

import db

_cache = {}  # vid -> (time, info)
_lock = threading.Lock()
TTL = 20 * 60
CTX = ssl.create_default_context(cafile=certifi.where())


def _pick(formats, max_h=720):
    def h(f):
        return f.get("height") or 0
    vid_ok = [f for f in formats if f.get("vcodec") not in (None, "none") and f.get("url")]
    prog = [f for f in vid_ok if f.get("protocol") in ("https", "http") and f.get("ext") == "mp4" and f.get("acodec") not in (None, "none")
            and h(f) <= max_h]
    hls = [f for f in vid_ok if "m3u8" in (f.get("protocol") or "") and h(f) <= max_h]
    best_prog = max(prog, key=h, default=None)
    best_hls = max(hls, key=h, default=None)
    # a 240p file is worse than a 720p stream: prefer HLS when it is clearly sharper
    if best_hls and (not best_prog or h(best_hls) >= h(best_prog) + 200):
        return "hls", best_hls
    if best_prog:
        return "mp4", best_prog
    return (None, None)


def resolve(vid):
    with _lock:
        hit = _cache.get(vid)
        if hit and time.time() - hit[0] < TTL:
            return hit[1]
    v = db.get_video(vid)
    if not v or not v.get("url"):
        raise LookupError("No link for this video")
    r = subprocess.run([sys.executable, "-m", "yt_dlp", "-J", "--no-warnings", "--no-playlist", v["url"]],
                       capture_output=True, text=True, timeout=60, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if r.returncode:
        raise LookupError((r.stderr.strip().splitlines() or ["The site didn't answer"])[-1][:200])
    d = json.loads(r.stdout)
    kind, f = _pick(d.get("formats") or [d])
    if not f:
        raise LookupError("This site doesn't offer a playable stream")
    info = {"kind": kind, "url": f["url"], "height": f.get("height"),
            "headers": {**(d.get("http_headers") or {}), **(f.get("http_headers") or {})}, "page": v["url"]}
    info["headers"].setdefault("Referer", v["url"])
    with _lock:
        _cache[vid] = (time.time(), info)
    return info


def _open(url, headers, rng=None):
    h = dict(headers)
    if rng:
        h["Range"] = rng
    return urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=30, context=CTX)


def enc(u):
    return base64.urlsafe_b64encode(u.encode()).decode()


def dec(s):
    return base64.urlsafe_b64decode(s.encode()).decode()


def playlist(vid, url=None):
    """Fetch an HLS playlist and point every address in it back at this engine."""
    info = resolve(vid)
    url = url or info["url"]
    text = _open(url, info["headers"]).read().decode("utf-8", "replace")
    out = []
    for line in text.splitlines():
        s = line.strip()
        if s and not s.startswith("#"):
            absu = urllib.parse.urljoin(url, s)
            kind = "pl" if (".m3u8" in s or "#EXT-X-STREAM-INF" in (out[-1] if out else "")) else "seg"
            out.append(f"/api/remote/{vid}/{kind}?u={enc(absu)}")
        elif 'URI="' in s:
            pre, rest = s.split('URI="', 1)
            u, post = rest.split('"', 1)
            absu = urllib.parse.urljoin(url, u)
            out.append(f'{pre}URI="/api/remote/{vid}/seg?u={enc(absu)}"{post}')
        else:
            out.append(line)
    return "\n".join(out) + "\n"
