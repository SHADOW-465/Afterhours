"""Page details for link-only videos: thumbnail, title, tags, length, views, description, dead-link check.

Runs in the background, 4 links at once (different sites). Tries the page's own tags first (og:image etc.),
then yt-dlp (no download) if the page gives too little. A site that doesn't answer 3 times in a row is set
aside as "needs VPN" (link_status='unreachable') instead of waiting on every one of its links.
"""
import html
import json
import re
import threading
import time
import ssl
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

import db
from safety import blocked

try:  # Python's own certificate list misses some sites' issuers; certifi's is complete.
    import certifi
    urllib.request.install_opener(urllib.request.build_opener(urllib.request.HTTPSHandler(context=ssl.create_default_context(cafile=certifi.where()))))
except ImportError:
    pass
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36"
DEAD_WORDS = re.compile(r"(video (was |has been )?(deleted|removed|disabled)|not found|no longer available|"
                        r"page (you requested )?(was )?not found|this video is unavailable|404)", re.I)
MAX_TRIES = 3
WORKERS = 4         # links at once
PAGE_TIMEOUT = 8    # seconds to wait for a site before calling it unreachable
STRIKES = 3         # unreachable in a row -> set the rest of that site aside
state = {"running": False, "done": 0, "total": 0, "current": None, "dead": 0, "failed": 0, "left": 0, "vpn": 0}
THROTTLE = (423, 429)   # "slow down" answers
COOLDOWN = 300          # seconds a site is left alone after it asks us to slow down
_cool_until = {}
_wake = threading.Event()
_strikes = defaultdict(int)
_slock = threading.Lock()


def init():
    cols = {r[1] for r in db.q("PRAGMA table_info(videos)")}
    for col, typ in [("description", "TEXT"), ("views", "INTEGER"), ("meta_at", "TEXT"),
                     ("meta_tries", "INTEGER DEFAULT 0"), ("link_status", "TEXT"), ("cat_auto", "INTEGER DEFAULT 0")]:
        if col not in cols:
            db.x(f"ALTER TABLE videos ADD COLUMN {col} {typ}")
    # repair: titles that were really error pages ("503 Service Unavailable", "Not found"…) → fetch the details again
    for r in db.q("SELECT id, title, url, file_name FROM videos WHERE title IS NOT NULL"):
        if ERROR_TITLE.match(r["title"].strip()):
            db.x("UPDATE videos SET title=?, meta_at=NULL, meta_tries=0 WHERE id=?", (r["file_name"] or r["url"], r["id"]))
            db.log(r["id"], "title_repaired", {"was": r["title"][:80]})
    # once: the old loop gave up on 1,000+ links whose sites simply didn't answer (no VPN). Sort them again,
    # now that an unreachable site is set aside as "needs VPN" quickly instead of failing each link 3 times.
    if db.setting("meta_v2") != "1":
        db.x("UPDATE videos SET meta_at=NULL, meta_tries=0 WHERE link_status='error'")
        db.set_setting("meta_v2", "1")
    # once: links that opened fine but gave no tags (the page tags are hidden in its script): read them again with yt-dlp
    if db.setting("meta_v3") != "1":
        db.x("""UPDATE videos SET meta_at=NULL, meta_tries=0 WHERE link_status='ok' AND url LIKE 'http%'
                AND (tags IS NULL OR tags IN ('','[]')) AND file_path IS NULL""")
        db.set_setting("meta_v3", "1")


def mirror(url):
    """Main domains of some sites time out in India; use the mirror the user browses."""
    p = urlsplit(url)
    host = p.netloc.lower()
    if "xhamster" in host and host != "xhamster46.desi":
        host = "xhamster46.desi"
    elif re.search(r"(^|\.)xvideos\.com$", host):
        host = "www.xvv1deos.com"
    return urlunsplit((p.scheme or "https", host, p.path, p.query, ""))


def _meta(page, *names):
    for n in names:
        for pat in (rf'<meta[^>]+(?:property|name|itemprop)=["\']{re.escape(n)}["\'][^>]*content=["\']([^"\']*)',
                    rf'<meta[^>]+content=["\']([^"\']*)["\'][^>]*(?:property|name|itemprop)=["\']{re.escape(n)}["\']'):
            m = re.search(pat, page, re.I)
            if m and m.group(1).strip():
                return html.unescape(m.group(1).strip())
    return None


def _iso_dur(s):
    m = re.match(r"P(?:T)?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", s or "")
    if not m or not any(m.groups()):
        return None
    h, mi, se = (int(x or 0) for x in m.groups())
    return h * 3600 + mi * 60 + se


GENERIC = {"all", "contest", "videos", "top", "new", "popular", "search", "best", "trending", "categories", "a-z"}


def _name(slug):
    return " ".join(w.capitalize() for w in re.split(r"[-_+]+", html.unescape(slug)) if w)


def people(page):
    """Performers and studio from the page. Uses anchor text when present, else the link slug."""
    stars = []
    for slug, text in re.findall(r'href="[^"]*/(?:pornstars|models|stars|actors|performers)/([^"/?#]+)"[^>]*>\s*(?:<[^>]+>\s*)*([^<]{2,40})?', page):
        if slug.lower() in GENERIC:
            continue
        name = (text or "").strip() or _name(slug)
        if name and name.lower() not in {s.lower() for s in stars}:
            stars.append(name)
    studio = None
    m = re.search(r'"channel"\s*,\s*"id"\s*:\s*\d+\s*,\s*"name"\s*:\s*"([^"]{2,60})"', page) or \
        re.search(r'"sponsorChannel"\s*:\s*\{[^}]*?"name"\s*:\s*"([^"]{2,60})"', page)
    if m:
        studio = html.unescape(m.group(1))
    else:
        for slug in re.findall(r'href="[^"]*/(?:channels|studios|sites|networks)/([^"/?#]+)"', page):
            if slug.lower() not in GENERIC:
                studio = _name(slug)
                break
    return (", ".join(stars[:8]) or None), studio


# Category from tags/title, only for videos whose category was left on "auto".
CAT_RULES = [
    ("Medical roleplay", r"medical|doctor|nurse|clinic|exam"),
    ("Asian / JAV", r"\bjav\b|japanese|asian|korean|chinese|\b[a-z]{2,5}-\d{3,4}\b"),
    ("Lesbian", r"lesbian|girl ?on ?girl|\bwlw\b"),
    ("Femdom", r"femdom|chastity|mistress|dominatrix|pegging|cuckold|\bjoi\b|cbt|tease and denial|denial"),
    ("Bondage / BDSM", r"bondage|bdsm|shibari|rope|tied|hogtie|gag|spank|whip|slave|bound|restrain"),
    ("Group", r"gangbang|orgy|group|threesome|foursome|\bdp\b|double penetration|bukkake"),
    ("Humiliation", r"humiliat|degrad"),
    ("Anal", r"\banal\b|ass ?fuck|butt ?fuck"),
    ("Creampie", r"creampie"),
]


def guess_category(title, tags):
    text = f"{title or ''} {' '.join(tags or [])}".lower()
    for cat, rx in CAT_RULES:
        if re.search(rx, text):
            return cat
    return None


# Titles of error / bot-check pages. Saving them as the video title was a bug.
ERROR_TITLE = re.compile(r"^(wait a moment|just a moment|5\d\d\b|4\d\d\b|access denied|attention required|please wait|"
                         r"are you (a )?human|verify you are human|ddos-guard|security check|error\b|forbidden|"
                         r"(page )?not found|service (temporarily )?unavailable|bad gateway|internal server error)", re.I)
DEAD_TITLE = re.compile(r"^(404\b|(page )?not found|this video (is|has been) (removed|deleted|unavailable)|video not found)", re.I)


def xh_tags(page):
    """xHamster keeps the tag list, performers and channel in its page script (videoTagsComponent), not in meta tags."""
    out = {"tags": [], "performers": None, "studio": None}
    i = page.find('"videoTagsComponent"')
    j = page.find('"tags":[', i) if i >= 0 else -1
    if j < 0:
        return out
    try:
        items, _ = json.JSONDecoder().raw_decode(page[j + 7:])
    except ValueError:
        return out
    stars = []
    for t in items if isinstance(items, list) else []:
        if not isinstance(t, dict):
            continue
        name = (t.get("nameEn") or t.get("name") or "").strip()
        if not name:
            continue
        if t.get("isChannel") or t.get("isBrand"):
            out["studio"] = out["studio"] or name
        elif t.get("isPornstar") or t.get("isModel") or t.get("isPerformer"):
            stars.append(name)
        elif not re.fullmatch(r"HD Videos|In [A-Z][a-z]+|\d+ ?FPS|4K Videos?", name):
            out["tags"].append(name)
    out["performers"] = ", ".join(stars[:8]) or None
    return out


def from_page(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9"})
    try:
        with urllib.request.urlopen(req, timeout=PAGE_TIMEOUT) as r:
            page = r.read(900_000).decode("utf-8", "ignore")
    except urllib.error.HTTPError as e:
        if e.code in THROTTLE:
            return {"status": "throttled", "error": f"HTTP {e.code}"}
        return {"status": "dead" if e.code in (404, 410) else "error", "error": f"HTTP {e.code}"}
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        # the site didn't answer at all (blocked here, needs a VPN, or down): don't wait on it again
        return {"status": "unreachable", "error": str(getattr(e, "reason", e))[:120]}
    title = _meta(page, "og:title", "twitter:title")
    if not title:
        m = re.search(r"<title[^>]*>(.*?)</title>", page, re.I | re.S)
        title = html.unescape(m.group(1).strip()) if m else None
    if title and ERROR_TITLE.match(title.strip()):
        return {"status": "dead" if DEAD_TITLE.match(title.strip()) else "error", "error": f"error page: {title.strip()[:60]}"}
    out = {"status": "ok", "title": title, "thumb": _meta(page, "og:image", "twitter:image", "thumbnailUrl"),
           "description": _meta(page, "og:description", "description", "twitter:description")}
    dur = _meta(page, "video:duration", "og:video:duration")
    out["duration"] = float(dur) if dur and dur.replace(".", "").isdigit() else None
    tags = [t for t in re.findall(r'<meta[^>]+property=["\']video:tag["\'][^>]*content=["\']([^"\']+)', page, re.I)]
    kw = _meta(page, "keywords")
    if not tags and kw:
        tags = [t.strip() for t in kw.split(",")]
    # JSON-LD VideoObject: duration, views, keywords
    for block in re.findall(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', page, re.I | re.S):
        try:
            data = json.loads(block)
        except Exception:
            continue
        for d in data if isinstance(data, list) else [data]:
            if not isinstance(d, dict) or "Video" not in str(d.get("@type", "")):
                continue
            out["duration"] = out["duration"] or _iso_dur(d.get("duration"))
            out["thumb"] = out["thumb"] or (d.get("thumbnailUrl")[0] if isinstance(d.get("thumbnailUrl"), list) else d.get("thumbnailUrl"))
            st = d.get("interactionStatistic")
            for s in st if isinstance(st, list) else [st] if st else []:
                if "Watch" in str(s.get("interactionType", "")):
                    try:
                        out["views"] = int(s.get("userInteractionCount"))
                    except (TypeError, ValueError):
                        pass
            if not tags and d.get("keywords"):
                tags = [t.strip() for t in str(d["keywords"]).split(",")]
    xt = xh_tags(page)
    tags = tags or xt["tags"]
    out["tags"] = [t for t in dict.fromkeys(t.strip() for t in tags if t and len(t.strip()) < 40)][:25]
    out["performers"], out["studio"] = people(page)
    out["performers"] = out["performers"] or xt["performers"]
    out["studio"] = out["studio"] or xt["studio"]
    if not out["duration"]:
        m = re.search(r'"videoModel":\{[^{}]*?"duration":(\d+)', page)  # xHamster keeps it here
        if m:
            out["duration"] = float(m.group(1))
    if not out["thumb"] and title and DEAD_WORDS.search(title):
        out["status"] = "dead"
    return out


def from_ytdlp(url):
    try:
        import yt_dlp
        with yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True, "skip_download": True, "socket_timeout": PAGE_TIMEOUT}) as y:
            i = y.extract_info(url, download=False)
    except Exception as e:
        msg = str(e)
        if re.search(r"HTTP Error (429|423)", msg):
            return {"status": "throttled", "error": msg[:200]}
        return {"status": "dead" if re.search(r"404|not found|removed|deleted|unavailable", msg, re.I) else "error",
                "error": msg[:200]}
    return {"status": "ok", "title": i.get("title"), "thumb": i.get("thumbnail"), "duration": i.get("duration"),
            "views": i.get("view_count"), "description": (i.get("description") or "")[:1000] or None,
            "tags": (i.get("tags") or [])[:25] + (i.get("categories") or [])[:5],
            "performers": ", ".join(i.get("cast") or []) or None, "studio": i.get("channel") or i.get("uploader")}


def _save_image(vid, url, referer):
    if not url or url.startswith("data:"):
        return False
    folder = db.MEDIA / vid
    folder.mkdir(parents=True, exist_ok=True)
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": referer})
        with urllib.request.urlopen(req, timeout=20) as r:
            data = r.read(4_000_000)
        if len(data) < 800:
            return False
        (folder / "site.jpg").write_bytes(data)
        return True
    except Exception:
        return False


def _cool(site):
    _cool_until[site or ""] = time.time() + COOLDOWN
    state["cooling"] = sorted(k for k, t in _cool_until.items() if t > time.time())
    print(f"meta: {site} asked us to slow down, pausing it for {COOLDOWN // 60} min", flush=True)


def process(v):
    url = mirror(v["url"])
    site = v["site"] or ""
    info = from_page(url)
    if info["status"] == "throttled":
        _cool(site)
        return "wait"          # nothing saved: the link stays in the queue
    # The page's own tags often lack the tag list, length, picture or title: ask yt-dlp (it knows each site) for those.
    if info["status"] == "ok" and (not info.get("thumb") or not info.get("title") or not info.get("tags") or not info.get("duration")):
        y = from_ytdlp(url)
        if y["status"] == "throttled":
            _cool(site)
        elif y["status"] == "ok":
            info = {**y, **{k: val for k, val in info.items() if val}}
    elif info["status"] == "error":
        y = from_ytdlp(url)
        if y["status"] == "throttled":
            _cool(site)
            return "wait"
        info = y if y["status"] != "error" else info
    now = db.now()
    if info["status"] == "unreachable":
        # not the link's fault: don't use up its tries; "Try again" (with a VPN on) picks it up
        db.x("UPDATE videos SET link_status='unreachable', meta_at=? WHERE id=?", (now, v["id"]))
        return "unreachable"
    if info["status"] != "ok":
        tries = (v["meta_tries"] or 0) + 1
        db.x("UPDATE videos SET meta_tries=?, link_status=?, meta_at=? WHERE id=?",
             (tries, info["status"], now, v["id"]))
        if info["status"] == "dead":
            db.log(v["id"], "dead_link", {"error": info.get("error")})
        return info["status"]
    hit = blocked(info.get("title"), info.get("tags"), info.get("description"))
    cur = db.get_video(v["id"])
    tags = list(cur["tags"])
    for t in info.get("tags") or []:
        if t.lower() not in {x.lower() for x in tags}:
            tags.append(t)
    title = cur["title"]
    placeholder = not title or title == cur["url"] or title.startswith("http") or re.fullmatch(r"[\w.-]+\.[a-z]{2,}", title or "")
    if placeholder and info.get("title"):
        title = info["title"][:300]
    # A file linked to a page by title alone: if the page's length doesn't match the file, flag it.
    if cur.get("file_path") and cur.get("duration") and info.get("duration") and abs(cur["duration"] - info["duration"]) > 10:
        db.x("UPDATE videos SET link_status='mismatch', meta_at=? WHERE id=?", (db.now(), v["id"]))
        db.log(v["id"], "source_uncertain", {"file_len": cur["duration"], "page_len": info["duration"]})
        return "mismatch"
    got_img = _save_image(v["id"], info.get("thumb"), url)
    # categories.py sorts it (several categories + the main one) once the details are in; it never touches yours
    db.x("""UPDATE videos SET performers=COALESCE(NULLIF(performers,''), ?), studio=COALESCE(NULLIF(studio,''), ?)
            WHERE id=?""", (info.get("performers"), info.get("studio"), v["id"]))
    db.x("""UPDATE videos SET title=?, tags=?, duration=COALESCE(duration, ?), views=COALESCE(?, views),
            description=COALESCE(?, description), remote_thumb=COALESCE(?, remote_thumb), link_status='ok',
            meta_at=?, meta_tries=COALESCE(meta_tries,0)+1, blocked=CASE WHEN ? THEN 1 ELSE blocked END WHERE id=?""",
         (title, json.dumps(tags), info.get("duration"), info.get("views"), info.get("description"),
          f"/media/{v['id']}/site.jpg" if got_img else None, now, 1 if hit else 0, v["id"]))
    return "ok"


def pending():
    return db.q(f"""SELECT id,url,site,meta_tries FROM videos WHERE meta_at IS NULL
                    AND COALESCE(meta_tries,0) < {MAX_TRIES} AND url LIKE 'http%' AND blocked=0
                    ORDER BY (inbox IS NOT NULL), COALESCE(seen_count,0) DESC, created_at DESC, id""")


def counts():
    """The real numbers for the progress line (not a per-restart count)."""
    one = lambda s: db.q(s, one=True)[0]
    state["left"] = one(f"""SELECT COUNT(*) FROM videos WHERE meta_at IS NULL AND COALESCE(meta_tries,0) < {MAX_TRIES}
                            AND url LIKE 'http%' AND blocked=0""")
    state["vpn"] = one("SELECT COUNT(*) FROM videos WHERE link_status='unreachable'")
    state["dead"] = one("SELECT COUNT(*) FROM videos WHERE link_status='dead'")
    return state


def retry_failed():
    db.x("UPDATE videos SET meta_at=NULL WHERE link_status='error' AND COALESCE(meta_tries,0) < ?", (MAX_TRIES,))
    kick()


def retry_unreachable():
    """'Try again' after turning a VPN on: every link set aside as needing a VPN goes back in the queue."""
    with _slock:
        _strikes.clear()
    n = db.x("UPDATE videos SET meta_at=NULL WHERE link_status='unreachable'").rowcount
    kick()
    return n


def refetch(vid):
    """Get one video's details again, right now (ignores the try limit)."""
    v = db.q("SELECT id,url,site,meta_tries FROM videos WHERE id=?", (vid,), one=True)
    if not v or not (v["url"] or "").startswith("http"):
        return "no link"
    db.x("UPDATE videos SET meta_at=NULL, meta_tries=0 WHERE id=?", (vid,))
    v = db.q("SELECT id,url,site,meta_tries FROM videos WHERE id=?", (vid,), one=True)
    try:
        return process(v)
    except Exception as e:  # noqa: BLE001
        db.x("UPDATE videos SET meta_tries=1, link_status='error', meta_at=? WHERE id=?", (db.now(), vid))
        print("refetch failed", vid, e, flush=True)
        return "error"


def _one(v):
    site = v["site"] or urlsplit(v["url"]).hostname or ""
    if _cool_until.get(v["site"] or "", 0) > time.time():
        return "wait"
    with _slock:
        if _strikes[site] >= STRIKES:
            db.x("UPDATE videos SET link_status='unreachable', meta_at=? WHERE id=?", (db.now(), v["id"]))
            return "unreachable"
    state["current"] = v["id"]
    try:
        r = process(v)
    except Exception as e:  # noqa: BLE001
        r = "error"
        db.x("UPDATE videos SET meta_tries=COALESCE(meta_tries,0)+1, link_status='error', meta_at=? WHERE id=?",
             (db.now(), v["id"]))
        print("meta failed", v["id"], e, flush=True)
    with _slock:
        _strikes[site] = _strikes[site] + 1 if r == "unreachable" else 0
    if r != "wait":
        state["done"] += 1
    state["failed"] += r == "error"
    return r


def _interleave(rows):
    """Round-robin by site, so the 4 workers hit different sites and one slow site can't hold up the rest."""
    by = defaultdict(list)
    for r in rows:
        by[r["site"] or ""].append(r)
    out, lists = [], list(by.values())
    while lists:
        for lst in lists:
            out.append(lst.pop(0))
        lists = [l for l in lists if l]
    return out


def worker():
    with ThreadPoolExecutor(WORKERS) as pool:
        while True:
            rows = pending()
            counts()
            if not rows:
                state.update(running=False, current=None)
                _wake.wait(600)
                _wake.clear()
                continue
            state.update(running=True)
            res = list(pool.map(_one, _interleave(rows)[:80]))
            counts()
            state["cooling"] = sorted(k for k, t in _cool_until.items() if t > time.time())
            # everything left belongs to a site that is resting: wait instead of spinning
            time.sleep(15 if res and all(r == "wait" for r in res) else 0.3)


def kick():
    _wake.set()


def start():
    init()
    threading.Thread(target=worker, daemon=True).start()
