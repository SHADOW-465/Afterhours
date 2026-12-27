import { useEffect, useState } from "react";
import { Icon } from "./Icons";
import { api, fmt } from "../api";

const GB = (b) => (!b ? "?" : b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${Math.round(b / 1e6)} MB`);

/** Pick the quality (and so the file size) before downloading. */
export default function DownloadPicker({ v, app, onClose }) {
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState(null);
  const [pick, setPick] = useState(null);
  const [remember, setRemember] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const close = () => { setLeaving(true); setTimeout(onClose, 150); };

  useEffect(() => {
    api.post("/api/downloads/formats", { url: v.url, video_id: v.id }).then((r) => {
      setInfo(r);
      const want = r.default === "best" ? r.options[0] : r.options.find((o) => String(o.height) === r.default) || r.options.find((o) => o.height <= (+r.default || 1080)) || r.options[0];
      setPick(want?.height ?? null);
    }).catch((e) => setErr(e.message));
  }, [v.url]);
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } if (e.key === "Enter" && pick) go(); };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });

  const go = async (fallback) => {
    const o = info?.options.find((x) => x.height === pick);
    try {
      await api.post("/api/downloads", { url: v.url, video_id: v.id, title: v.title, fmt: fallback ? undefined : o?.fmt });
      if (remember && o) await api.put("/api/settings", { download_quality: String(o.height) });
      app.toast(fallback ? "Queued at your default quality" : `Queued · ${o.label} · about ${GB(o.size)}`);
      close();
    } catch (e) { app.toast(e.message); }
  };
  const max = Math.max(...(info?.options || []).map((o) => o.size || 0), 1);

  return (
    <>
      <div className={`scrim win-scrim on ${leaving ? "out" : ""}`} onClick={close} />
      <div className={`vwin dlpick ${leaving ? "out" : ""}`} role="dialog">
        <div className="vwin-h" style={{ cursor: "default" }}>
          <Icon n="dl" /><b className="clamp">Download · {v.title}</b>
          <button className="bicon" onClick={close} title="Close (Esc)"><Icon n="x" /></button>
        </div>
        <div className="dp-body">
          {err ? (
            <div className="dp-err">
              <p>{err}</p>
              <button className="btn primary" onClick={() => go(true)}>Download at my default quality anyway</button>
            </div>
          ) : !info ? (
            <div className="dp-load"><span className="spin" />Reading the sizes from the site…</div>
          ) : (
            <>
              <div className="dp-meta">{fmt(info.duration)} long · {GB(info.free)} free in your Afterhours folder{info.level && <> · pre-selected for <b>{info.level}</b></>}</div>
              <div className="dp-opts">
                {info.options.map((o) => (
                  <button key={o.height} className={`dp-opt ${pick === o.height ? "on" : ""} ${o.size && info.free && o.size > info.free ? "nofit" : ""}`} onClick={() => setPick(o.height)}>
                    <span className="dp-q">{o.label}</span>
                    <span className="dp-bar"><i style={{ width: `${Math.max(4, ((o.size || 0) / max) * 100)}%` }} /></span>
                    <span className="dp-s mono">{o.size ? `${o.exact ? "" : "~"}${GB(o.size)}` : "size unknown"}</span>
                  </button>
                ))}
              </div>
              <div className="dp-foot">
                <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Use this quality for bulk downloads too</label>
                <span style={{ flex: 1 }} />
                <button className="btn ghost" onClick={close}>Cancel</button>
                <button className="btn primary" disabled={!pick} onClick={() => go()}><Icon n="dl" />Download</button>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
