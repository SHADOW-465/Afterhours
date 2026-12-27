import { useEffect, useMemo, useState } from "react";
import { Icon } from "./Icons";
import { api, fmt } from "../api";
import { ask } from "./ui";

const GB = (b) => (!b ? "0" : b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);
const HUES = ["var(--accent)", "#e07a9b", "#f2c14e", "#7aa7ff", "#5fd38d", "#c792ea", "#ff8a65", "#4dd0e1", "#a1887f", "#90a4ae"];

function Bars({ groups, total }) {
  return (
    <>
      <div className="sa-stack">{groups.map((g, i) => <i key={g.name} style={{ width: `${(g.bytes / total) * 100}%`, background: HUES[i % HUES.length] }} title={`${g.name} · ${GB(g.bytes)}`} />)}</div>
      <div className="sa-legend">
        {groups.map((g, i) => (
          <div key={g.name}><span className="sw" style={{ background: HUES[i % HUES.length] }} /><span className="n">{g.name}</span><span className="mono">{g.count}</span><b className="mono">{GB(g.bytes)}</b></div>
        ))}
      </div>
    </>
  );
}

/** Where the space goes, and what could be freed. Favourites are never suggested for deletion. */
export default function StorageAnalyser({ app, onClose }) {
  const [a, setA] = useState(null);
  const [by, setBy] = useState("by_category");
  const [tab, setTab] = useState("free");
  const [sel, setSel] = useState(new Set());
  const [leaving, setLeaving] = useState(false);
  const close = () => { setLeaving(true); setTimeout(onClose, 150); };
  const load = () => api.get("/api/storage/analyse").then(setA);
  useEffect(() => { load(); }, []);
  useEffect(() => { const t = setInterval(() => { if (!document.querySelector(".clipper")) load(); }, 8000); return () => clearInterval(t); }, []); // clip counts / deletions from the clip window
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape" && !document.querySelector(".dlg,.clipper")) { e.stopPropagation(); close(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });
  const all = useMemo(() => (a ? Object.fromEntries([...a.biggest, ...a.suggestions.flatMap((s) => s.items)].map((i) => [i.id, i])) : {}), [a]);
  const selBytes = [...sel].reduce((n, id) => n + (all[id]?.size || 0), 0);
  const toggle = (id) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const del = async () => {
    if (!(await ask.confirm(`Delete ${sel.size} video file${sel.size > 1 ? "s" : ""} and free ${GB(selBytes)}?`, { note: "Files go to the Recycle Bin. Each video stays in your library with its rating, note and link, so you can download it again any time.", danger: true, ok: "Delete files" }))) return;
    const r = await api.post("/api/storage/delete-files", { ids: [...sel] });
    app.toast(`Freed ${GB(r.freed)} · ${r.deleted.length} files in the Recycle Bin`);
    setSel(new Set()); load(); app.loadVideos();
  };

  const item = (i, extra, key, clip) => ( // plain function: see Detail.jsx
    <div key={key} className={`sa-row ${sel.has(i.id) ? "on" : ""} ${i.favorite ? "fav" : ""}`} onClick={() => !i.favorite && toggle(i.id)}>
      <input type="checkbox" readOnly checked={sel.has(i.id)} disabled={!!i.favorite} />
      <b className="mono">{i.id}</b>
      <span className="t" title={i.title}>{i.favorite ? "♥ " : ""}{i.title}</span>
      <span className="m">{extra || <>{i.rating ? `${i.rating}★` : "unrated"} · {i.height ? `${i.height}p` : "—"} · {fmt(i.duration)}{i.mb_per_min ? ` · ${i.mb_per_min} MB/min` : ""}</>}</span>
      <b className="mono sz">{GB(i.size)}</b>
      {!clip && <span />}
      {clip && <button className={`bicon ${i.clips ? "on" : ""}`} title={i.clips ? `${i.clips} clip${i.clips > 1 ? "s" : ""} saved · clip more` : "Clip the parts you want first"} onClick={(e) => { e.stopPropagation(); const v = app.byId[i.id] || i; app.clip({ ...v, local: true }, "delete"); }}><Icon n="cut" />{i.clips ? <small className="mono">{i.clips}</small> : null}</button>}
      <button className="bicon" title="Open" onClick={(e) => { e.stopPropagation(); app.openDetail(i.id); }}><Icon n="ext" /></button>
    </div>
  );

  return (
    <>
      <div className={`scrim win-scrim on ${leaving ? "out" : ""}`} onClick={close} />
      <div className={`vwin analyser ${leaving ? "out" : ""}`} role="dialog">
        <div className="vwin-h" style={{ cursor: "default" }}>
          <Icon n="disk" /><b>Storage analyser</b>
          <span className="vwin-sub">{a ? `${a.count} video files · ${GB(a.total)}` : "Measuring…"}</span>
          <button className="bicon" onClick={close} title="Close (Esc)"><Icon n="x" /></button>
        </div>
        {!a ? <div className="dp-load"><span className="spin" />Measuring every file…</div> : (
          <div className="sa-body">
            <div className="sa-left">
              <div className="dsec" style={{ marginTop: 0 }}>Drives</div>
              {Object.entries(a.drives).map(([d, x]) => (
                <div key={d} className="sa-drive">
                  <div className="st-row"><b>{d}</b><span>{GB(x.free)} free of {GB(x.total)}</span></div>
                  <div className={`sa-dbar ${x.free / x.total < 0.1 ? "low" : ""}`}>
                    <i className="other" style={{ width: `${((x.used - x.videos) / x.total) * 100}%` }} />
                    <i className="vids" style={{ width: `${(x.videos / x.total) * 100}%` }} />
                  </div>
                  <small><span className="sw" style={{ background: "var(--accent)" }} /> your videos {GB(x.videos)} <span className="sw" style={{ background: "var(--raise2)", marginLeft: 10 }} /> everything else</small>
                </div>
              ))}
              <div className="dsec">Your videos by</div>
              <div className="seg sa-seg">
                {[["by_category", "Category"], ["by_rating", "Rating"], ["by_quality", "Quality"]].map(([k, l]) => <button key={k} className={by === k ? "on" : ""} onClick={() => setBy(k)}>{l}</button>)}
              </div>
              <Bars groups={a[by]} total={a.total} />
            </div>
            <div className="sa-right">
              <div className="seg sa-seg">
                <button className={tab === "free" ? "on" : ""} onClick={() => setTab("free")}>Could free {GB(a.suggestions.reduce((n, s) => n + s.bytes, 0))}</button>
                <button className={tab === "big" ? "on" : ""} onClick={() => setTab("big")}>Biggest files</button>
              </div>
              <div className="sa-list">
                {tab === "big" ? a.biggest.map((i) => item(i, null, i.id)) : a.suggestions.map((s) => (
                  <div key={s.key} className="sa-group">
                    <div className="sa-gh">
                      <b>{s.title}</b><span className="mono">{s.items.length} · {GB(s.bytes)}</span>
                      {s.items.length > 0 && <button className="btn ghost" onClick={() => setSel((x) => new Set([...x, ...s.items.map((i) => i.id)]))}>Select all</button>}
                    </div>
                    <p className="hint-s">{s.note}</p>
                    {s.items.length ? s.items.map((i) => item(i, s.key === "todelete" ? `${i.rating ? `${i.rating}★` : "unrated"} · ${i.why}${i.clips ? ` · ${i.clips} clip${i.clips > 1 ? "s" : ""}` : ""}` : i.why ? `${i.why} as ${i.other}` : null, s.key + i.id, s.clip)) : <p className="sa-none">Nothing here.</p>}
                  </div>
                ))}
                <p className="hint-s">Favourites (♥) are never suggested and can't be deleted from here.</p>
              </div>
              <div className={`sa-foot ${sel.size ? "on" : ""}`}>
                <span>{sel.size} selected · <b>{GB(selBytes)}</b></span>
                <button className="btn ghost" onClick={() => setSel(new Set())}>Clear</button>
                <button className="btn" disabled={!sel.size} onClick={async () => { const r = await api.post("/api/storage/shrink", { ids: [...sel] }); app.toast(`Smaller copies: ${r.redownload.length} re-downloading, ${r.reencode.length} re-encoding`); setSel(new Set()); }} title="Re-download at the keep level's quality (or re-encode if the link is dead); the big file is removed after">Shrink</button>
        <button className="btn bad" disabled={!sel.size} onClick={del}><Icon n="trash" />Delete files, keep entries</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
