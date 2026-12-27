import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./Icons";
import EditText from "./EditText";
import { ask } from "./ui";
import { api, fmt } from "../api";

const t1 = (s) => { // 1:02:03.4 style, tenths only when it matters
  if (s == null || isNaN(s)) return "–";
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const sec = x.toFixed(1).padStart(4, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};
const GB = (b) => (!b ? "" : b < 1e6 ? "<1 MB" : b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);

/** Netflix-style clipping: watch, mark where the part starts (I) and ends (O), save it as its own file.
 *  The clip is a separate file, so deleting this video's file later keeps the clips. */
export default function Clipper({ app, v, then, onClose }) {
  const vid = useRef(null), track = useRef(null), stopAt = useRef(null);
  const [t, setT] = useState(0), [dur, setDur] = useState(v.duration || 0), [playing, setPlaying] = useState(false);
  const [a, setA] = useState(null), [b, setB] = useState(null), [name, setName] = useState("");
  const [list, setList] = useState([]), [w, setW] = useState(null), [err, setErr] = useState(""), [leaving, setLeaving] = useState(false);
  const close = useCallback(() => { setLeaving(true); setTimeout(onClose, 150); }, [onClose]);
  const load = useCallback(() => api.get(`/api/clips?video=${v.id}`).then((r) => setList(r.clips)), [v.id]);
  useEffect(() => { load(); api.get(`/api/watch/${v.id}`).then(setW).catch(() => {}); }, [load, v.id]);
  useEffect(() => { if (!list.some((c) => c.status === "queued" || c.status === "making")) return; const i = setInterval(load, 1200); return () => clearInterval(i); }, [list, load]);

  const seek = (s) => { const el = vid.current; if (!el) return; el.currentTime = Math.max(0, Math.min(dur || el.duration || 0, s)); setT(el.currentTime); };
  const toggle = () => { const el = vid.current; if (!el) return; stopAt.current = null; el.paused ? el.play() : el.pause(); };
  const setIn = (s = t) => { setA(s); if (b == null || b <= s + 0.5) setB(Math.min(dur, s + 30)); };
  const setOut = (s = t) => { setB(s); if (a == null || a >= s - 0.5) setA(Math.max(0, s - 30)); };
  const playSel = () => { if (a == null) return; seek(a); stopAt.current = b; vid.current.play(); };
  const save = async () => {
    if (a == null || b == null) { app.toast("Mark where it starts (I) and ends (O) first"); return; }
    try { await api.post("/api/clips", { video_id: v.id, start: a, end: b, name }); app.toast("Making the clip…"); setName(""); setA(null); setB(null); load(); }
    catch (e) { app.toast(e.message); }
  };

  // stop exactly at the end of the selection when previewing it
  useEffect(() => {
    let raf;
    const loop = () => { const el = vid.current; if (el) { setT(el.currentTime); if (stopAt.current != null && el.currentTime >= stopAt.current) { el.pause(); stopAt.current = null; } } raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const k = (e) => {
      if (document.querySelector(".dlg")) return;
      const typing = /INPUT|TEXTAREA/.test(document.activeElement?.tagName);
      if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); typing ? document.activeElement.blur() : close(); return; }
      if (typing) { if (e.key === "Enter" && document.activeElement.classList.contains("clp-name")) { e.preventDefault(); save(); } return; }
      const step = e.shiftKey ? 1 : 5, fine = 0.1;
      const map = {
        " ": toggle, ArrowLeft: () => seek(t - step), ArrowRight: () => seek(t + step), ",": () => seek(t - fine), ".": () => seek(t + fine),
        i: () => setIn(), I: () => setIn(), o: () => setOut(), O: () => setOut(), p: playSel, P: playSel, Enter: save,
      };
      if (map[e.key]) { e.preventDefault(); e.stopPropagation(); map[e.key](); }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });

  // timeline: click/drag to scrub; drag the two handles to change the part
  const pos = (e) => { const r = track.current.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (dur || 0); };
  const drag = (what) => (e) => {
    e.preventDefault(); e.stopPropagation();
    const mv = (ev) => { const s = pos(ev); if (what === "a") setA(Math.min(s, (b ?? dur) - 1)); else if (what === "b") setB(Math.max(s, (a ?? 0) + 1)); else seek(s); if (what !== "seek") seek(s); };
    mv(e);
    const up = () => { window.removeEventListener("mousemove", mv); window.removeEventListener("mouseup", up); };
    window.addEventListener("mousemove", mv); window.addEventListener("mouseup", up);
  };
  const pct = (s) => `${((s || 0) / (dur || 1)) * 100}%`;
  const len = a != null && b != null ? b - a : 0;
  const delFile = async () => {
    if (!(await ask.confirm(`Delete ${v.id}'s file now?`, { note: `${list.length ? `Your ${list.length} clip${list.length > 1 ? "s stay" : " stays"}. ` : ""}The link, rating and notes stay. The file goes to the Recycle Bin.`, danger: true, ok: "Delete file" }))) return;
    const r = await api.post("/api/storage/delete-files", { ids: [v.id] });
    app.toast(r.deleted.length ? `${v.id} is a link now · freed ${GB(r.freed)}` : "Couldn't delete it (favourite?)"); app.loadVideos(); app.loadStats?.(); close();
  };

  return (
    <>
      <div className={`scrim win-scrim on ${leaving ? "out" : ""}`} onClick={close} />
      <div className={`vwin clipper ${leaving ? "out" : ""}`} role="dialog">
        <div className="vwin-h" style={{ cursor: "default" }}>
          <Icon n="cut" /><b>Clip</b><span className="vwin-sub" title={v.title}>{v.id} · {v.title}</span>
          <button className="bicon" onClick={close} title="Close (Esc)"><Icon n="x" /></button>
        </div>
        <div className="clp-body">
          <div className="clp-main">
            <div className="clp-video" onClick={toggle}>
              <video ref={vid} src={`/api/videos/${v.id}/stream`} preload="auto"
                onLoadedMetadata={(e) => setDur(e.target.duration || v.duration || 0)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
                onError={() => setErr("This file can't play inside the app. Use Play in VLC to find the times, then type them below.")} />
              {err && <div className="clp-err">{err}</div>}
            </div>
            <div className="clp-tl" ref={track} onMouseDown={drag("seek")}>
              <div className="clp-rail" />
              {(w?.replayed || []).map((r, i) => <i key={i} className="clp-rep" style={{ left: pct(r.start), width: pct(r.end - r.start) }} />)}
              {list.map((c) => <i key={c.id} className="clp-old" style={{ left: pct(c.start), width: pct(c.end - c.start) }} />)}
              {a != null && b != null && <div className="clp-sel" style={{ left: pct(a), width: pct(b - a) }}>
                <span className="clp-h l" onMouseDown={drag("a")} title="Drag to change where it starts" />
                <span className="clp-h r" onMouseDown={drag("b")} title="Drag to change where it ends" />
              </div>}
              <div className="clp-head" style={{ left: pct(t) }} />
            </div>
            <div className="clp-ctl">
              <button className="bicon big" onClick={toggle} title="Play / pause (Space)"><Icon n={playing ? "pause" : "play"} /></button>
              <button className="btn ghost" onClick={() => seek(t - 5)} title="Back 5 s (←, Shift ← = 1 s)">−5s</button>
              <button className="btn ghost" onClick={() => seek(t + 5)} title="Forward 5 s (→, Shift → = 1 s)">+5s</button>
              <span className="mono clp-time">{t1(t)} / {fmt(dur)}</span>
              <span className="clp-sp" />
              <button className="btn" onClick={() => setIn()} title="The clip starts here (I)">⟦ Start here <kbd>I</kbd></button>
              <button className="btn" onClick={() => setOut()} title="The clip ends here (O)">End here <kbd>O</kbd> ⟧</button>
            </div>
            <div className="clp-save">
              <div className="clp-range">
                <label>From <EditText className="mono clp-tin" value={a == null ? "" : t1(a)} placeholder="0:00" onSave={(x) => { const s = parse(x); if (s != null) { setIn(s); seek(s); } }} /></label>
                <label>to <EditText className="mono clp-tin" value={b == null ? "" : t1(b)} placeholder="0:00" onSave={(x) => { const s = parse(x); if (s != null) setOut(s); }} /></label>
                <span className="mono">{len ? `${fmt(len)} long` : "Mark a part with I and O, or drag on the bar"}</span>
              </div>
              <button className="btn ghost" disabled={a == null} onClick={playSel} title="Watch just this part (P)"><Icon n="play" />Watch part <kbd>P</kbd></button>
              <input className="set-in clp-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={`Name (Clip ${list.length + 1})`} />
              <button className="btn primary" disabled={a == null} onClick={save}><Icon n="cut" />Save clip</button>
            </div>
            {w?.replayed?.length > 0 && <div className="clp-sugg">Parts you replayed in VLC: {w.replayed.map((r, i) => <button key={i} className="chip" onClick={() => { setA(r.start); setB(r.end); seek(r.start); }}>{fmt(r.start)}–{fmt(r.end)} ×{r.times}</button>)}</div>}
            <p className="hint-s">Space play · ← → 5 s · Shift ← → 1 s · , . tiny steps · I start · O end · P watch the part · Enter save. Clips are exact cuts saved in your Afterhours folder → Clips, and they stay when you delete this video's file.</p>
          </div>
          <div className="clp-side">
            <div className="dsec" style={{ marginTop: 0 }}>Clips from this video ({list.length})</div>
            {!list.length && <p className="sa-none">None yet.</p>}
            {list.map((c) => (
              <div key={c.id} className="clp-item">
                <div className="clp-thumb" onClick={() => { setA(c.start); setB(c.end); seek(c.start); stopAt.current = c.end; vid.current?.play(); }} title="Watch it here">
                  {c.thumb ? <img src={`${c.thumb}?${c.size || 0}`} alt="" /> : <span className="spin" />}
                  <b className="mono">{fmt(c.length)}</b>
                </div>
                <div className="clp-meta">
                  <EditText className="clp-iname" value={c.name} onSave={async (n) => { await api.patch(`/api/clips/${c.id}`, { name: n }); load(); }} />
                  <span className="mono">{t1(c.start)} – {t1(c.end)}</span>
                  <span className={`clp-st ${c.status}`}>{c.status === "ok" ? GB(c.size) : c.status === "making" ? `Making… ${Math.round((c.progress || 0) * 100)}%` : c.status === "queued" ? "Waiting…" : <>Failed <button className="linkish" onClick={async () => { await api.post(`/api/clips/${c.id}/retry`); load(); }}>retry</button></>}</span>
                </div>
                <button className="bicon" title="Delete this clip (Recycle Bin)" onClick={async () => { if (await ask.confirm(`Delete “${c.name}”?`, { danger: true, ok: "Delete clip", note: "The clip file goes to the Recycle Bin." })) { await api.del(`/api/clips/${c.id}`); load(); } }}><Icon n="x" size={14} /></button>
              </div>
            ))}
            {then === "delete" && !v.favorite && <div className="clp-then">
              <p className="hint-s">Done clipping? Delete the full video and keep just its link{list.length ? " and your clips" : ""}.</p>
              <button className="btn bad" onClick={delFile}><Icon n="trash" />Delete the file{v.size ? ` · ${GB(v.size)}` : ""}</button>
            </div>}
          </div>
        </div>
      </div>
    </>
  );
}

function parse(s) { // "1:02:03.5" | "12:30" | "95"
  if (!s || !s.trim()) return null;
  const p = s.trim().split(":").map(Number);
  if (p.some(isNaN)) return null;
  return p.reduce((acc, x) => acc * 60 + x, 0);
}
