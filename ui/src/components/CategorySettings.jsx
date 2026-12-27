import { useEffect, useMemo, useState } from "react";
import { Icon } from "./Icons";
import { Select, ask } from "./ui";
import EditText from "./EditText";
import { api } from "../api";

/** Settings → Categories: how sorting works, the picture check, every category's words, your own categories. */
export default function CategorySettings({ app }) {
  const [d, setD] = useState(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState("");
  const load = () => api.get("/api/categories").then((x) => { setD(x); app.loadCats?.(); });
  useEffect(() => { load(); }, []); // eslint-disable-line
  useEffect(() => { if (!d?.state?.running) return; const t = setInterval(load, 1500); return () => clearInterval(t); }, [d?.state?.running]); // eslint-disable-line
  const groups = useMemo(() => {
    const g = {};
    for (const c of d?.taxonomy || []) if (!q || `${c.name} ${c.words}`.toLowerCase().includes(q.toLowerCase())) (g[c.group] = g[c.group] || []).push(c);
    return Object.entries(g);
  }, [d, q]);
  if (!d) return <div className="panel"><h3>Categories</h3><p className="hint">Loading…</p></div>;
  const st = d.state, vis = d.visual || {};
  const words = async (name, w) => { await api.put("/api/categories/words", { name, words: w }); app.toast("Saved · re-sorting"); load(); };
  const addCustom = async () => {
    const name = await ask.prompt("New category", "", { placeholder: "e.g. Army roleplay", ok: "Next" });
    if (!name) return;
    const w = await ask.prompt(`Words that mean “${name}”`, "", { placeholder: "army | soldier | military | barracks", note: "Separate with |. Found in titles, site tags, page text and your notes.", ok: "Add category" });
    try { await api.post("/api/categories/custom", { name, words: w || "" }); app.toast(`Added “${name}” · sorting`); load(); } catch (e) { app.toast(e.message); }
  };
  return (<>
    <div className="panel">
      <h3>Categories</h3>
      <p className="hint">Every video gets all the categories that fit, plus one main one (★). The app fills them in on this laptop from the site's tags, the title, the page text and your note, what's said (talk categories like JOI) and what's seen (only where the picture check proved reliable). It never changes a category you set or removed.</p>
      <div className="ai-stats">
        <div><b>{d.taxonomy.length}</b><small>categories</small></div>
        <div><b>{Object.values(d.counts).reduce((a, x) => a + x.n, 0)}</b><small>library tags</small></div>
        <div><b>{d.other}</b><small>still “Other”</small></div>
        <div><b>{Object.values(d.inbox_counts).reduce((a, x) => a + x.n, 0)}</b><small>inbox tags</small></div>
      </div>
      <div className="set-row"><div><b>Sort again</b><p>{st.running ? `Sorting ${st.done}/${st.total}…` : st.at ? `Last run ${st.at.slice(11, 16)} (${st.last} videos). New and changed videos are sorted by themselves every 10 minutes.` : "Runs by itself shortly after start."}</p></div>
        <button className="btn" disabled={st.running || !!busy} onClick={async () => { setBusy("s"); await api.post("/api/categories/sort", { all: true }); setTimeout(() => { setBusy(""); load(); }, 800); }}><Icon n="reload" />Re-sort everything</button></div>
      <div className="set-row"><div><b>Add your own category</b><p>With the words that mean it. It's sorted in at once.</p></div>
        <button className="btn" onClick={addCustom}><Icon n="plus" />New category…</button></div>
    </div>

    <div className="panel">
      <h3>Picture check</h3>
      <p className="hint">The app compares each video's frames with a description (e.g. “a japanese woman”). It was measured against videos whose words already say the category; only checks that were right at least 80% of the time on 20+ videos are on. Measure again after many new downloads.</p>
      <div className="vis-list">
        {Object.entries(vis).sort((a, b) => (b[1].precision || 0) - (a[1].precision || 0)).map(([c, x]) => (
          <div key={c} className="vis-row">
            <b>{c}</b>
            <span className="mono">{x.precision ? `${Math.round(x.precision * 100)}% right on ${x.n}` : `not reliable (${x.positives} known)`}</span>
            <Select value={x.on ? "1" : "0"} disabled={!x.thr} onChange={async (y) => { await api.put("/api/categories/visual", { cat: c, on: y === "1" }); load(); }} options={[{ value: "1", label: "On" }, { value: "0", label: "Off" }]} />
          </div>
        ))}
      </div>
      <div className="set-acts"><button className="btn ghost" disabled={!!busy} onClick={async () => { setBusy("c"); try { await api.post("/api/categories/calibrate"); app.toast("Measured · re-sorting"); await api.post("/api/categories/sort", { all: true }); } catch (e) { app.toast(e.message); } setBusy(""); load(); }}>{busy === "c" ? "Measuring…" : "Measure again"}</button></div>
    </div>

    <div className="panel">
      <div className="cs-h"><h3>All categories</h3><div className="search"><Icon n="search" size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a category or word…" /></div></div>
      <p className="hint-s">Click one to see or change the words it's found by (separate with |). Numbers: videos in the Library · in the Inbox.</p>
      {groups.map(([g, list]) => (
        <div key={g} className="cs-g">
          <h4>{g}</h4>
          {list.map((c) => (
            <div key={c.name} className={`cs-row ${open === c.name ? "open" : ""}`}>
              <button className="cs-name" onClick={() => setOpen(open === c.name ? null : c.name)}>
                <b>{c.name}</b>{c.edited && <span className="tq-g pick">edited</span>}{!c.builtin && <span className="tq-g pick">yours</span>}
                <span className="mono cs-n">{d.counts[c.name]?.n || 0} · {d.inbox_counts[c.name]?.n || 0}</span>
              </button>
              {open === c.name && (
                <div className="cs-ed">
                  <EditText multi className="set-in mono" value={c.words} onSave={(w) => words(c.name, w)} placeholder="word | other word" />
                  <div className="cs-acts">
                    <button className="btn ghost" onClick={() => app.go("library", { view: { name: c.name, spec: { category: c.name } } })}>Show its videos</button>
                    {c.edited && <button className="btn ghost" onClick={() => words(c.name, "")}>Back to the built-in words</button>}
                    {!c.builtin && <button className="btn ghost bad" onClick={async () => { if (await ask.confirm(`Delete the category “${c.name}”?`, { danger: true, ok: "Delete", note: "Videos keep their other categories." })) { await api.del(`/api/categories/custom/${encodeURIComponent(c.name)}`); load(); } }}>Delete</button>}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  </>);
}
