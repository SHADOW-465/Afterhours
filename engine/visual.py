"""Phase 3: visual fingerprint, all local.

- dHash of the 12 contact-sheet frames → true duplicates and overlaps (same footage, any quality).
- CLIP (ONNX, quantized, CPU) image embeddings of the same frames (or the site thumbnail for links)
  → "more like this" by look, "looks like V123" in the taste why, and text→image search ("red lingerie, outdoors").
"""
import json
import threading
import time
from pathlib import Path

import numpy as np
from PIL import Image

import db

MODEL_DIR = db.DATA / "models" / "clip"
MEAN = np.array([0.48145466, 0.4578275, 0.40821073], dtype=np.float32)
STD = np.array([0.26862954, 0.26130258, 0.27577711], dtype=np.float32)
FRAMES = 12
state = {"running": False, "done": 0, "total": 0, "current": None, "error": None}
_sess = {}
_wake = threading.Event()
_cache = {"emb": None, "key": None}


def init():
    db.conn().executescript("""
    CREATE TABLE IF NOT EXISTS visual(video_id TEXT PRIMARY KEY, src TEXT, hashes TEXT, emb BLOB, frames BLOB, n INTEGER, at TEXT);
    """)


def available():
    return (MODEL_DIR / "onnx" / "vision_model_quantized.onnx").exists()


def _session(kind):
    if kind not in _sess:
        import onnxruntime as ort
        o = ort.SessionOptions()
        o.intra_op_num_threads = 2  # leave the laptop usable
        _sess[kind] = ort.InferenceSession(str(MODEL_DIR / "onnx" / f"{kind}_model_quantized.onnx"), o, providers=["CPUExecutionProvider"])
    return _sess[kind]


def _frames(vid):
    folder = db.MEDIA / vid
    sp = folder / "sprite.jpg"
    if sp.exists():
        im = Image.open(sp).convert("RGB")
        w = im.width // FRAMES
        return "sprite", [im.crop((i * w, 0, (i + 1) * w, im.height)) for i in range(FRAMES)]
    for name in ("site.jpg", "thumb.jpg"):
        p = folder / name
        if p.exists():
            try:
                return name.split(".")[0], [Image.open(p).convert("RGB")]
            except Exception:
                return None, []
    return None, []


def dhash(img):
    g = np.asarray(img.convert("L").resize((9, 8), Image.LANCZOS), dtype=np.int16)
    bits = (g[:, 1:] > g[:, :-1]).flatten()
    return int("".join("1" if b else "0" for b in bits), 2)


def _prep(img):
    w, h = img.size
    s = 224 / min(w, h)
    img = img.resize((max(224, round(w * s)), max(224, round(h * s))), Image.BICUBIC)
    l, t = (img.width - 224) // 2, (img.height - 224) // 2
    a = np.asarray(img.crop((l, t, l + 224, t + 224)), dtype=np.float32) / 255.0
    return ((a - MEAN) / STD).transpose(2, 0, 1)


def _norm(x):
    return x / (np.linalg.norm(x, axis=-1, keepdims=True) + 1e-8)


def embed_images(imgs):
    out = _session("vision").run(None, {"pixel_values": np.stack([_prep(i) for i in imgs])})[0]
    return _norm(out.astype(np.float32))


def process(vid):
    src, imgs = _frames(vid)
    if not imgs:
        return False
    hashes = [format(dhash(i), "016x") for i in imgs] if src == "sprite" else []
    fe = embed_images(imgs)
    emb = _norm(fe.mean(axis=0))
    db.x("INSERT OR REPLACE INTO visual VALUES(?,?,?,?,?,?,?)",
         (vid, src, json.dumps(hashes), emb.astype(np.float32).tobytes(), fe.astype(np.float16).tobytes(), len(imgs), db.now()))
    return True


def pending():
    rows = db.q("""SELECT v.id, v.sprite, x.src FROM videos v LEFT JOIN visual x ON x.video_id=v.id
                   WHERE v.blocked=0 AND v.status!='rejected'""")
    out = []
    for r in rows:
        have_sprite = r["sprite"] == 1
        if r["src"] is None:
            if have_sprite or (db.MEDIA / r["id"] / "site.jpg").exists() or (db.MEDIA / r["id"] / "thumb.jpg").exists():
                out.append(r["id"])
        elif have_sprite and r["src"] != "sprite":  # downloaded since: upgrade from 1 thumbnail to 12 frames
            out.append(r["id"])
    return out


def ensure_model():
    """New laptop / restored backup: fetch the ~150 MB image model once (it isn't in backups)."""
    if available():
        return True
    try:
        from huggingface_hub import hf_hub_download
        state["current"] = "downloading the image model (once)"
        for f in ("onnx/vision_model_quantized.onnx", "onnx/text_model_quantized.onnx", "tokenizer.json", "preprocessor_config.json", "config.json"):
            hf_hub_download("Xenova/clip-vit-base-patch32", f, local_dir=str(MODEL_DIR))
        return available()
    except Exception as e:  # noqa: BLE001
        state["error"] = f"model download failed: {str(e)[:150]}"
        return False


def worker():
    time.sleep(20)
    while True:
        if not ensure_model():
            _wake.wait(3600)
            _wake.clear()
            continue
        todo = pending()
        if not todo:
            state.update(running=False, current=None)
            _wake.wait(600)
            _wake.clear()
            continue
        state.update(running=True, total=state["done"] + len(todo))
        for vid in todo[:25]:
            state["current"] = vid
            try:
                process(vid)
            except Exception as e:  # noqa: BLE001
                state["error"] = f"{vid}: {str(e)[:150]}"
                db.x("INSERT OR REPLACE INTO visual(video_id,src,at) VALUES(?,?,?)", (vid, "error", db.now()))
            state["done"] += 1
            time.sleep(0.2)
        _cache["key"] = None


def kick():
    _wake.set()


def start():
    init()
    threading.Thread(target=worker, daemon=True).start()


# ---------------- queries ----------------
def _all():
    key = db.q("SELECT COUNT(*), MAX(at) FROM visual", one=True)
    key = tuple(key)
    if _cache["key"] != key:
        ids, embs, frames = [], [], {}
        for r in db.q("SELECT video_id, emb, frames, n FROM visual WHERE emb IS NOT NULL"):
            ids.append(r["video_id"])
            embs.append(np.frombuffer(r["emb"], dtype=np.float32))
            if r["frames"]:
                frames[r["video_id"]] = np.frombuffer(r["frames"], dtype=np.float16).reshape(r["n"], 512).astype(np.float32)
        _cache.update(key=key, emb=(ids, np.stack(embs) if embs else np.zeros((0, 512), np.float32), frames))
    return _cache["emb"]


def similar(vid, k=12):
    ids, E, _ = _all()
    if vid not in ids:
        return []
    sims = E @ E[ids.index(vid)]
    order = np.argsort(-sims)
    st = {r["id"]: dict(r) for r in db.q("SELECT id, status, rating, title, file_path FROM videos")}
    out = []
    for i in order:
        o = ids[i]
        if o == vid or st.get(o, {}).get("status") == "rejected":
            continue
        out.append({"id": o, "sim": round(float(sims[i]), 3), "title": st[o]["title"], "rating": st[o]["rating"], "local": bool(st[o]["file_path"])})
        if len(out) >= k:
            break
    return out


def neighbours_all(k=5):
    """For the taste engine: each video's top-k visual neighbours among rated videos."""
    ids, E, _ = _all()
    if not ids:
        return {}
    rated = {r["id"]: (1 if r["status"] == "rejected" else r["rating"]) for r in db.q("SELECT id, rating, status FROM videos WHERE rating>0 OR status='rejected'")}
    ri = [i for i, x in enumerate(ids) if x in rated]
    if not ri:
        return {}
    R = E[ri]
    S = E @ R.T
    out = {}
    for a, vid in enumerate(ids):
        row = S[a]
        order = np.argsort(-row)[:k + 1]
        out[vid] = [(ids[ri[j]], float(row[j]), rated[ids[ri[j]]]) for j in order if ids[ri[j]] != vid][:k]
    return out


_tok = {}


def embed_text(q):
    if "t" not in _tok:
        from tokenizers import Tokenizer
        _tok["t"] = Tokenizer.from_file(str(MODEL_DIR / "tokenizer.json"))
    ids = _tok["t"].encode(q.lower()).ids[:77]
    out = _session("text").run(None, {"input_ids": np.array([ids], dtype=np.int64)})[0]
    return _norm(out.astype(np.float32))[0]


def search_text(q, k=40):
    """Find videos (and the moment, for downloaded ones) that look like the description."""
    ids, E, frames = _all()
    if not ids:
        return []
    t = embed_text(q)
    st = {r["id"]: dict(r) for r in db.q("SELECT id, title, rating, status, duration, file_path FROM videos")}
    scored = []
    for i, vid in enumerate(ids):
        if st.get(vid, {}).get("status") == "rejected":
            continue
        f = frames.get(vid)
        if f is not None and len(f) > 1:
            fs = f @ t
            j = int(np.argmax(fs))
            s = float(fs[j])
            dur = st[vid]["duration"] or 0
            at = dur * (j + 0.5) / len(f) if dur else None
        else:
            s, j, at = float(E[i] @ t), None, None
        scored.append((s, vid, j, at))
    scored.sort(reverse=True)
    return [{"id": vid, "score": round(s, 3), "frame": j, "at": at, "title": st[vid]["title"], "rating": st[vid]["rating"],
             "local": bool(st[vid]["file_path"])} for s, vid, j, at in scored[:k]]


def duplicates():
    """Same footage, any quality: ≥9 of 12 frames match the frame at the same point in the other video
    (image-model cosine ≥ 0.90, ±1 frame) and the lengths agree within 3 %.
    Calibrated: a 240p re-encode scores 12/12 (min 0.92); the closest different videos score 3/12.
    (A plain frame hash was too loose: static POV videos with the same framing looked identical.)"""
    ids, _, frames = _all()
    info = {r["id"]: dict(r) for r in db.q("SELECT id, duration, size, title, rating, favorite, height FROM videos WHERE file_path IS NOT NULL")}
    cand = [v for v in ids if v in info and v in frames and len(frames[v]) == FRAMES and info[v]["duration"]]
    cand.sort(key=lambda v: info[v]["duration"])
    out = []
    for i, a in enumerate(cand):
        da = info[a]["duration"]
        for b in cand[i + 1:]:
            db_ = info[b]["duration"]
            if db_ > da * 1.03:
                break
            S = frames[a] @ frames[b].T
            hits = sum(1 for k in range(FRAMES) if S[k, max(0, k - 1):k + 2].max() >= 0.90)
            if hits >= 9:
                out.append({"a": a, "b": b, "frames": hits, "kind": "same",
                            "a_info": {k: info[a][k] for k in ("title", "rating", "favorite", "height", "size", "duration")},
                            "b_info": {k: info[b][k] for k in ("title", "rating", "favorite", "height", "size", "duration")}})
    return sorted(out, key=lambda d: -d["frames"])
