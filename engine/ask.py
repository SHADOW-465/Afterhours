"""Phase 4: Ask. Plain-language search over the library, on this laptop, no AI model.

The question is split into understood filters (rating, length, file/link, favourite, watched, keep level,
category, site, performer, status, time added) and leftover words. Leftover words are searched in titles,
tags, notes, performers, theme names and transcripts. If the words don't hit anything, it falls back to
the visual model ("looks like …"). Every answer says what was understood, so nothing is hidden.
"""
import json
import re

import db

NUM = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5}
STOP = set("""a an the and or of in on with that which who to for me my i show find give list all any some videos video clips clip
 ones one is are was were be have has had it its from by about like what where there this these those please can you
 want get only just more than less under over at least most top best""".split())


def _num(s):
    return NUM.get(s, None) if not s.isdigit() else int(s)


def parse(q):
    s = " " + q.lower().strip() + " "
    f, said = {}, []

    def take(rx, fn, label):
        nonlocal s
        m = re.search(rx, s)
        if m:
            fn(m)
            said.append(label(m) if callable(label) else label)
            s = s[:m.start()] + " " + s[m.end():]
            return True
        return False

    # rating
    take(r"\b(unrated|not rated|haven'?t rated|never rated)\b", lambda m: f.update(unrated=True), "not rated yet")
    take(r"\b(\d|one|two|three|four|five)\s*(?:★|stars?)\s*(?:and up|\+|or more|or better|plus)?", lambda m: f.update(min_rating=_num(m.group(1)), exact="and up" not in m.group(0) and "+" not in m.group(0) and "more" not in m.group(0) and "better" not in m.group(0) and "plus" not in m.group(0)),
         lambda m: f"rated {m.group(1)}★" + ("" if f.get("exact") else " and up"))
    take(r"\b(loved|best|favou?rite rated|top rated|highly rated)\b", lambda m: f.update(min_rating=f.get("min_rating") or 4), "rated 4★+")
    take(r"\b(favou?rites?|hearted|♥)\b", lambda m: f.update(fav=True), "favourites")
    take(r"\b(rejected|not for me|disliked)\b", lambda m: f.update(rejected=True), "ones you rejected")
    # file / link
    take(r"\b(downloaded|on disk|files?|local)\b", lambda m: f.update(kind="file"), "downloaded")
    take(r"\b(links? only|not downloaded|undownloaded|just links?|links?)\b", lambda m: f.update(kind="link"), "links only")
    # watching
    take(r"\b(unwatched|haven'?t watched|not watched|never watched)\b", lambda m: f.update(unwatched=True), "not watched yet")
    take(r"\b(watched|seen)\b", lambda m: f.update(watched=True), "watched")
    take(r"\b(replayed|rewatched|re-?watched)\b", lambda m: f.update(replayed=True), "parts replayed")
    # length
    take(r"\b(?:under|less than|shorter than|below|<)\s*(\d+)\s*(?:min(?:ute)?s?|m)\b", lambda m: f.update(max_len=int(m.group(1)) * 60), lambda m: f"under {m.group(1)} min")
    take(r"\b(?:over|more than|longer than|above|>)\s*(\d+)\s*(?:min(?:ute)?s?|m)\b", lambda m: f.update(min_len=int(m.group(1)) * 60), lambda m: f"over {m.group(1)} min")
    take(r"\b(short|quick)\b", lambda m: f.update(max_len=f.get("max_len") or 600), "under 10 min")
    take(r"\b(long)\b", lambda m: f.update(min_len=f.get("min_len") or 1800), "over 30 min")
    # time added
    take(r"\b(?:added |new )?(today|this week|this month|recently|recent|new)\b", lambda m: f.update(days={"today": 1, "this week": 7, "this month": 31}.get(m.group(1), 7)), lambda m: f"added {m.group(1)}")
    # watchlist
    take(r"\b(watchlist|watch later|later)\b", lambda m: f.update(list="watchlist"), "on your watchlist")
    # speech / visual hints
    take(r"\b(?:where|that|which)?\s*(?:she|he|they|someone)?\s*(?:says?|said|talks? about|mentions?)\s+[\"“]?([^\"”]+?)[\"”]?\s*$", lambda m: f.update(says=m.group(1).strip()), lambda m: f"says “{m.group(1).strip()}”")
    take(r"\b(?:looks? like|showing|scene with|wearing|in a|at a)\s+(.+)$", lambda m: f.update(looks=m.group(1).strip()), lambda m: f"looks like “{m.group(1).strip()}”")
    # match
    take(r"\b(match(?:es)? my taste|for me|i'?d like|i would like|recommended|picks?)\b", lambda m: f.update(min_match=70), "match 70%+")
    words = [w for w in re.findall(r"[\w'+-]+", s) if w not in STOP and len(w) > 1]
    return f, said, words


def run(q, scores):
    f, said, words = parse(q)
    vids = [db.row_to_dict(r) for r in db.q("SELECT * FROM videos WHERE blocked=0 AND inbox IS NULL")]
    cats = {(v.get("category") or "").lower(): v.get("category") for v in vids if v.get("category")}
    sites = {(v.get("site") or "").lower(): v.get("site") for v in vids if v.get("site")}
    import taste
    themes = taste.themes()
    # words that name a category / site / theme become filters
    rest = []
    for w in words:
        if w in cats:
            f.setdefault("cats", []).append(cats[w]); said.append(f"category {cats[w]}")
        elif w in sites:
            f["site"] = sites[w]; said.append(f"site {sites[w]}")
        else:
            rest.append(w)
    th_hit = [t for t in themes if any(w in t["name"].lower().split() or w in t["keywords"] for w in rest)]
    replayed_ids = set()
    if f.get("replayed"):
        replayed_ids = {r["video_id"] for r in db.q("SELECT video_id FROM watch WHERE replays IS NOT NULL AND replays!='[]'")}
    import speech
    spoken_hits = {}
    if f.get("says"):
        for r in speech.search(f["says"], 200):
            spoken_hits.setdefault(r["id"], r)
    since = None
    if f.get("days"):
        from datetime import datetime, timedelta
        start = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=f["days"] - 1)
        since = start.isoformat(sep=" ", timespec="seconds")
    spoken = speech.all_text(20000) if rest else {}
    out, passed = [], set()
    for v in vids:
        if f.get("rejected"):
            if v["status"] != "rejected":
                continue
        elif v["status"] == "rejected":
            continue
        if f.get("unrated") and v["rating"]:
            continue
        if f.get("min_rating") and (v["rating"] < f["min_rating"] or (f.get("exact") and v["rating"] != f["min_rating"])):
            continue
        if f.get("fav") and not v.get("favorite"):
            continue
        if f.get("kind") == "file" and not v.get("file_path"):
            continue
        if f.get("kind") == "link" and v.get("file_path"):
            continue
        if f.get("unwatched") and (v.get("watch_pct") or v["rating"]):
            continue
        if f.get("watched") and not (v.get("watch_pct") or v["rating"]):
            continue
        if f.get("replayed") and v["id"] not in replayed_ids:
            continue
        d = v.get("duration") or 0
        if f.get("max_len") and not (0 < d <= f["max_len"]):
            continue
        if f.get("min_len") and d < f["min_len"]:
            continue
        if since and (v.get("created_at") or "") < since:
            continue
        if f.get("list") == "watchlist" and not v.get("wl_at"):
            continue
        if f.get("status") and v["status"] != f["status"]:
            continue
        if f.get("cats") and v.get("category") not in f["cats"]:
            continue
        if f.get("site") and v.get("site") != f["site"]:
            continue
        sc = scores.get(v["id"]) or {}
        if f.get("min_match") and (sc.get("m") or 0) < f["min_match"]:
            continue
        if f.get("says") and v["id"] not in spoken_hits:
            continue
        passed.add(v["id"])
        hit, where = 0, []
        if rest:
            meta_text = " ".join([v["title"] or "", " ".join(v["tags"]), v.get("note") or "", v.get("performers") or "",
                                  v.get("studio") or "", v.get("series") or "", v.get("description") or ""]).lower()
            theme_ids = {t["id"] for t in sc.get("themes", [])}
            for w in rest:
                if re.search(r"(?<![a-z])" + re.escape(w), meta_text):
                    hit += 2; where.append(w)
                elif any(t["id"] in theme_ids for t in th_hit if w in t["name"].lower().split() or w in t["keywords"]):
                    hit += 2; where.append(f"{w} (theme)")
                elif re.search(r"(?<![a-z])" + re.escape(w), (spoken.get(v["id"]) or "").lower()):
                    hit += 1; where.append(f"{w} (said)")
            if hit < len(rest):  # every word must hit somewhere
                continue
        out.append({"id": v["id"], "hit": hit, "m": sc.get("m"), "where": where,
                    "at": spoken_hits.get(v["id"], {}).get("start"), "snippet": spoken_hits.get(v["id"], {}).get("snippet")})
    fallback = None
    if f.get("looks") or (rest and not out and not f.get("says")):
        import visual
        if visual.available():
            phrase = f.get("looks") or " ".join(rest)
            allowed = {o["id"] for o in out} if f.get("looks") and out else None
            pool = allowed if allowed is not None else passed  # never ignore the other filters
            vis = [r for r in visual.search_text(phrase, 700) if r["id"] in pool][:40]
            if not f.get("looks"):
                fallback = f"No title, tag or transcript has “{' '.join(rest)}”, so these are the closest by look."
                said.append(f"looks like “{phrase}”")
            base = {o["id"]: o for o in out}
            ok_ids = {v["id"] for v in vids if v["status"] != "rejected"}
            out = [{"id": r["id"], "hit": r["score"], "m": (scores.get(r["id"]) or {}).get("m"), "where": ["by look"],
                    "at": r["at"], "snippet": None} for r in vis if r["id"] in ok_ids and (not base or r["id"] in base or not f.get("looks"))][:40]
    out.sort(key=lambda o: (o["hit"], o["m"] or 0), reverse=True)
    if rest and not fallback:
        said.append("words: " + ", ".join(rest))
    if f.get("says") and not out:
        n = db.q("SELECT COUNT(*) FROM transcripts WHERE status='ok'", one=True)[0]
        fallback = f"Only {n} videos have transcripts so far; more are made in the background (Settings → AI viewer)."
    return {"understood": said, "count": len(out), "results": out[:200], "note": fallback, "words": rest}
