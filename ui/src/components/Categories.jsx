import { useMemo, useState } from "react";
import { Icon } from "./Icons";
import Thumb from "./Thumb";
import { Select } from "./ui";
import { api } from "../api";

const SRC = { tag: "the site's tags", title: "the title", text: "the page text and your note", speech: "what's said", visual: "what's seen in the frames", manual: "you" };

/** Every category of a video. Dashed = filled in automatically (hover says from where). ★ = the main one.
 *  Click an automatic one to confirm it · × to remove (it won't come back) · + to add any category. */
export function CatChips({ v, app }) {
  const tax = app.cats?.taxonomy || [];
  const have = v.cats || [];
  const set = async (cat, on) => { app.replace(await api.post(`/api/videos/${v.id}/cats`, { cat, on })); app.loadCats?.(); };
  const main = async (cat) => { app.edit(v.id, "category", cat); };
  const opts = useMemo(() => tax.filter((c) => !have.some((h) => h.c === c.name)).map((c) => ({ value: c.name, label: c.name, hint: c.group })), [tax, have]);
  return (
    <div className="cat-chips">
      {have.map(({ c, src }) => (
        <span key={c} className={`cat-chip ${src === "manual" ? "mine" : "auto"} ${v.category === c ? "main" : ""}`}
          title={src === "manual" ? "You added this" : `Found automatically in ${SRC[src] || src} · click to confirm`}>
          <button className="cc-main" title={v.category === c ? "Main category" : "Make this the main category"} onClick={() => v.category !== c && main(c)}>★</button>
          <span className="cc-l" onClick={() => src !== "manual" && set(c, true)}>{c}</span>
          <button className="cc-x" title="Not this one (won't be added again)" onClick={() => set(c, false)}><Icon n="x" size={11} /></button>
        </span>
      ))}
      {!have.length && <span className="cat-none">None found yet</span>}
      <Select variant="cell" className="cat-add" value="" placeholder="+ Add" searchable options={opts} menuWidth={300}
        render={() => <span className="cat-add-l">+ Add</span>} onChange={(c) => c && set(c, true)} />
      {(v.cats_no || []).length > 0 && <span className="cat-no" title={`You removed: ${v.cats_no.join(", ")} · click to let the app decide again`} onClick={async () => { for (const c of v.cats_no) await api.post(`/api/videos/${v.id}/cats`, { cat: c, on: null }); app.replace(await api.get(`/api/videos/${v.id}`)); }}>{v.cats_no.length} removed · undo</span>}
    </div>
  );
}

/** Library "Categories" view: every category as a tile, grouped. Click one to see its videos. */
export function CategoryBrowser({ app, videos, onPick }) {
  const tax = app.cats?.taxonomy || [];
  const [q, setQ] = useState("");
  const by = useMemo(() => {
    const m = {};
    for (const v of videos) {
      const names = new Set([...(v.cats || []).map((x) => x.c), v.category]);
      for (const c of names) if (c) (m[c] = m[c] || []).push(v);
    }
    for (const k in m) m[k].sort((a, b) => (b.favorite - a.favorite) || (b.rating || 0) - (a.rating || 0) || (a.local === b.local ? 0 : a.local ? -1 : 1));
    return m;
  }, [videos]);
  const groups = useMemo(() => {
    const g = {};
    for (const c of tax) if (by[c.name]?.length && (!q || c.name.toLowerCase().includes(q.toLowerCase()))) (g[c.group] = g[c.group] || []).push(c.name);
    for (const k in g) g[k].sort((a, b) => by[b].length - by[a].length);
    return Object.entries(g);
  }, [tax, by, q]);
  const other = by.Other?.length || 0;
  return (
    <div className="catb">
      <div className="catb-h">
        <div className="search"><Icon n="search" size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a category…" /></div>
        <span className="hint-s">{app.cats?.state?.running ? `Sorting… ${app.cats.state.done}/${app.cats.state.total}` : `${Object.keys(by).length} categories in use`}{other ? ` · ${other} still unsorted (“Other”)` : ""}</span>
      </div>
      {groups.map(([g, names]) => (
        <section key={g} className="catb-g">
          <h3>{g}</h3>
          <div className="catb-grid">
            {names.map((c) => (
              <button key={c} className="catb-tile" onClick={() => onPick(c)}>
                <div className="catb-thumbs">{by[c].slice(0, 3).map((v) => <Thumb key={v.id} v={v} />)}</div>
                <div className="catb-l"><b>{c}</b><span>{by[c].length}</span></div>
              </button>
            ))}
          </div>
        </section>
      ))}
      {other > 0 && !q && <button className="btn ghost" onClick={() => onPick("Other")}>See the {other} unsorted ones</button>}
    </div>
  );
}
