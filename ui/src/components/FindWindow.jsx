import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icons";
import Thumb from "./Thumb";
import { api, fmt } from "../api";

const hl = (s) => s.split(/(\[\[.*?\]\])/g).map((p, i) => (p.startsWith("[[") ? <mark key={i}>{p.slice(2, -2)}</mark> : p));

/** Search inside what's said (transcripts) and what's shown (frames). Click a result to play that moment. */
const EXAMPLES = ["5 star chastity downloaded", "unrated links that match my taste", "long gangbang under 60 min", "favourites not watched", "looks like red lingerie on a bed", "where she says stay locked", "added this week"];

export default function FindWindow({ app, initial = "ask", initialQ = "", onClose }) {
  const [mode, setMode] = useState(initial);
  const [q, setQ] = useState(initialQ);
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const box = useRef(null);
  const close = () => { setLeaving(true); setTimeout(onClose, 150); };
  useEffect(() => { box.current?.focus(); }, [mode]);
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });
  useEffect(() => {
    if (!q.trim()) { setRes(null); return; }
    setBusy(true);
    const t = setTimeout(() => {
      api.get(mode === "ask" ? `/api/ask?q=${encodeURIComponent(q)}` : `/api/${mode === "speech" ? "speech" : "visual"}/search?q=${encodeURIComponent(q)}`).then(setRes).catch((e) => { setRes([]); app.toast(e.message); }).finally(() => setBusy(false));
    }, mode === "speech" ? 250 : mode === "ask" ? 400 : 500);
    return () => clearTimeout(t);
  }, [q, mode]); // eslint-disable-line
  const open = (r) => {
    const v = app.byId[r.id];
    if (!v) return;
    const at = mode === "speech" ? r.start : r.at;
    if (mode === "ask") { app.openDetail(v.id, (res?.results || []).map((x) => x.id)); return; }
    if (v.local && at != null) app.play(v, Math.max(0, at - 2));
    else app.openDetail(v.id);
  };
  return (
    <>
      <div className={`scrim win-scrim on ${leaving ? "out" : ""}`} onClick={close} />
      <div className={`vwin findwin ${leaving ? "out" : ""}`} role="dialog">
        <div className="vwin-h" style={{ cursor: "default" }}>
          <div className="seg" style={{ marginLeft: 0 }}>
            <button className={mode === "ask" ? "on" : ""} onClick={() => { setMode("ask"); setRes(null); }}>Ask</button>
            <button className={mode === "speech" ? "on" : ""} onClick={() => { setMode("speech"); setRes(null); }}>What's said</button>
            <button className={mode === "visual" ? "on" : ""} onClick={() => { setMode("visual"); setRes(null); }}>What it looks like</button>
          </div>
          <div className="search fw-q"><Icon n="search" size={15} />
            <input ref={box} value={q} onChange={(e) => setQ(e.target.value)} placeholder={mode === "ask" ? "ask in plain words, e.g. “downloaded chastity 4 stars and up under 20 min”" : mode === "speech" ? "words spoken in the video, e.g. “stay locked”" : "describe a scene, e.g. “red lingerie on a bed”, “outdoors”, “office”"} />
            {busy && <span className="spin" />}
          </div>
          <button className="bicon" onClick={close} title="Close (Esc)"><Icon n="x" /></button>
        </div>
        <div className="fw-body">
          {mode === "ask" && res && !Array.isArray(res) ? (
            <div className="ask-res">
              <div className="ask-und">
                <span>Understood:</span>{res.understood.length ? res.understood.map((u, i) => <span key={i} className="chip">{u}</span>) : <i>nothing specific, showing everything</i>}
                <b>{res.count} video{res.count === 1 ? "" : "s"}</b>
                {res.count > 0 && <button className="btn ghost" onClick={() => { app.setAskList({ q, ids: res.results.map((x) => x.id) }); close(); }}>Show in Library</button>}
              </div>
              {res.note && <div className="pool-note warn" style={{ margin: "0 8px 8px" }}>{res.note}</div>}
              {!res.count ? <div className="sel-empty">Nothing matches all of that. Try fewer words{res.words?.length ? <>, or <a onClick={() => { setMode("visual"); setQ(res.words.join(" ")); }}>search “{res.words.join(" ")}” by look</a></> : null}.</div> : (
                <div className="fw-list">
                  {res.results.slice(0, 120).map((r) => {
                    const v = app.byId[r.id];
                    if (!v) return null;
                    return (
                      <div key={r.id} className="fw-row" onClick={() => open(r)}>
                        <div className="fw-thumb"><Thumb v={v} mini /></div>
                        <div className="fw-main">
                          <div className="fw-t"><b className="mono">{r.id}</b> {v.title}{v.rating ? <span className="fw-r">{"★".repeat(v.rating)}</span> : null}</div>
                          <div className="fw-snip">{v.local ? "File" : "Link"} · {fmt(v.duration)}{r.where?.length ? ` · found: ${r.where.join(", ")}` : ""}{r.snippet ? <> · “{hl(r.snippet)}”</> : null}</div>
                        </div>
                        <div className="fw-at">{r.m != null ? <span className={`match ${r.m >= 80 ? "hi" : r.m >= 60 ? "mid" : "lo"}`}>{r.m}%</span> : null}</div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : !res ? (
            <div className="al-empty">
              {mode === "ask" ? <><p>Ask in plain words. It understands stars, length, downloaded or link, favourites, watched, added when, categories, sites, your themes and words in titles, tags, notes and transcripts. It shows what it understood. Runs on this laptop; nothing is sent anywhere.</p><div className="ask-ex">{EXAMPLES.map((e) => <button key={e} className="chip" onClick={() => setQ(e)}>{e}</button>)}</div></>
              : mode === "speech"
                ? <p>Searches the transcripts made on this laptop ({app.jobs.speech?.done ?? 0} new this session; see Settings → AI viewer for totals). Click a result to play from that moment.</p>
                : <p>Matches your description against frames from every video (12 per download, the thumbnail for links), using a small model on this laptop. It's good at scenes, clothing, colours and settings, and rough at fine detail. Click to play from the best-matching frame.</p>}
            </div>
          ) : !res.length ? <div className="sel-empty">Nothing found.</div> : (
            <div className="fw-list">
              {res.map((r, i) => {
                const v = app.byId[r.id];
                if (!v) return null;
                const at = mode === "speech" ? r.start : r.at;
                return (
                  <div key={r.id + i} className="fw-row" onClick={() => open(r)}>
                    <div className="fw-thumb"><Thumb v={v} mini /></div>
                    <div className="fw-main">
                      <div className="fw-t"><b className="mono">{r.id}</b> {v.title}{v.rating ? <span className="fw-r">{"★".repeat(v.rating)}</span> : null}</div>
                      {mode === "speech" ? <div className="fw-snip">“{hl(r.snippet)}”</div> : <div className="fw-snip">{v.local ? (at != null ? "best frame" : "") : "link · thumbnail match"}</div>}
                    </div>
                    <div className="fw-at">{at != null && v.local ? <><Icon n="play" size={12} />{fmt(at)}</> : <Icon n="ext" size={13} />}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
