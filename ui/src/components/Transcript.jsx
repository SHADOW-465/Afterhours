import { useEffect, useMemo, useState } from "react";
import { Icon } from "./Icons";
import { api, fmt } from "../api";

/** Transcript of a downloaded video: click a line to play from there; Edit to fix the words. */
export default function Transcript({ v, app, height = 260 }) {
  const [d, setD] = useState(null);
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState(null); // editing: copy of the lines
  const [saving, setSaving] = useState(false);
  const sp = app.jobs.speech || {};
  const busy = sp.current === v.id;
  const load = () => api.get(`/api/speech/${v.id}`).then(setD).catch(() => setD(null));
  // Don't reload while editing: a background job finishing must never wipe your changes.
  useEffect(() => { if (v.local && !draft) load(); }, [v.id, busy, sp.done]); // eslint-disable-line
  useEffect(() => { setDraft(null); setQ(""); }, [v.id]);
  const segs = useMemo(() => (d?.segments || []).filter((s) => !q || s.text.toLowerCase().includes(q.toLowerCase())), [d, q]);
  if (!v.local) return <div className="tr-empty">Transcripts are made from downloaded files.</div>;
  if (!d) return <div className="tr-empty">Loading…</div>;
  const m = d.meta;
  if (busy) return <div className="tr-empty"><span className="spin" />Transcribing now · {Math.round((sp.progress || 0) * 100)}%</div>;
  const qact = async (action, msg, meta) => { await api.post("/api/speech/queue/act", { action, ids: [v.id] }); app.toast(msg); setD({ ...d, meta }); };
  if (m?.status === "skip") {
    return <div className="tr-empty">Set to never transcribe.<button className="btn ghost" onClick={() => qact("unskip", "Back under the transcript rules", null)}>Undo</button></div>;
  }
  if (!m || m.status === "queued") {
    return (
      <div className="tr-empty">
        {m?.status === "queued" ? (m.qpos >= 1e6 ? "In the queue, near the end." : "Picked by you · in the queue.") : "Not transcribed yet."}
        <button className="btn ghost" onClick={() => qact("top", "Moved to the front of the transcript queue", { status: "queued", qpos: 0 })}>Transcribe next</button>
        <button className="btn ghost" onClick={() => qact("skip", "Won't be transcribed", { status: "skip" })}>Never</button>
        <button className="btn ghost" title="Settings → Transcripts" onClick={() => { localStorage.setItem("ah-settings-sec", "transcripts"); app.go("settings"); }}>Queue…</button>
      </div>
    );
  }
  if (m.status === "error") return <div className="tr-empty">Couldn't transcribe: {m.error}</div>;
  if (!d.segments.length && !draft) return <div className="tr-empty">No speech found in this video.</div>;

  const save = async () => {
    setSaving(true);
    try { setD(await api.put(`/api/speech/${v.id}`, { segments: draft })); setDraft(null); app.toast("Transcript saved · subtitles updated"); }
    catch (e) { app.toast(e.message); }
    setSaving(false);
  };
  const setLine = (i, patch) => setDraft((L) => L.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  if (draft) {
    return (
      <div className="tr editing">
        <div className="tr-h">
          <span>Editing · empty a line to delete it · times in seconds</span>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn ghost" onClick={() => setDraft(null)}>Cancel</button>
            <button className="btn primary" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save"}</button>
          </div>
        </div>
        <div className="tr-lines" style={{ maxHeight: height + 120 }}>
          {draft.map((s, i) => (
            <div key={i} className="tr-e">
              <input className="tr-t mono" value={s.start} onChange={(e) => setLine(i, { start: e.target.value })} title={fmt(+s.start)} />
              <textarea className="set-in" rows={Math.max(1, Math.ceil(s.text.length / 70))} value={s.text} onChange={(e) => setLine(i, { text: e.target.value })} />
              <button className="bicon" title="Add a line after this one" onClick={() => setDraft((L) => [...L.slice(0, i + 1), { start: (+s.end || +s.start + 2).toFixed(2), end: ((+s.end || +s.start + 2) + 2).toFixed(2), text: "" }, ...L.slice(i + 1)])}><Icon n="plus" /></button>
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="tr">
      <div className="tr-h">
        <span>{m.words} words · {Math.round((m.speech / (m.duration || 1)) * 100)}% talking{m.edited ? " · edited" : ""}</span>
        <div className="tr-q"><Icon n="search" size={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find in transcript" /></div>
        <button className="btn ghost tr-btn" title="Fix words, delete or add lines" onClick={() => setDraft(d.segments.map((s) => ({ ...s })))}><Icon n="edit" />Edit</button>
        <button className="btn ghost tr-btn" title="Save a .srt subtitle file next to the video, for other players" onClick={async () => { try { const r = await api.post(`/api/speech/${v.id}/srt-next-to-video`); app.toast(`Saved ${r.file.split("\\").pop()}`); } catch (e) { app.toast(e.message); } }}>.srt</button>
      </div>
      <div className="tr-lines" style={{ maxHeight: height }}>
        {segs.map((s, i) => (
          <div key={i} className="tr-l" onClick={() => app.play(v, s.start)} title="Play from here in VLC (with subtitles)">
            <span className="mono">{fmt(s.start)}</span><p>{s.text}</p>
          </div>
        ))}
        {!segs.length && <div className="sel-empty">No line has “{q}”.</div>}
      </div>
    </div>
  );
}
