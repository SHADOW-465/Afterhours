import { useEffect, useMemo, useState } from "react";
import { Icon } from "./Icons";
import { api } from "../api";
import { Select, ask } from "./ui";

const FIELDS = [["title", "Title"], ["short_title", "Short title"], ["category", "Category"], ["performers", "Performers"], ["studio", "Studio"], ["note", "Note"]];

/** Floating window: manage tags (rename / merge / delete) and find & replace in a column. */
export default function LibTools({ app, mode: start = "tags", onClose }) {
  const [mode, setMode] = useState(start);
  const [tags, setTags] = useState([]);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState(null);
  const [field, setField] = useState("title");
  const [find, setFind] = useState("");
  const [repl, setRepl] = useState("");
  const [matched, setMatched] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const [groups, setGroups] = useState(null);
  const loadGroups = () => api.get("/api/series/suggest").then(setGroups);
  useEffect(() => { if (mode === "series") loadGroups(); }, [mode]);
  const makeSeries = async (g, name) => {
    await api.post("/api/series/set", { ids: g.videos.map((x) => x.id), name });
    app.toast(`“${name}” · ${g.videos.length} parts grouped`); app.loadVideos(); loadGroups();
  };
  const close = () => { setLeaving(true); setTimeout(onClose, 150); };
  const loadTags = () => api.get("/api/tags").then(setTags);
  useEffect(() => { loadTags(); }, []);
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape" && !document.querySelector(".sel-menu,.dlg")) { e.stopPropagation(); close(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });
  useEffect(() => {
    if (!find) return setMatched(null);
    const t = setTimeout(() => api.post("/api/replace", { field, find, replace: repl, preview: true }).then((r) => setMatched(r.matched)), 250);
    return () => clearTimeout(t);
  }, [field, find, repl]);

  const shown = useMemo(() => tags.filter((t) => t.tag.toLowerCase().includes(q.toLowerCase())), [tags, q]);
  const rename = async (from, to) => {
    to = to.trim();
    setEditing(null);
    if (!to || to === from) return;
    const exists = tags.find((t) => t.tag.toLowerCase() === to.toLowerCase() && t.tag !== from);
    if (exists && !(await ask.confirm(`Merge “${from}” into “${exists.tag}”?`, { note: `${exists.tag} already exists, so the two become one tag.`, ok: "Merge" }))) return;
    const r = await api.post("/api/tags/rename", { from, to });
    app.toast(`${exists ? "Merged" : "Renamed"} on ${r.changed} videos`);
    loadTags(); app.loadVideos();
  };
  const del = async (t) => {
    if (!(await ask.confirm(`Remove the tag “${t.tag}” from ${t.count} videos?`, { danger: true, ok: "Remove tag" }))) return;
    const r = await api.post("/api/tags/rename", { from: t.tag, to: "" });
    app.toast(`Removed from ${r.changed} videos`); loadTags(); app.loadVideos();
  };
  const replaceAll = async () => {
    if (!(await ask.confirm(`Replace “${find}” with “${repl || "(nothing)"}” in ${matched} videos?`, { note: "Each change can be undone with Ctrl Z.", ok: "Replace" }))) return;
    const r = await api.post("/api/replace", { field, find, replace: repl });
    app.toast(`Changed ${r.matched} videos`); setFind(""); app.loadVideos();
  };

  return (
    <>
      <div className={`scrim win-scrim on ${leaving ? "out" : ""}`} onClick={close} />
      <div className={`vwin libtools ${leaving ? "out" : ""}`} role="dialog">
        <div className="vwin-h" style={{ cursor: "default" }}>
          <div className="seg" style={{ marginLeft: 0 }}>
            <button className={mode === "tags" ? "on" : ""} onClick={() => setMode("tags")}>Tags <span className="mono">{tags.length}</span></button>
            <button className={mode === "replace" ? "on" : ""} onClick={() => setMode("replace")}>Find &amp; replace</button>
            <button className={mode === "series" ? "on" : ""} onClick={() => setMode("series")}>Series</button>
          </div>
          <span className="vwin-sub" />
          <button className="bicon" onClick={close} title="Close (Esc)"><Icon n="x" /></button>
        </div>
        {mode === "series" ? (
          <div className="lt-body">
            <p className="hint-s" style={{ marginTop: 0 }}>Videos whose titles differ only by a part number. Fix the name if needed, then group them. With folder organising on, each series gets its own folder. You can also type a series into any video's window.</p>
            <div className="lt-list">
              {groups == null ? <div className="sel-empty">Looking…</div> : !groups.length ? <div className="sel-empty">No ungrouped series found.</div> : groups.map((g) => (
                <div key={g.name + g.videos[0].id} className="ser-g">
                  <input className="set-in" defaultValue={g.name} id={`sn-${g.videos[0].id}`} />
                  <div className="ser-parts">{g.videos.map((x) => <span key={x.id} className="chip" onClick={() => app.openDetail(x.id, g.videos.map((y) => y.id))} title={x.title}>{x.id}{x.part ? ` · part ${x.part}` : ""}</span>)}</div>
                  <button className="btn primary" onClick={() => makeSeries(g, document.getElementById(`sn-${g.videos[0].id}`).value.trim() || g.name)}>Group</button>
                </div>
              ))}
            </div>
          </div>
        ) : mode === "tags" ? (
          <div className="lt-body">
            <div className="search lt-search"><Icon n="search" size={15} /><input autoFocus value={q} placeholder="Filter tags…" onChange={(e) => setQ(e.target.value)} /></div>
            <p className="hint-s">Click a name to rename it. Renaming to a tag that already exists merges the two.</p>
            <div className="lt-list">
              {shown.map((t) => (
                <div key={t.tag} className="lt-row">
                  {editing === t.tag ? (
                    <input autoFocus className="set-in" defaultValue={t.tag} onBlur={(e) => rename(t.tag, e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.stopPropagation(); setEditing(null); } }} />
                  ) : <button className="lt-name" onClick={() => setEditing(t.tag)} title="Rename or merge">{t.tag}</button>}
                  <span className="mono lt-count">{t.count}</span>
                  <button className="bicon" title="Show these videos" onClick={() => { close(); app.go("library", { view: { name: t.tag, spec: { q: t.tag } } }); }}><Icon n="search" /></button>
                  <button className="bicon lt-del" title="Remove this tag everywhere" onClick={() => del(t)}><Icon n="trash" /></button>
                </div>
              ))}
              {!shown.length && <div className="sel-empty">No tags match</div>}
            </div>
          </div>
        ) : (
          <div className="lt-body">
            <div className="lt-form">
              <label>In</label>
              <Select value={field} onChange={setField} options={FIELDS.map(([v, l]) => ({ value: v, label: l }))} />
              <label>Find</label>
              <input className="set-in" autoFocus value={find} onChange={(e) => setFind(e.target.value)} placeholder="text to find (not case-sensitive)" />
              <label>Replace with</label>
              <input className="set-in" value={repl} onChange={(e) => setRepl(e.target.value)} placeholder="leave empty to delete it" />
            </div>
            <div className="lt-foot">
              <span className="hint-s" style={{ margin: 0 }}>{matched == null ? "Type something to find." : `${matched} video${matched === 1 ? "" : "s"} match`}</span>
              <button className="btn primary" disabled={!matched} onClick={replaceAll}>Replace in {matched || 0}</button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
