import { useEffect, useMemo, useState } from "react";
import { Icon } from "../components/Icons";
import { api } from "../api";
import { Select, ask } from "../components/ui";

const LEVELS = [
  { key: "love", label: "Love", hint: "Strong pull. Raises the match a lot." },
  { key: "like", label: "Like", hint: "Good when it's there." },
  { key: "curious", label: "Curious", hint: "Want to explore. Gets the “Something new” row." },
  { key: "avoid", label: "Avoid", hint: "Pulls the match down." },
];

/** Floating editor for one theme. */
function ThemeEditor({ theme, onSave, onDelete, onClose }) {
  const [t, setT] = useState({ ...theme, keywords: (theme.keywords || []).join(", "), unless: (theme.unless || []).join(", "), examples: (theme.examples || []).join(", ") });
  const save = () => onSave({ ...t, keywords: t.keywords, unless: t.unless, examples: t.examples.split(",").map((x) => x.trim()).filter(Boolean) });
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape" && !document.querySelector(".sel-menu,.dlg")) { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });
  return (
    <>
      <div className="scrim win-scrim on" onClick={onClose} />
      <div className="vwin theme-ed" role="dialog">
        <div className="vwin-h" style={{ cursor: "default" }}><b>{theme.id ? "Edit theme" : "New theme"}</b><button className="bicon" onClick={onClose}><Icon n="x" /></button></div>
        <div className="lt-body">
          <div className="lt-form">
            <label>Name</label><input className="set-in" autoFocus value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} placeholder="e.g. Feet worship" />
            <label>Level</label>
            <div className="lvl-pick">{LEVELS.map((l) => <button key={l.key} className={`lvl-${l.key} ${t.level === l.key ? "on" : ""}`} onClick={() => setT({ ...t, level: l.key })}>{l.label}</button>)}</div>
            <label>Words that mean it</label><textarea className="set-in" rows={3} value={t.keywords} onChange={(e) => setT({ ...t, keywords: e.target.value })} placeholder="comma separated · matched in titles, tags, notes, descriptions" />
            <label>Unless it also says</label><input className="set-in" value={t.unless} onChange={(e) => setT({ ...t, unless: e.target.value })} placeholder="optional · e.g. chastity (for “domination without chastity”)" />
            <label>Example videos</label><input className="set-in mono" value={t.examples} onChange={(e) => setT({ ...t, examples: e.target.value })} placeholder="V488, V112" />
            <label>Your note</label><textarea className="set-in" rows={2} value={t.note || ""} onChange={(e) => setT({ ...t, note: e.target.value })} placeholder="what exactly you like about it" />
          </div>
          <div className="lt-foot">
            {theme.id ? <button className="btn bad" onClick={() => onDelete(theme)}><Icon n="trash" />Delete</button> : <span />}
            <span style={{ flex: 1 }} />
            <button className="btn ghost" onClick={onClose}>Cancel</button>
            <button className="btn primary" disabled={!t.name.trim()} onClick={save}>Save theme</button>
          </div>
        </div>
      </div>
    </>
  );
}

/** Fix the "Other" category in bulk from title/tag hints. */
function CategoryFixer({ app, onClose }) {
  const [rows, setRows] = useState(null);
  const [off, setOff] = useState(new Set());
  useEffect(() => { api.get("/api/categories/suggest").then(setRows); }, []);
  const apply = async () => {
    const pick = rows.filter((r) => !off.has(r.id));
    const groups = {};
    pick.forEach((r) => (groups[r.suggested] ||= []).push(r.id));
    for (const [c, ids] of Object.entries(groups)) await api.post("/api/bulk", { ids, field: "category", value: c });
    app.toast(`${pick.length} videos categorised`); app.loadVideos(); onClose();
  };
  return (
    <>
      <div className="scrim win-scrim on" onClick={onClose} />
      <div className="vwin libtools" role="dialog" style={{ width: "min(760px,94vw)" }}>
        <div className="vwin-h" style={{ cursor: "default" }}><b>Categories for “Other” videos</b><span className="vwin-sub">Guessed from title and tags. Untick wrong ones.</span><button className="bicon" onClick={onClose}><Icon n="x" /></button></div>
        <div className="lt-body">
          {!rows ? <div className="sel-empty">Looking…</div> : !rows.length ? <div className="sel-empty">No confident guesses. Set them in the Library.</div> : (
            <div className="lt-list">{rows.map((r) => (
              <div key={r.id} className={`cf-row ${off.has(r.id) ? "off" : ""}`} onClick={() => setOff((s) => { const n = new Set(s); n.has(r.id) ? n.delete(r.id) : n.add(r.id); return n; })}>
                <input type="checkbox" readOnly checked={!off.has(r.id)} /><b className="mono">{r.id}</b><span className="t">{r.title}</span><span className="pill">{r.suggested}</span>
              </div>))}
            </div>
          )}
          <div className="lt-foot"><span className="hint-s" style={{ margin: 0 }}>{rows ? `${rows.length - off.size} of ${rows.length} selected` : ""}</span><button className="btn primary" disabled={!rows?.length} onClick={apply}>Apply</button></div>
        </div>
      </div>
    </>
  );
}

export default function Taste({ app }) {
  const [d, setD] = useState(null);
  const [edit, setEdit] = useState(null);
  const [quick, setQuick] = useState("");
  const [fixer, setFixer] = useState(false);
  const load = () => api.get("/api/taste").then(setD);
  useEffect(() => { load(); }, [app.taste]); // eslint-disable-line
  useEffect(() => { app.setModal(!!edit || fixer); }, [edit, fixer]); // eslint-disable-line
  const others = useMemo(() => app.videos.filter((v) => v.category === "Other" && v.status !== "rejected").length, [app.videos]);

  if (!d) return <section className="screen on"><div className="top"><div><h1>Taste</h1></div></div></section>;
  const save = async (t) => { await api.post("/api/taste/themes", t); setEdit(null); await load(); app.loadTaste(); app.toast("Theme saved · matches updated"); };
  const del = async (t) => { if (!(await ask.confirm(`Delete the theme “${t.name}”?`, { danger: true, ok: "Delete" }))) return; await api.del(`/api/taste/themes/${t.id}`); setEdit(null); load(); app.loadTaste(); };
  const addQuick = async () => {
    // "Feet worship: feet, foot worship, toes" → name + keywords. Level defaults to Like.
    const [name, kw] = quick.split(":");
    if (!name.trim()) return;
    await save({ name: name.trim(), level: "like", keywords: kw || name, unless: "", examples: [] });
    setQuick("");
  };
  const acc = d.accuracy || {};
  const drift = d.drift || [];
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const applyDrift = async (x, how) => {
    if (x.kind === "new") { setEdit({ name: cap(x.term), level: how || x.level, keywords: [x.term], unless: [], examples: x.videos, note: "" }); return; }
    const t = d.themes.find((y) => y.id === x.theme_id);
    if (!t) return;
    if (x.kind === "word") await save({ ...t, keywords: [...t.keywords, x.term].join(", "), unless: t.unless.join(", ") });
    if (x.kind === "level") await save({ ...t, level: x.to, keywords: t.keywords.join(", "), unless: t.unless.join(", ") });
  };
  const dismiss = async (x) => { await api.post("/api/taste/drift/dismiss", { key: x.key }); load(); };
  const rules = d.rules || [];
  const setRules = async (rs) => { await api.put("/api/taste/rules", { rules: rs }); load(); };

  return (
    <section className="screen on">
      <div className="top">
        <div><h1>Taste</h1><div className="sub">Your themes drive every match %. Edit them as your taste grows; nothing here is guessed for you.</div></div>
      </div>

      <div className="taste-top">
        <div className="acc-card">
          <small>How well matches track your ratings</small>
          {acc.corr == null ? <b>Not enough ratings yet</b> : (
            <>
              <b>{acc.avg_loved}% <span>vs</span> {acc.avg_rest}%</b>
              <p>Videos you rated 4–5★ average {acc.avg_loved}% · the rest {acc.avg_rest}% · correlation {acc.corr} over {acc.n} ratings. {acc.corr < 0.5 ? "Rough so far. Every rating and theme makes it sharper." : "Getting reliable."}</p>
            </>
          )}
        </div>
        <div className="quick-add">
          <small>Add a theme</small>
          <div className="qa-row">
            <input className="set-in" value={quick} onChange={(e) => setQuick(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addQuick()} placeholder="Name: words, that, mean, it   (e.g. Feet worship: feet, toes, foot worship)" />
            <button className="btn primary" onClick={addQuick} disabled={!quick.trim()}><Icon n="plus" />Add</button>
            <button className="btn ghost" onClick={() => setEdit({ name: "", level: "love", keywords: [], unless: [], examples: [], note: "" })}>Full editor</button>
          </div>
        </div>
      </div>

      {drift.length > 0 && (
        <div className="drift">
          <div className="drift-h"><b>Your taste is shifting</b><span>From your recent ratings, notes and tags. Nothing changes until you click.</span></div>
          {drift.map((x) => (
            <div key={x.key} className={`drift-row ${x.kind}`}>
              <span className="drift-k">{x.kind === "new" ? "New?" : x.kind === "word" ? "Word" : x.to === "avoid" || (x.kind === "level" && ["love", "like"].includes(x.from) && x.to !== "love") ? "Cooling" : "Warming"}</span>
              <p>{x.text}{x.videos?.length ? <> <span className="drift-ids">{x.videos.slice(0, 5).map((id) => <a key={id} onClick={() => app.openDetail(id, x.videos)}>{id}</a>)}</span></> : null}</p>
              <div className="drift-acts">
                {x.kind === "new" && <><button className="btn" onClick={() => applyDrift(x, "love")}>Add to Love</button><button className="btn ghost" onClick={() => applyDrift(x, "like")}>Like</button></>}
                {x.kind === "word" && <button className="btn" onClick={() => applyDrift(x)}>Add word</button>}
                {x.kind === "level" && <button className="btn" onClick={() => applyDrift(x)}>Move to {cap(x.to)}</button>}
                <button className="bicon" title="Not this · don't suggest again" onClick={() => dismiss(x)}><Icon n="x" /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="theme-cols">
        {LEVELS.map((l) => {
          const list = d.themes.filter((t) => t.level === l.key);
          return (
            <div key={l.key} className={`theme-col lvl-${l.key}`}>
              <div className="tc-h"><b>{l.label}</b><span>{list.length}</span></div>
              <p className="tc-hint">{l.hint}</p>
              {list.map((t) => {
                const st = d.stats[t.id] || {};
                return (
                  <div key={t.id} className="theme-card" onClick={() => setEdit(t)}>
                    <div className="th-name">{t.name}</div>
                    {t.note && <div className="th-note">{t.note}</div>}
                    <div className="th-kw">{t.keywords.slice(0, 6).map((k) => <span key={k}>{k}</span>)}{t.keywords.length > 6 && <span>+{t.keywords.length - 6}</span>}{!t.keywords.length && <i>no words · matched by novelty/examples</i>}</div>
                    <div className="th-st">
                      <span>{st.videos || 0} videos</span>
                      <span>{st.rated ? `you avg ${st.avg}★ over ${st.rated}` : "none rated yet"}</span>
                    </div>
                  </div>
                );
              })}
              <button className="tc-add" onClick={() => setEdit({ name: "", level: l.key, keywords: [], unless: [], examples: [], note: "" })}><Icon n="plus" />Add to {l.label}</button>
            </div>
          );
        })}
      </div>

      <div className="taste-bottom">
        <div className="panel">
          <h3>Smart watchlist rules</h3>
          <p className="hint">Unrated videos that match well go to your watchlist by themselves (checked every hour). Only touches unrated, untouched videos.</p>
          {rules.map((r, i) => (
            <div key={i} className="rule-row">
              <label className="check"><input type="checkbox" checked={!!r.on} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} /></label>
              <span>Match ≥</span>
              <Select value={String(r.min)} onChange={(x) => setRules(rules.map((y, j) => (j === i ? { ...y, min: +x } : y)))} options={[90, 85, 80, 75, 70].map((n) => ({ value: String(n), label: `${n}%` }))} />
              <Select value={r.kind || "any"} onChange={(x) => setRules(rules.map((y, j) => (j === i ? { ...y, kind: x } : y)))} options={[{ value: "any", label: "files and links" }, { value: "file", label: "downloaded files" }, { value: "link", label: "links only" }]} />
              <span>→ Watchlist</span>
              <button className="bicon" onClick={() => setRules(rules.filter((_, j) => j !== i))}><Icon n="trash" /></button>
            </div>
          ))}
          <div className="set-acts" style={{ justifyContent: "flex-start" }}>
            <button className="btn ghost" onClick={() => setRules([...rules, { name: `Rule ${rules.length + 1}`, min: 85, kind: "any", action: "watchlist", on: true }])}><Icon n="plus" />Add rule</button>
            {rules.some((r) => r.on) && <button className="btn" onClick={async () => { const r = await api.post("/api/taste/rules/run"); app.toast(`${r.moved.length} videos added to your watchlist`); app.loadVideos(); }}>Run now</button>}
          </div>
        </div>
        <div className="panel">
          <h3>Tidy categories</h3>
          <p className="hint">{others} videos are in “Other”. The app can guess a category from titles and tags; you approve each one.</p>
          <button className="btn" onClick={() => setFixer(true)}>Suggest categories</button>
          <h3 style={{ marginTop: 22 }}>How fast it adapts</h3>
          <p className="hint">Older ratings count less, so when your taste changes the new ratings win. At “3 months”, a rating from 3 months ago counts half.</p>
          <Select value={String(d.half_life)} onChange={async (x) => { await api.post("/api/taste/half-life", { days: +x }); load(); app.loadTaste(); }}
            options={[{ value: "60", label: "Fast · 2 months" }, { value: "90", label: "3 months" }, { value: "180", label: "6 months (default)" }, { value: "365", label: "Slow · 1 year" }, { value: "0", label: "Never fade" }]} />
          <h3 style={{ marginTop: 22 }}>The bot knows too</h3>
          <p className="hint">Every change here, every rating and note, rewrites the “Live taste” part of the bot's context file within seconds. See it in Settings → Bot context.</p>
        </div>
      </div>

      {edit && <ThemeEditor theme={edit} onSave={save} onDelete={del} onClose={() => setEdit(null)} />}
      {fixer && <CategoryFixer app={app} onClose={() => setFixer(false)} />}
    </section>
  );
}
