import { useEffect, useState } from "react";
import { REVIEW_ORDERS } from "./Home";
import TranscriptQueue from "../components/TranscriptQueue";
import CategorySettings from "../components/CategorySettings";
import EditText from "../components/EditText";
import { api, shell } from "../api";
import { Icon } from "../components/Icons";
import { ask, Select } from "../components/ui";

const GB = (b) => (b == null ? "—" : b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);

/** Where the Afterhours folder lives. Picking a new place moves the files and updates the library. */
function Storage({ app }) {
  const [sum, setSum] = useState(null);
  const [plan, setPlan] = useState(null);
  const [gather, setGather] = useState(false);
  const [picked, setPicked] = useState(null);
  const job = app.jobs.storage || {};
  const load = () => api.get("/api/storage").then(setSum);
  useEffect(() => { load(); }, [job.finished]); // eslint-disable-line
  useEffect(() => { if (picked) api.post("/api/storage/plan", { parent: picked, gather }).then(setPlan); }, [picked, gather]);
  if (!sum) return null;

  const choose = async () => {
    const start = sum.folder.replace(/[\\/]Afterhours$/i, "");
    const f = shell?.pickFolder ? await shell.pickFolder({ title: "Where should the Afterhours folder live?", start })
      : await ask.prompt("Folder path (the Afterhours folder is created inside it)", start);
    if (f) setPicked(f);
  };
  const move = async () => {
    try { await api.post("/api/storage/move", { parent: picked, gather }); setPicked(null); setPlan(null); app.toast("Moving your videos…"); }
    catch (e) { app.toast(e.message); }
  };
  const drive = sum.folder.slice(0, 2).toUpperCase();
  const dinfo = sum.drives[drive];
  const pct = job.total_bytes ? Math.round((job.bytes / job.total_bytes) * 100) : 0;

  return (
    <div className="panel storage">
      <h3>Storage</h3>
      <p className="hint">Downloads go into one <b>Afterhours</b> folder. Pick a new place and every video the app manages moves there, and the library updates itself.</p>
      <div className="st-folder">
        <Icon n="folder" />
        <div>
          <b className="mono">{sum.folder}</b>
          <small>{sum.inside} videos · {GB(sum.inside_bytes)}{dinfo ? ` · ${GB(dinfo.free)} free on ${drive}` : ""}</small>
        </div>
        <button className="btn ghost" onClick={() => api.post("/api/storage/open")}>Open</button>
        <button className="btn" disabled={job.running} onClick={choose}>Change location…</button>
      </div>
      <div className="set-acts" style={{ justifyContent: "flex-start" }}>
        <button className="btn" onClick={() => app.openAnalyser()}><Icon n="disk" />Analyse space</button>
        <span className="hint-s" style={{ margin: 0 }}>See what takes the space and free some, without losing your ratings.</span>
      </div>
      {sum.outside > 0 && !picked && !job.running && (
        <>
          <p className="hint-s" style={{ marginBottom: 0 }}>{sum.outside} older videos ({GB(sum.outside_bytes)}) are still in other folders. You can gather them in when you change location:</p>
          <ul className="st-others">{Object.entries(sum.outside_folders).map(([f, n]) => <li key={f}><span className="mono">{f}</span><b>{n}</b></li>)}</ul>
        </>
      )}
      {picked && plan && (
        <div className="st-plan">
          <div className="st-row"><span>New folder</span><b className="mono">{plan.target}</b></div>
          <label className="check"><input type="checkbox" checked={gather} onChange={(e) => setGather(e.target.checked)} />Also gather my {sum.outside} older videos from other folders into it</label>
          <div className="st-row"><span>Will move</span><b>{plan.files} videos · {GB(plan.bytes)}</b></div>
          <div className="st-row"><span>Free there</span><b style={{ color: plan.enough ? "var(--good)" : "var(--bad)" }}>{GB(plan.free)}{plan.needs_free < plan.bytes ? ` (needs ${GB(plan.needs_free)}, the rest is on the same drive)` : ""}</b></div>
          {!plan.enough && <p className="hint-s" style={{ color: "var(--bad)" }}>Not enough space on that drive. Pick another place.</p>}
          <div className="set-acts">
            <button className="btn ghost" onClick={() => { setPicked(null); setPlan(null); }}>Cancel</button>
            <button className="btn primary" disabled={!plan.enough} onClick={move}>Move {plan.files ? `${plan.files} videos` : "folder"} here</button>
          </div>
          <p className="hint-s">Close VLC first: a video that's playing can't be moved and will be skipped.</p>
        </div>
      )}
      {job.running && (
        <div className="st-plan">
          <div className="st-row"><span>Moving to</span><b className="mono">{job.target}</b></div>
          <div className="bar"><i style={{ width: `${pct}%` }} /></div>
          <div className="st-row"><span>{job.done} of {job.total} · {GB(job.bytes)} of {GB(job.total_bytes)}</span><small className="mono">{job.current}</small></div>
        </div>
      )}
      {!job.running && job.finished && job.failed?.length > 0 && (
        <p className="hint-s" style={{ color: "var(--warn)" }}>{job.failed.length} file(s) couldn't move (probably open in VLC): {job.failed.map((f) => f.id).join(", ")}. Close them and move again.</p>
      )}
    </div>
  );
}

const SCHEMES = [
  { value: "category_series", label: "Category › Series › files" },
  { value: "category", label: "Category › files" },
  { value: "flat", label: "Everything in one folder" },
];

/** Bring every video into the Afterhours folder, sorted into Category / Series folders. */
function Organize({ app }) {
  const [scheme, setScheme] = useState("category_series");
  const [plan, setPlan] = useState(null);
  const [orph, setOrph] = useState(null);
  const job = app.jobs.organize || {}, oj = app.jobs.orphans || {};
  useEffect(() => { api.post("/api/organize/plan", { scheme }).then(setPlan); }, [scheme, job.finished, oj.finished]);
  useEffect(() => { api.get("/api/orphans").then(setOrph); }, [oj.finished]);
  const run = async () => {
    if (!(await ask.confirm(`Move ${plan.moves} videos into the Afterhours folder, sorted as “${SCHEMES.find((x) => x.value === scheme).label}”?`, { note: `${GB(plan.bytes)} in total. Files on another drive are copied, checked, then removed from the old place. Close VLC first.`, ok: "Organise now" }))) return;
    try { await api.post("/api/organize/run", { scheme }); app.toast("Organising your videos…"); } catch (e) { app.toast(e.message); }
  };
  const pct = job.total_bytes ? Math.round((job.bytes / job.total_bytes) * 100) : 0;
  return (
    <div className="panel">
      <h3>Organise folders</h3>
      <p className="hint">Puts every video file into one tidy structure inside the Afterhours folder. After that, changing a video's category or series moves its file too, and new downloads land in the right folder.</p>
      {orph && orph.count > 0 && (
        <div className="st-plan warnish">
          <div className="st-row"><span>Videos on disk that aren't in the library</span><b>{orph.count} files · {GB(orph.bytes)}</b></div>
          {oj.running ? (
            <><div className="bar"><i style={{ width: `${(oj.done / Math.max(1, oj.total)) * 100}%` }} /></div>
              <div className="st-row"><span>{oj.phase} · {oj.done}/{oj.total}</span><b>{oj.found} sources found</b></div></>
          ) : (
            <>
              <p className="hint-s" style={{ margin: 0 }}>Import them first. The app adds each file, then finds the page it came from: your Chrome history, your old exports on the Desktop, then an xHamster search that only accepts a match when the title <b>and</b> the length agree.</p>
              <div className="set-acts"><button className="btn primary" onClick={async () => { await api.post("/api/orphans/import", { search: true }); app.toast("Importing files and looking for their sources…"); }}>Import {orph.count} files &amp; find sources</button></div>
            </>
          )}
          {!oj.running && oj.finished && <p className="hint-s" style={{ margin: 0 }}>Last run: added {oj.added}, found {oj.found} sources.</p>}
        </div>
      )}
      <div className="set-row" style={{ borderTop: 0 }}>
        <div><b>Layout</b></div>
        <Select value={scheme} onChange={setScheme} options={SCHEMES} />
      </div>
      {plan && (
        <>
          <div className="org-tree">
            <div className="org-root mono"><Icon n="folder" />{plan.root}</div>
            {plan.folders.map(([f, n]) => <div key={f} className="org-f"><span className="mono">{f === "." ? "(top level)" : f.replace(/\\/g, " › ")}</span><b>{n}</b></div>)}
          </div>
          {job.running ? (
            <div className="st-plan">
              <div className="bar"><i style={{ width: `${pct}%` }} /></div>
              <div className="st-row"><span>{job.done} of {job.total} · {GB(job.bytes)} of {GB(job.total_bytes)}</span><small className="mono">{job.current}</small></div>
            </div>
          ) : (
            <div className="set-acts">
              <span className="hint-s" style={{ margin: 0, flex: 1 }}>{plan.moves ? `${plan.moves} files need to move (${GB(plan.bytes)})` : "Everything is already in place."}{!plan.enough && " · not enough free space"}</span>
              <button className="btn primary" disabled={!plan.moves || !plan.enough} onClick={run}>Organise now</button>
            </div>
          )}
          {!job.running && job.failed?.length > 0 && <p className="hint-s" style={{ color: "var(--warn)" }}>{job.failed.length} file(s) couldn't move (open in VLC?): {job.failed.map((f) => f.id).join(", ")}</p>}
        </>
      )}
    </div>
  );
}

/** The private bot's memory about your taste. The bot reads and updates it; you can edit it too. */
function BotContext({ app }) {
  const [text, setText] = useState(null);
  const [saved, setSaved] = useState("");
  const [auto, setAuto] = useState("");
  const [showAuto, setShowAuto] = useState(false);
  const load = () => api.get("/api/bot/context").then((r) => { setText(r.text); setSaved(r.text); setAuto(r.auto); });
  useEffect(() => { load(); }, []);
  if (text == null) return null;
  return (
    <div className="panel">
      <h3>Bot context</h3>
      <p className="hint">What the <b>Afterhours</b> bot (Hermes → Bots) knows about your taste. It reads this at the start of every chat. The top is <b>your words</b> (edit freely); below it the app keeps a <b>Live taste</b> section up to date by itself: themes, recent ratings with your notes, and shifts it noticed.</p>
      <textarea className="set-in bot-ctx mono" value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} />
      <div className="set-acts">
        <span className="hint-s" style={{ margin: 0, flex: 1 }}>{text === saved ? "Saved" : "Unsaved changes"}</span>
        <button className="btn ghost" disabled={text === saved} onClick={() => setText(saved)}>Revert</button>
        <button className="btn primary" disabled={text === saved} onClick={async () => { await api.put("/api/bot/context", { text }); await load(); app.toast("Bot context saved"); }}>Save</button>
      </div>
      <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => { if (!showAuto) load(); setShowAuto(!showAuto); }}>{showAuto ? "Hide" : "Show"} the live section the app writes</button>
      {showAuto && <pre className="bot-auto">{auto.replace(/<!--.*?-->/g, "").trim() || "Not written yet."}</pre>}
    </div>
  );
}

const QUALS = [{ value: "best", label: "Best" }, { value: "1080", label: "1080p" }, { value: "720", label: "720p" }, { value: "480", label: "480p" }, { value: "360", label: "360p" }, { value: "smallest", label: "Smallest" }];
const SWATCH = ["#ff4d7d", "#5fd38d", "#8fb3ff", "#f2c14e", "#c792ea", "#ff8a65", "#4dd0e1", "#ff5d5d", "#9e9e9e"];

/** Keep levels: what happens to files. Everything here is editable. */
function KeepLevels({ app }) {
  const cfg = app.keepCfg;
  const [d, setD] = useState(null);
  useEffect(() => { if (cfg) setD(JSON.parse(JSON.stringify(cfg))); }, [cfg]);
  if (!d) return null;
  const dirty = JSON.stringify(d) !== JSON.stringify(cfg);
  const setL = (i, patch) => setD({ ...d, levels: d.levels.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const opts = [{ value: "", label: "No suggestion" }, ...d.levels.map((l) => ({ value: l.key, label: l.label }))];
  const save = async () => { try { app.setKeepCfg(await api.put("/api/keep", d)); app.toast("Keep levels saved"); } catch (e) { app.toast(e.message); } };
  const counts = (k) => app.videos.filter((v) => v.keep === k).length;
  return (
    <div className="panel">
      <h3>Keep levels</h3>
      <p className="hint">Decides what happens to each video's file. Rename them, change colours and qualities, add your own.</p>
      <div className="kl-list">
        {d.levels.map((l, i) => (
          <div key={i} className="kl-row" style={{ "--kc": l.color }}>
            <button className="kl-sw" title="Colour" onClick={() => setL(i, { color: SWATCH[(SWATCH.indexOf(l.color) + 1) % SWATCH.length] })} />
            <input className="set-in" value={l.label} onChange={(e) => setL(i, { label: e.target.value })} />
            <Select value={l.file ? "file" : "nofile"} onChange={(x) => setL(i, { file: x === "file", quality: x === "file" ? l.quality || "720" : null })}
              options={[{ value: "file", label: "File" }, { value: "nofile", label: "No file" }]} />
            {l.file ? <Select value={l.quality || "720"} onChange={(x) => setL(i, { quality: x })} options={QUALS} /> : <span className="kl-na">—</span>}
            <label className="check" title="Protected: never suggested for deletion or shrinking"><input type="checkbox" checked={!!l.protect} onChange={(e) => setL(i, { protect: e.target.checked })} />Protect</label>
            <span className="mono kl-n">{counts(l.key)}</span>
            <button className="bicon" title={l.key === "reject" ? "“Not for me” can't be removed" : "Remove level"} disabled={l.key === "reject" || counts(l.key) > 0}
              onClick={() => setD({ ...d, levels: d.levels.filter((_, j) => j !== i), map: Object.fromEntries(Object.entries(d.map).map(([k, v]) => [k, v === l.key ? "" : v])) })}><Icon n="trash" /></button>
          </div>
        ))}
        <button className="btn ghost" onClick={async () => { const name = await ask.prompt("Name of the new level", "", { placeholder: "e.g. Keep, low quality", ok: "Add" }); if (name) setD({ ...d, levels: [...d.levels.slice(0, -1), { key: name.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 20) || `lvl${d.levels.length}`, label: name, color: SWATCH[d.levels.length % SWATCH.length], file: true, quality: "480" }, d.levels[d.levels.length - 1]] }); }}><Icon n="plus" />Add a level</button>
      </div>
      <div className="dsec">Rating suggests a level</div>
      <div className="kl-map">
        {[["fav", "♥ Favourite"], ["5", "★★★★★"], ["4", "★★★★"], ["3", "★★★"], ["2", "★★"], ["1", "★"]].map(([k, lab]) => (
          <div key={k}><span>{lab}</span><Select value={d.map[k] || ""} onChange={(x) => setD({ ...d, map: { ...d.map, [k]: x } })} options={opts} /></div>
        ))}
      </div>
      <div className="set-row">
        <div><b>After rating</b><p>Suggested levels can wait for your OK (shown dashed), or be set straight away.</p></div>
        <Select value={d.suggest} onChange={(x) => setD({ ...d, suggest: x })} options={[{ value: "show", label: "Suggest, I confirm" }, { value: "apply", label: "Set it automatically" }]} />
      </div>
      <div className="set-row">
        <div><b>When a level means “no file”</b><p>e.g. you rate a downloaded video 3★ → Link only. “To delete” lists it in Storage analyser, where you can clip the parts you want and then delete the file.</p></div>
        <Select value={d.downgrade} onChange={(x) => setD({ ...d, downgrade: x })} options={[{ value: "ask", label: "Put it in To delete (I delete it)" }, { value: "auto", label: "Delete the file at once" }, { value: "never", label: "Never touch files" }]} />
      </div>
      <div className="set-row">
        <div><b>Link health</b><p>Weekly check of Link-only and protected links, so you hear early when a page dies.{app.jobs.health?.at ? ` Last: ${app.jobs.health.at}.` : ""}</p></div>
        <button className="btn ghost" onClick={async () => { await api.post("/api/keep/health"); app.toast("Checking links in the background…"); }}>Check now</button>
      </div>
      <div className="set-acts">
        <button className="btn ghost" disabled={!dirty} onClick={() => setD(JSON.parse(JSON.stringify(cfg)))}>Revert</button>
        <button className="btn primary" disabled={!dirty} onClick={save}>Save</button>
      </div>
    </div>
  );
}

/** PIN lock. Note: hides the app; the files on disk are not encrypted. */
function PinPanel({ app }) {
  const p = app.pinInfo;
  const change = async (remove) => {
    const old = p.set ? await ask.prompt("Current PIN", "", { placeholder: "••••", ok: "Next" }) : "";
    if (p.set && old == null) return;
    const pin = remove ? "" : await ask.prompt(p.set ? "New PIN (4–8 digits)" : "Choose a PIN (4–8 digits)", "", { placeholder: "••••", ok: "Save" });
    if (!remove && !pin) return;
    try { app.setPinInfo(await api.post("/api/pin/set", { old, pin })); app.toast(remove ? "PIN removed" : "PIN saved · Ctrl L locks any time"); }
    catch (e) { app.toast(e.message); }
  };
  return (
    <div className="panel">
      <h3>PIN lock</h3>
      <p className="hint">Asks for a PIN when Afterhours opens, after you've been away, or when you press <kbd>Ctrl L</kbd>. It hides the app; it doesn't encrypt the files on disk.</p>
      <div className="set-row">
        <div><b>{p.set ? "PIN is on" : "No PIN"}</b></div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn" onClick={() => change(false)}>{p.set ? "Change PIN" : "Set a PIN"}</button>
          {p.set && <button className="btn ghost" onClick={() => change(true)}>Remove</button>}
          {p.set && <button className="btn ghost" onClick={() => app.lock()}>Lock now</button>}
        </div>
      </div>
      {p.set && (
        <div className="set-row">
          <div><b>Lock after being away</b></div>
          <Select value={String(p.idle_min)} onChange={async (x) => app.setPinInfo(await api.post("/api/pin/set", { old: await ask.prompt("Current PIN", "", { placeholder: "••••" }), pin: undefined, idle_min: +x }))}
            options={[{ value: "0", label: "Never" }, { value: "5", label: "5 minutes" }, { value: "15", label: "15 minutes" }, { value: "30", label: "30 minutes" }, { value: "60", label: "1 hour" }]} />
        </div>
      )}
    </div>
  );
}

/** Phase 3: transcripts + visual fingerprint, all on this laptop. */
function Visual({ app }) {
  const vis = app.jobs.visual || {};
  return (
    <div className="panel">
      <h3>Visual fingerprint</h3>
      <p className="hint">12 frames per download (the thumbnail for links), made on this laptop. Powers “Looks like”, duplicate finding and search by description.</p>
      <div className="set-row"><div><b>Status</b></div><span className="hint-s" style={{ margin: 0 }}>{vis.running ? `Working · ${vis.done}/${vis.total}` : "Up to date"}</span></div>
    </div>
  );
}

function ReviewPrefs({ app }) {
  const [order, setOrder] = useState(() => localStorage.getItem("ah-review-order") || "match");
  const [days, setDays] = useState(null);
  useEffect(() => { api.get("/api/settings").then((s) => setDays(String(s.later_return_days || "0"))); }, []);
  return (
    <div className="panel">
      <h3>Review &amp; Watch later</h3>
      <div className="set-row"><div><b>Review order</b><p>Also changeable on the Review screen itself. The order stays steady while you rate.</p></div>
        <Select value={order} onChange={(x) => { setOrder(x); localStorage.setItem("ah-review-order", x); app.toast("Saved"); }} options={REVIEW_ORDERS} /></div>
      {days !== null && <div className="set-row"><div><b>Watch later brings videos back</b><p>What L (Watch later) does. The ▾ next to the button lets you choose each time.</p></div>
        <Select value={days} onChange={async (x) => { setDays(x); await api.put("/api/settings", { later_return_days: x }); app.toast("Saved"); }}
          options={[{ value: "0", label: "Only when I bring them back" }, { value: "1", label: "After a day" }, { value: "7", label: "After a week" }, { value: "30", label: "After a month" }]} /></div>}
      <div className="set-row"><div><b>Parked now</b><p>{app.stats.later || 0} videos in Watch later.</p></div>
        <button className="btn" onClick={() => app.go("later")}><Icon n="later" />Open Watch later</button></div>
    </div>
  );
}

/** Backup / restore / find video files: everything needed to move to another laptop. */
export function MovePanel({ app }) {
  const [st, setSt] = useState(null);
  const [info, setInfo] = useState(null);
  const load = () => api.get("/api/backup").then(setSt);
  useEffect(() => { load(); shell?.appInfo?.().then(setInfo); }, []);
  useEffect(() => { if (!st?.state.running) return; const t = setInterval(load, 800); return () => clearInterval(t); }, [st?.state.running]);
  if (!st) return null;
  const b = st.state;
  const GB = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${Math.round(n / 1e6)} MB`);
  const exportIt = async () => {
    const folder = await shell?.pickFolder({ title: "Where should the backup go? (e.g. a USB drive)" });
    if (!folder) return;
    try { await api.post("/api/backup/export", { folder }); load(); } catch (e) { app.toast(e.message); }
  };
  const restore = async () => {
    const file = await shell?.pickFile({ title: "Choose an Afterhours backup", filters: [{ name: "Afterhours backup", extensions: ["zip"] }] });
    if (!file) return;
    let m;
    try { m = await api.post("/api/backup/inspect", { file }); } catch (e) { app.toast(e.message); return; }
    const ok = await ask.confirm(`Restore the backup from ${m.made}?`, {
      note: `${m.videos} videos (${m.rated} rated, ${m.files} with files). It replaces the library on this laptop; the current one is kept in data\backups. Afterhours restarts.`,
      ok: "Restore and restart", danger: st.videos > 0,
    });
    if (!ok) return;
    try { await api.post("/api/backup/restore", { file }); app.toast("Restarting…"); setTimeout(() => shell?.relaunch(), 600); } catch (e) { app.toast(e.message); }
  };
  const relink = async () => {
    const folder = await shell?.pickFolder({ title: "Choose the folder you copied your videos into" });
    if (!folder) return;
    app.toast("Looking for your video files…");
    const r = await api.post("/api/backup/relink", { folder });
    app.toast(`Found ${r.found} files${r.still_missing ? ` · ${r.still_missing} still missing` : ""}`);
    load(); app.loadVideos(); app.loadStats();
  };
  return (
    <div className="panel" id="move-panel">
      <h3>Move to another laptop</h3>
      <p className="hint">Three steps. 1) Make a backup here. 2) Copy the backup and your <b>Afterhours</b> videos folder to the new laptop (USB drive). 3) There: install Afterhours, Restore the backup, then Find my video files.</p>
      <div className="set-row">
        <div><b>1 · Make a backup</b><p>Library, ratings, notes, themes, thumbnails, bot context. Not the videos (copy that folder yourself) and not the AI models (downloaded again by themselves).</p></div>
        <button className="btn" disabled={b.running || !shell} onClick={exportIt}>{b.running ? `Backing up ${b.done}/${b.total}` : "Make a backup…"}</button>
      </div>
      {b.running && <div className="bar"><i style={{ width: `${(b.done / Math.max(1, b.total)) * 100}%` }} /></div>}
      {!b.running && b.file && <p className="hint-s">Saved: <span className="mono">{b.file}</span> ({GB(b.size)})</p>}
      {b.error && <p className="hint-s" style={{ color: "var(--bad)" }}>{b.error}</p>}
      <div className="set-row">
        <div><b>2 · Restore a backup</b><p>On the new laptop. Replaces this laptop's library (the current one is kept in a safety copy).</p></div>
        <button className="btn ghost" disabled={!shell} onClick={restore}>Restore…</button>
      </div>
      <div className="set-row">
        <div><b>3 · Find my video files</b><p>{st.missing ? <><b style={{ color: "var(--warn)" }}>{st.missing}</b> videos have a file the app can't find. Point it at the folder you copied them into; it matches them by file name.</> : "All video files are where the library expects them."}</p></div>
        <button className="btn ghost" disabled={!shell} onClick={relink}>Find my video files…</button>
      </div>
      {info && <p className="hint-s">Version {info.version} · {info.packaged ? "installed app" : "developer run"} · data in <span className="mono">{info.data}</span></p>}
    </div>
  );
}

/** Videos saved by hand in a browser: which folder the Downloads tray watches. */
function DlWatchRow({ app }) {
  const [d, setD] = useState(null);
  useEffect(() => { api.get("/api/dlwatch").then(setD).catch(() => {}); }, []);
  if (!d) return null;
  const set = async (b) => { try { setD({ ...d, ...(await api.post("/api/dlwatch/settings", b)) }); app.toast("Saved"); } catch (e) { app.toast(e.message); } };
  return (
    <div className="set-row">
      <div><b>Watch my Downloads folder</b><p>Videos you save by hand in any browser show up in the Downloads tray as “New video found”. Nothing is added unless you press Add.</p></div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
        <label className="check"><input type="checkbox" checked={!!d.on} onChange={(e) => set({ on: e.target.checked })} />On</label>
        <EditText className="set-in" key={d.dir} value={d.dir} onSave={(x) => x.trim() && x.trim() !== d.dir && set({ dir: x.trim() })} />
      </div>
    </div>
  );
}

export default function Settings({ app }) {
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState("");
  const [uiZoom, setUiZoom] = useState(1);
  const [sec, setSec] = useState(() => localStorage.getItem("ah-settings-sec") || "look");
  const [find, setFind] = useState("");
  useEffect(() => { api.get("/api/settings").then(setS); }, []);
  useEffect(() => { shell?.uiZoom?.().then(setUiZoom); return shell?.onUiZoom?.(setUiZoom); }, []);
  if (!s) return <section className="screen on"><div className="top"><h1>Settings</h1></div></section>;
  const dirs = JSON.parse(s.scan_dirs || "[]");
  const save = async (patch) => { setS(await api.put("/api/settings", patch)); app.toast("Saved"); };
  const run = async (label, fn) => { setBusy(label); try { app.toast(await fn()); } catch (e) { app.toast(e.message); } setBusy(""); app.loadVideos(); app.loadStats(); };
  const T = app.tweaks;

  const text = (k, label, hint) => ( // plain function: see Detail.jsx
    <div className="set-row">
      <div><b>{label}</b>{hint && <p>{hint}</p>}</div>
      <input className="set-in" defaultValue={s[k]} onBlur={(e) => e.target.value !== s[k] && save({ [k]: e.target.value })} />
    </div>
  );
  const program = (k, label) => (
    <div className="set-row">
      <div><b>{label}</b></div>
      <div className="path-in">
        <input className="set-in mono" key={s[k]} defaultValue={s[k]} onBlur={(e) => e.target.value !== s[k] && save({ [k]: e.target.value })} />
        {shell?.pickFile && <button className="btn" onClick={async () => { const f = await shell.pickFile({ title: `Find ${label}`, start: s[k] }); if (f) save({ [k]: f }); }}>Browse…</button>}
      </div>
    </div>
  );
  const addScan = async () => {
    const f = shell?.pickFolder ? await shell.pickFolder({ title: "Add a folder to look for videos in" }) : await ask.prompt("Folder path");
    if (f && !dirs.includes(f)) save({ scan_dirs: JSON.stringify([...dirs, f]) });
  };

  const looks = (
    <div className="panel">
      <h3>Look &amp; feel</h3>
      <div className="lab-s">Accent</div>
      <div className="acc-sw">{app.ACCENTS.map(([c], i) => <button key={c} style={{ background: c }} className={(T.acc ?? 0) === i ? "on" : ""} onClick={() => app.setTweaks({ ...T, acc: i })} />)}</div>
      <div className="lab-s">Density</div>
      <div className="opts">{[["", "Roomy"], ["dense", "Compact"]].map(([v, l]) => <button key={l} className={(T.dense || "") === v ? "on" : ""} onClick={() => app.setTweaks({ ...T, dense: v })}>{l}</button>)}</div>
      <div className="lab-s">App size (Ctrl + / Ctrl − on any screen except Browser · Ctrl 0 resets)</div>
      <div className="opts">{[[0.8, "80%"], [0.9, "90%"], [1, "100%"], [1.1, "110%"], [1.2, "120%"]].map(([z, l]) => <button key={l} className={Math.abs(uiZoom - z) < 0.01 ? "on" : ""} onClick={() => shell?.uiZoom(z).then(setUiZoom)}>{l}</button>)}</div>
      <div className="lab-s">Card size</div>
      <div className="opts">{[["small-cards", "Small"], ["", "Medium"], ["big-cards", "Large"]].map(([v, l]) => <button key={l} className={(T.card || "") === v ? "on" : ""} onClick={() => app.setTweaks({ ...T, card: v })}>{l}</button>)}</div>
      <div className="lab-s">Key bar at the bottom</div>
      <div className="opts">{[[true, "Show"], [false, "Hide"]].map(([v, l]) => <button key={l} className={app.showKeys === v ? "on" : ""} onClick={() => app.setShowKeys(v)}>{l}</button>)}</div>
      <p className="hint-s">Saved in your library, so it stays after closing and moves with a backup.</p>
    </div>
  );
  const keys = (
    <div className="panel">
      <h3>Keyboard</h3>
      <div className="keys">
        {[["Ctrl K", "Search & commands"], ["Ctrl Shift F", "Find in what's said / shown"], ["Ctrl B", "Browser"], ["Ctrl Z", "Undo last edit"], ["Ctrl L", "Lock"], ["Ctrl Shift R", "Restart Afterhours"], ["1 – 5", "Keep & rate (Review)"], ["D", "Not for me (Review)"], ["L", "Watch later (Review)"], ["F", "Favourite (Review)"], ["Space", "Play in VLC (Review)"], ["← →", "Previous / next (Review)"], ["Ctrl T / Ctrl W", "New / close browser tab"], ["Ctrl + / − / 0", "Zoom: website on Browser, app elsewhere"], ["Ctrl [ / Ctrl ]", "Hide menu / side panel"], ["F11", "Full-screen browsing"], ["Esc", "Close panels"]].map(([k, l]) => <div key={k}><kbd>{k}</kbd><span>{l}</span></div>)}
      </div>
    </div>
  );
  const folders = (
    <div className="panel">
      <h3>Folders &amp; programs</h3>
      <p className="hint">If downloads from a site start failing, press “Update yt-dlp” first.</p>
      <div className="set-row">
        <div><b>Folders to look for videos</b><p>Where the app finds files you already have.</p></div>
        <div className="scan-list">
          {dirs.map((d) => (
            <div key={d} className="scan-item"><Icon n="folder" /><span className="mono">{d}</span>
              <button className="bicon" title="Stop looking here" onClick={() => save({ scan_dirs: JSON.stringify(dirs.filter((x) => x !== d)) })}><Icon n="x" /></button></div>
          ))}
          <button className="btn ghost" onClick={addScan}><Icon n="plus" />Add folder</button>
        </div>
      </div>
      {program("vlc_path", "VLC")}
      {program("chrome_path", "Chrome")}
      {text("chrome_profile", "Chrome profile for “Open in Chrome”")}
      <div className="set-acts">
        <button className="btn" disabled={!!busy} onClick={() => run("scan", async () => { const r = await api.post("/api/rescan"); return `Re-linked ${r.relinked} · missing ${r.missing}`; })}><Icon n="folder" />{busy === "scan" ? "Scanning…" : "Rescan folders"}</button>
        <button className="btn" disabled={!!busy} onClick={() => run("imp", async () => { const r = await api.post("/api/import"); return `Added ${r.added} new · matched ${r.files_matched} files · blocked ${r.blocked}`; })}>{busy === "imp" ? "Importing…" : "Re-import Excel catalog"}</button>
        <a className="btn" href={`${api.base}/api/export.xlsx`} download>Export to Excel</a>
        <button className="btn" disabled={!!busy} onClick={() => run("ytdlp", async () => { const r = await api.post("/api/ytdlp/update"); return r.ok ? `yt-dlp is now ${r.version}` : "Update failed"; })}><Icon n="dl" />{busy === "ytdlp" ? "Updating yt-dlp…" : "Update yt-dlp"}</button>
      </div>
    </div>
  );
  const downloads = (
    <div className="panel">
      <h3>Downloads &amp; suggestions</h3>
      <div className="set-row">
        <div><b>Download quality</b><p>Single downloads always ask with real sizes. This is used for bulk downloads and as the pre-selected choice.</p></div>
        <Select value={s.download_quality || "1080"} onChange={(x) => save({ download_quality: x })}
          options={[{ value: "best", label: "Best available" }, { value: "1080", label: "Up to 1080p" }, { value: "720", label: "Up to 720p (about ⅓ the size)" }, { value: "480", label: "Up to 480p (smallest watchable)" }, { value: "smallest", label: "Smallest file" }]} />
      </div>
      {text("pool_days", "Keep weak suggestions for (days)", "Suggestions that aren't strong are cleared after this many days. Strong ones and your basket stay.")}
      <DlWatchRow app={app} />
    </div>
  );
  const SECTIONS = [
    { id: "look", icon: "gear", label: "Look & keys", words: "appearance accent colour color theme density compact roomy size zoom card keyboard shortcuts keys restart", body: <>{looks}{keys}</> },
    { id: "review", icon: "review", label: "Review & Watch later", words: "review order sort shuffle later watch later snooze park bring back", body: <ReviewPrefs app={app} /> },
    { id: "transcripts", icon: "mic", label: "Transcripts", words: "transcripts whisper speech queue order skip never redo subtitles vlc model threads", body: <TranscriptQueue app={app} /> },
    { id: "cats", icon: "lib", label: "Categories", words: "categories category sort organise organize group tags picture check words custom main", body: <CategorySettings app={app} /> },
    { id: "ai", icon: "spark", label: "Taste & AI", words: "visual fingerprint clip looks like bot context brain taste", body: <><Visual app={app} /><BotContext app={app} /></> },
    { id: "storage", icon: "disk", label: "Storage & keep levels", words: "storage disk space keep levels quality shrink delete files analyser", body: <><Storage app={app} /><KeepLevels app={app} /></> },
    { id: "files", icon: "folder", label: "Folders & downloads", words: "folders programs vlc chrome scan rescan import excel export yt-dlp download quality organise organize suggestions", body: <>{folders}{downloads}<Organize app={app} /></> },
    { id: "privacy", icon: "info", label: "Privacy & lock", words: "pin lock privacy password", body: <PinPanel app={app} /> },
    { id: "backup", icon: "save", label: "Backup & move", words: "backup restore move laptop relink find files", body: <MovePanel app={app} /> },
  ];
  const ql = find.trim().toLowerCase();
  const shown = SECTIONS.filter((x) => !ql || `${x.label} ${x.words}`.toLowerCase().includes(ql));
  const cur = shown.find((x) => x.id === sec) || shown[0] || SECTIONS[0];

  return (
    <section className="screen on">
      <div className="top">
        <div><h1>Settings</h1><div className="sub">Everything is stored in <span className="mono">private-library\data</span> on this laptop.</div></div>
        {shell?.relaunch && <button className="btn" title="Close and reopen Afterhours (Ctrl Shift R). Use it after an update." onClick={() => shell.relaunch()}><Icon n="reload" />Restart Afterhours</button>}
      </div>
      <div className="set-layout">
        <nav className="set-nav">
          <div className="search"><Icon n="search" size={14} /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a setting…" /></div>
          {shown.map((x) => <button key={x.id} className={cur.id === x.id ? "on" : ""} onClick={() => { setSec(x.id); localStorage.setItem("ah-settings-sec", x.id); }}><Icon n={x.icon} />{x.label}</button>)}
          {!shown.length && <p className="hint-s">No setting matches “{find}”.</p>}
        </nav>
        <div className="set-body">{cur.body}</div>
      </div>
    </section>
  );
}
