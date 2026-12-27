import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./Icons";
import { api, fmt } from "../api";
import { Select, ask } from "./ui";
import EditText from "./EditText";

const SCOPES = [
  { value: "manual", label: "Only the ones I pick" },
  { value: "speechy", label: "Speech-heavy ones (JOI, story, talk…)" },
  { value: "rated", label: "Speech-heavy + rated 3★ and up + favourites" },
  { value: "all", label: "Every download" },
];
const ORDERS = [
  { value: "speechy", label: "Speech-heavy first, then shortest" },
  { value: "short", label: "Shortest first" },
  { value: "long", label: "Longest first" },
  { value: "new", label: "Newest downloads first" },
  { value: "rated", label: "Favourites and highest rated first" },
];
const GROUP = { pick: ["your pick", "Put here by you"], auto: ["auto", "Placed by the rules below"], last: ["last", "You sent it to the end"] };

/** Transcripts manager: what gets transcribed, in what order, and what never does. */
export default function TranscriptQueue({ app }) {
  const [d, setD] = useState(null);
  const [tab, setTab] = useState(() => localStorage.getItem("ah-tq-tab") || "queue");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(new Set());
  const [subs, setSubs] = useState("1");
  const drag = useRef(null);
  const [over, setOver] = useState(null);
  const load = () => { if (!drag.current) api.get("/api/speech/queue").then(setD).catch(() => {}); };
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, []);
  useEffect(() => { api.get("/api/settings").then((s) => setSubs(s.subs_in_vlc === "0" ? "0" : "1")); }, []);
  useEffect(() => { localStorage.setItem("ah-tq-tab", tab); setSel(new Set()); }, [tab]);
  const lists = d ? { queue: d.queue, left_out: d.left_out, never: d.never, done: d.done, failed: d.failed } : {};
  const rows = useMemo(() => (lists[tab] || []).filter((r) => !q || `${r.id} ${r.title}`.toLowerCase().includes(q.toLowerCase())), [d, tab, q]); // eslint-disable-line
  if (!d || !d.queue) return <div className="panel"><h3>Transcripts</h3><p className="hint">{d ? "Couldn't read the queue. Restart Afterhours." : "Loading…"}</p></div>;
  const s = d.settings, live = d.state;
  const put = async (b) => { await api.put("/api/speech", b); load(); };
  const act = async (action, ids, msg) => {
    if (!ids.length) return;
    await api.post("/api/speech/queue/act", { action, ids });
    setSel(new Set()); load();
    if (msg) app.toast(msg.replace("N", ids.length));
  };
  const toggle = (id) => setSel((x) => { const n = new Set(x); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const picked = [...sel];
  const onDrop = (toIdx) => {
    const id = drag.current; drag.current = null; setOver(null);
    if (!id) return;
    const ids = d.queue.map((r) => r.id).filter((x) => x !== id);
    ids.splice(toIdx, 0, id);
    // Everything down to where you dropped it becomes "your picks", in exactly this order.
    setD({ ...d, queue: ids.map((x) => d.queue.find((r) => r.id === x)) });
    act("order", ids.slice(0, toIdx + 1));
  };
  const open = (id) => app.byId[id] && app.openDetail(id);
  const title = (r) => <span className="tq-t" onClick={() => open(r.id)} title="Open the video"><span className="mono">{r.id}</span>{r.title}</span>;
  const TABS = [["queue", "Queue", d.queue.length], ["left_out", "Not in queue", d.left_out.length], ["never", "Never", d.never.length], ["done", "Done", d.done.length], ["failed", "Failed", d.failed.length]];

  return (
    <div className="tq">
      <div className="panel">
        <h3>Transcripts</h3>
        <p className="hint">Whisper writes down what's said in your downloaded videos, on this laptop, one at a time at low priority. Search, the transcript panel and VLC subtitles use it.</p>
        <div className="tq-now">
          {live.current ? (<>
            <div className="tq-now-t"><span className="spin" /><span>Now: <b className="mono">{live.current}</b> {live.current_title}</span><b>{Math.round((live.progress || 0) * 100)}%</b></div>
            <div className="bar"><i style={{ width: `${(live.progress || 0) * 100}%` }} /></div>
          </>) : <div className="tq-now-t"><span>{live.paused ? "Paused." : !s.enabled ? "Turned off." : d.queue.length ? "Starting the next one…" : "Nothing waiting."}</span></div>}
          <div className="tq-now-a">
            <button className="btn" onClick={() => put({ paused: !live.paused })}>{live.paused ? "Resume" : "Pause"}</button>
            {live.current && <button className="btn ghost" title="Stop this one and never transcribe it" onClick={() => act("skip", [live.current], "Skipped · won't be transcribed")}>Skip this one</button>}
            {live.current && <button className="btn ghost" title="Stop this one and do it after everything else" onClick={() => act("bottom", [live.current], "Stopped · it will be done last")}>Do it last</button>}
          </div>
        </div>
      </div>

      <div className="panel">
        <h3>Rules for the automatic part</h3>
        <p className="hint">Your picks always go first, in your order. These rules fill the rest of the queue.</p>
        <div className="set-row"><div><b>Transcribe automatically</b><p>Off = nothing runs, not even your picks.</p></div>
          <Select value={s.enabled ? "1" : "0"} onChange={(x) => put({ enabled: x === "1" })} options={[{ value: "1", label: "On" }, { value: "0", label: "Off" }]} /></div>
        <div className="set-row"><div><b>Which videos</b><p>“Only the ones I pick” never adds anything by itself.</p></div>
          <Select value={s.scope} onChange={(x) => put({ scope: x })} options={SCOPES} /></div>
        <div className="set-row"><div><b>Order</b><p>For the automatic part of the queue.</p></div>
          <Select value={s.order} onChange={(x) => put({ order: x })} options={ORDERS} /></div>
        <div className="set-row"><div><b>Length limits (minutes)</b><p>Leave a box empty for no limit. Your picks ignore these.</p></div>
          <div className="tq-len">
            <EditText type="number" min="0" placeholder="shortest" value={s.min_len ? String(s.min_len) : ""} onSave={(x) => put({ min_len: +x || 0 })} />
            <span>to</span>
            <EditText type="number" min="0" placeholder="longest" value={s.max_len ? String(s.max_len) : ""} onSave={(x) => put({ max_len: +x || 0 })} />
          </div></div>
        <div className="set-row"><div><b>Model</b><p>base.en is on this laptop (about 5× real time). small.en is more accurate, ~3× slower, a one-time 480 MB download.</p></div>
          <Select value={s.model} onChange={(x) => put({ model: x })} options={[{ value: "base.en", label: "base.en (fast, English)" }, { value: "small.en", label: "small.en (better, slower)" }, { value: "base", label: "base (other languages)" }]} /></div>
        <div className="set-row"><div><b>CPU threads</b><p>More is faster but leaves less for you.</p></div>
          <Select value={String(s.threads)} onChange={(x) => put({ threads: +x })} options={[{ value: "2", label: "2 (quiet)" }, { value: "3", label: "3 (balanced)" }, { value: "4", label: "4 (fastest)" }]} /></div>
        <div className="set-row"><div><b>Subtitles in VLC</b><p>Play in VLC shows the transcript as subtitles (V in VLC hides them).</p></div>
          <Select value={subs} onChange={async (x) => { setSubs(x); await api.put("/api/settings", { subs_in_vlc: x }); }} options={[{ value: "1", label: "On" }, { value: "0", label: "Off" }]} /></div>
      </div>

      <div className="panel">
        <div className="tq-tabs">
          <div className="seg">{TABS.map(([k, l, n]) => <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l} <span className="mono">{n}</span></button>)}</div>
          <div className="search"><Icon n="search" size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a video…" /></div>
        </div>
        <p className="hint-s tq-help">{{
          queue: "The real order. Drag ⋮⋮ to move a video, or use ⤒ (first) and ⤓ (last). ✕ = never transcribe it.",
          left_out: "Downloaded videos the rules leave out. Add any of them by hand.",
          never: "You said never. Undo puts it back under the rules.",
          done: "Finished. Redo makes a fresh transcript (your edits are replaced). Delete removes it and won't redo it.",
          failed: "Couldn't be transcribed. Retry puts it back in the queue.",
        }[tab]}</p>
        {picked.length > 0 && (
          <div className="tq-bulk">
            <b>{picked.length} selected</b>
            {(tab === "queue" || tab === "left_out") && <>
              <button className="btn" onClick={() => act("top", picked, "N moved to the front")}><Icon n="top" />First</button>
              <button className="btn" onClick={() => act("bottom", picked, "N moved to the end")}><Icon n="bottom" />Last</button>
              <button className="btn" onClick={() => act("skip", picked, "N set to never")}><Icon n="x" />Never</button>
              {tab === "queue" && <button className="btn ghost" onClick={() => act("auto", picked, "N back to the automatic order")}>Automatic order</button>}
            </>}
            {tab === "never" && <button className="btn" onClick={() => act("unskip", picked, "N back under the rules")}>Undo never</button>}
            {tab === "failed" && <button className="btn" onClick={() => act("retry", picked, "N will be tried again")}>Retry</button>}
            {tab === "done" && <button className="btn" onClick={async () => { if (await ask.confirm(`Transcribe ${picked.length} again?`, { note: "Their current transcripts (and any edits) are replaced.", ok: "Redo" })) act("redo", picked, "N queued first for a fresh transcript"); }}>Redo</button>}
            <button className="btn ghost" onClick={() => setSel(new Set())}>Clear</button>
          </div>
        )}
        <div className="tq-list">
          {rows.map((r, i) => (
            <div key={r.id} className={`tq-row ${sel.has(r.id) ? "picked" : ""} ${over === i ? "drop" : ""}`}
              draggable={tab === "queue" && !q}
              onDragStart={() => { drag.current = r.id; }}
              onDragEnd={() => { drag.current = null; setOver(null); }}
              onDragOver={(e) => { if (drag.current) { e.preventDefault(); setOver(i); } }}
              onDrop={(e) => { e.preventDefault(); onDrop(i); }}>
              <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} />
              {tab === "queue" && <span className="tq-grip" title={q ? "Clear the search to drag" : "Drag to move"}><Icon n="grip" size={14} /></span>}
              {tab === "queue" && <span className="tq-pos mono">{d.queue.indexOf(r) + 1}</span>}
              {title(r)}
              <span className="tq-len-c mono">{fmt(r.duration)}</span>
              {tab === "queue" && <span className={`tq-g ${r.group}`} title={GROUP[r.group]?.[1]}>{GROUP[r.group]?.[0]}</span>}
              {tab === "done" && <span className="tq-g">{r.status === "none" ? "no speech" : `${r.words} words`}{r.edited ? " · edited" : ""}</span>}
              {tab === "failed" && <span className="tq-err" title={r.error}>{r.error}</span>}
              <span className="tq-acts">
                {(tab === "queue" || tab === "left_out") && <>
                  <button className="bicon" title="Transcribe first" onClick={() => act("top", [r.id])}><Icon n="top" /></button>
                  <button className="bicon" title="Transcribe last" onClick={() => act("bottom", [r.id])}><Icon n="bottom" /></button>
                  <button className="bicon" title="Never transcribe" onClick={() => act("skip", [r.id], "Won't be transcribed")}><Icon n="x" /></button>
                </>}
                {tab === "never" && <button className="btn ghost" onClick={() => act("unskip", [r.id])}>Undo</button>}
                {tab === "failed" && <button className="btn ghost" onClick={() => act("retry", [r.id])}>Retry</button>}
                {tab === "done" && <>
                  <button className="btn ghost" onClick={async () => { if (!r.edited || await ask.confirm("This transcript has your edits. Redo it anyway?", { ok: "Redo", danger: true })) act("redo", [r.id], "Queued first for a fresh transcript"); }}>Redo</button>
                  <button className="bicon" title="Delete this transcript (and don't redo it)" onClick={async () => { if (await ask.confirm("Delete this transcript?", { note: "It won't be transcribed again unless you undo it in Never.", ok: "Delete", danger: true })) act("forget", [r.id], "Transcript deleted"); }}><Icon n="trash" /></button>
                </>}
              </span>
            </div>
          ))}
          {!rows.length && <div className="sel-empty">{q ? "Nothing matches." : "Empty."}</div>}
        </div>
      </div>
    </div>
  );
}
