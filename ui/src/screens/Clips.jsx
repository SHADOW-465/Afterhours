import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icons";
import EditText from "../components/EditText";
import { Select, ask } from "../components/ui";
import { api, fmt } from "../api";

const GB = (b) => (!b ? "" : b < 1e6 ? "<1 MB" : b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);
const SORTS = [{ value: "new", label: "Newest first" }, { value: "video", label: "By video" }, { value: "long", label: "Longest" }, { value: "short", label: "Shortest" }, { value: "rating", label: "Video's rating" }];

/** Every clip you saved: the parts you wanted to keep from videos that are links now (or still files). */
export default function Clips({ app }) {
  const [d, setD] = useState(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState(() => localStorage.getItem("ah-clips-sort") || "new");
  const [playing, setPlaying] = useState(null);
  const load = useCallback(() => api.get("/api/clips").then(setD), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { localStorage.setItem("ah-clips-sort", sort); }, [sort]);
  useEffect(() => { if (!d?.clips?.some((c) => c.status === "queued" || c.status === "making")) return; const i = setInterval(load, 1500); return () => clearInterval(i); }, [d, load]);
  const list = useMemo(() => {
    const xs = (d?.clips || []).filter((c) => !q || `${c.name} ${c.video_title} ${c.video_id}`.toLowerCase().includes(q.toLowerCase()));
    const by = { new: (a, b) => b.id - a.id, video: (a, b) => a.video_id.localeCompare(b.video_id) || a.start - b.start, long: (a, b) => b.length - a.length, short: (a, b) => a.length - b.length, rating: (a, b) => (b.video_rating || 0) - (a.video_rating || 0) || b.id - a.id };
    return [...xs].sort(by[sort]);
  }, [d, q, sort]);
  const total = (d?.clips || []).reduce((n, c) => n + (c.size || 0), 0);
  return (
    <section className="screen on clips-screen">
      <div className="top">
        <div><h1>Clips</h1><div className="sub">{d ? `${d.clips.length} clip${d.clips.length === 1 ? "" : "s"} · ${GB(total) || "0 MB"} · the parts you kept. Make one with ✂ in any downloaded video's window.` : "Loading…"}</div></div>
        <div className="search"><Icon n="search" size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clips…" /></div>
      </div>
      <div className="lib-tools">
        <Select variant="filter" value={sort} onChange={setSort} render={(o) => <>Sort: <b>{o?.label}</b></>} options={SORTS} />
        <span className="clp-sp" />
        {app.stats?.to_delete > 0 && <button className="btn ghost" onClick={() => app.openAnalyser("todelete")}><Icon n="trash" />To delete · {app.stats.to_delete} · {GB(app.stats.to_delete_bytes)}</button>}
      </div>
      {d && !d.clips.length && <div className="empty"><Icon n="cut" size={28} /><p>No clips yet. Open a downloaded video, press <b>✂ Clip</b>, mark where the part starts (I) and ends (O), and save it. Clips stay when you delete the full video.</p></div>}
      <div className="clp-grid">
        {list.map((c) => (
          <div key={c.id} className="clp-card">
            <div className="clp-cthumb" onClick={() => c.status === "ok" && setPlaying(c)}>
              {c.thumb ? <img src={`${c.thumb}?${c.size || 0}`} alt="" /> : <div className="clp-wait">{c.status === "error" ? "Failed" : c.status === "making" ? `Making… ${Math.round((c.progress || 0) * 100)}%` : "Waiting…"}</div>}
              <b className="mono dur">{fmt(c.length)}</b>
              {c.status === "ok" && <span className="clp-play"><Icon n="play" size={26} /></span>}
            </div>
            <div className="clp-cbody">
              <EditText className="clp-iname" value={c.name} onSave={async (n) => { await api.patch(`/api/clips/${c.id}`, { name: n }); load(); }} />
              <a className="clp-src" title={c.video_title} onClick={() => app.openDetail(c.video_id)}>{c.video_id} · {c.video_title}</a>
              <div className="clp-cfoot">
                <span className="mono">{fmt(c.start)}–{fmt(c.end)}{c.video_rating ? ` · ${c.video_rating}★` : ""}{c.video_local ? "" : " · video is a link"}</span>
                <span className="clp-sp" />
                {c.status === "error" && <button className="btn ghost" onClick={async () => { await api.post(`/api/clips/${c.id}/retry`); load(); }} title={c.error}>Retry</button>}
                {c.status === "ok" && <button className="bicon" title="Play in VLC" onClick={() => api.post(`/api/clips/${c.id}/play`)}><Icon n="ext" size={15} /></button>}
                {c.status === "ok" && <button className="bicon" title="Show the file in Explorer" onClick={() => api.post(`/api/clips/${c.id}/reveal`)}><Icon n="folder" size={15} /></button>}
                <button className="bicon" title="Delete this clip (Recycle Bin)" onClick={async () => { if (await ask.confirm(`Delete “${c.name}”?`, { danger: true, ok: "Delete clip", note: "The clip file goes to the Recycle Bin." })) { await api.del(`/api/clips/${c.id}`); load(); app.loadStats?.(); } }}><Icon n="x" size={15} /></button>
              </div>
            </div>
          </div>
        ))}
      </div>
      {playing && <ClipPlayer c={playing} list={list.filter((x) => x.status === "ok")} onPick={setPlaying} onClose={() => setPlaying(null)} />}
    </section>
  );
}

/** Small in-app player for a clip. Space play/pause · ← → 5 s · N/B next/previous clip · Esc close. */
function ClipPlayer({ c, list, onPick, onClose }) {
  const vid = useRef(null);
  const [t, setT] = useState(0), [dur, setDur] = useState(c.length), [playing, setPlaying] = useState(true);
  const i = list.findIndex((x) => x.id === c.id);
  useEffect(() => {
    const k = (e) => {
      if (document.querySelector(".dlg")) return;
      const el = vid.current;
      const map = { Escape: onClose, " ": () => (el.paused ? el.play() : el.pause()), ArrowLeft: () => { el.currentTime -= 5; }, ArrowRight: () => { el.currentTime += 5; },
        n: () => list[i + 1] && onPick(list[i + 1]), b: () => i > 0 && onPick(list[i - 1]) };
      if (map[e.key]) { e.preventDefault(); e.stopPropagation(); map[e.key](); }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });
  return (
    <>
      <div className="scrim win-scrim on" onClick={onClose} />
      <div className="vwin clipplay" role="dialog">
        <div className="vwin-h" style={{ cursor: "default" }}>
          <Icon n="cut" /><b>{c.name}</b><span className="vwin-sub">{c.video_id} · {c.video_title}</span>
          <button className="bicon" disabled={i <= 0} onClick={() => onPick(list[i - 1])} title="Previous clip (B)"><Icon n="back" /></button>
          <button className="bicon" disabled={i >= list.length - 1} onClick={() => onPick(list[i + 1])} title="Next clip (N)"><Icon n="fwd" /></button>
          <button className="bicon" onClick={onClose} title="Close (Esc)"><Icon n="x" /></button>
        </div>
        <div className="clp-video" onClick={() => (vid.current.paused ? vid.current.play() : vid.current.pause())}>
          <video ref={vid} key={c.id} src={`/api/clips/${c.id}/stream`} autoPlay onTimeUpdate={(e) => setT(e.target.currentTime)}
            onLoadedMetadata={(e) => setDur(e.target.duration)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => list[i + 1] && onPick(list[i + 1])} />
        </div>
        <div className="clp-ctl">
          <button className="bicon big" onClick={() => (vid.current.paused ? vid.current.play() : vid.current.pause())}><Icon n={playing ? "pause" : "play"} /></button>
          <div className="clp-tl small" onMouseDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); vid.current.currentTime = ((e.clientX - r.left) / r.width) * dur; }}>
            <div className="clp-rail" /><div className="clp-fill" style={{ width: `${(t / (dur || 1)) * 100}%` }} />
          </div>
          <span className="mono clp-time">{fmt(t)} / {fmt(dur)}</span>
        </div>
      </div>
    </>
  );
}
