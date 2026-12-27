import { useEffect, useMemo, useRef, useState } from "react";
import Thumb from "../components/Thumb";
import Card from "../components/Card";
import { Icon } from "../components/Icons";
import { api, fmt } from "../api";
import { Select, ask } from "../components/ui";
import { CustomCell } from "../components/Editors";
import { CategoryBrowser } from "../components/Categories";
import LibTools from "../components/LibTools";
import Match from "../components/Match";
import { KeepPill } from "../components/Keep";
import { decisionOf, decisionKeys } from "../components/VideoPanel";
import TypeAdd from "../components/TypeAdd";
import useGridKeys from "../components/useGridKeys";

const CORE_COLS = [
  ["thumb", ""], ["favorite", "♥"], ["id", "ID"], ["title", "Title"], ["category", "Category"], ["tags", "Tags"], ["site", "Site"],
  ["match", "Match"], ["seen_count", "Seen"], ["watch_pct", "Watched"], ["kind", "Type"], ["keep", "Keep"], ["duration", "Length"], ["rating", "Rating"], ["status", "Decision"], ["local", "On disk"], ["last_visit", "Last visit"],
  ["times_opened", "Opened"], ["performers", "Performers"], ["studio", "Studio"], ["series", "Series"], ["created_at", "Added"], ["source", "Source"], ["note", "Note"],
];
const DEFAULT_W = { seen_count: 70, watch_pct: 86, match: 80, keep: 118, kind: 92, created_at: 118, source: 112, thumb: 92, favorite: 52, id: 72, title: 360, category: 150, tags: 260, site: 130, duration: 84, rating: 104, status: 130, local: 80, last_visit: 112, times_opened: 84, performers: 180, studio: 150, note: 240 };
const SRC = { excel: "Excel import", pasted: "Pasted link", disk: "Found on disk", browser: "Browser", download: "Downloaded", chrome: "Chrome", opera: "Opera" };
const isNew = (v) => v.source !== "excel" && v.created_at && Date.now() - new Date(v.created_at.replace(" ", "T")).getTime() < 3 * 864e5;
const KINDS = [["all", "Everything"], ["file", "Files"], ["link", "Links"]];
const DEFAULT_HIDDEN = ["times_opened", "performers", "studio", "note", "source", "local", "keep"];
const TYPES = [["Text", "Aa"], ["Number", "#"], ["Stars", "★"], ["Yes/No", "◐"], ["Date", "31"], ["Dropdown", "▾"], ["Tags", "#a"], ["Link", "↗"]];
const SORTS = [
  { value: "new", label: "Newest added", key: "created_at", dir: -1 }, { value: "old", label: "Oldest added", key: "created_at", dir: 1 },
  { value: "rating", label: "Highest rated", key: "rating", dir: -1 }, { value: "match", label: "Best match", key: "match", dir: -1 },
  { value: "long", label: "Longest", key: "duration", dir: -1 }, { value: "short", label: "Shortest", key: "duration", dir: 1 },
  { value: "title", label: "Title A–Z", key: "title", dir: 1 }, { value: "id", label: "ID", key: "id", dir: 1 },
  { value: "listed", label: "Recently added to this list", key: "_listed", dir: -1 },
];

function matches(v, s, cfg, scope, fullId) {
  const d = decisionOf(v, cfg);
  if (s.dec ? d !== s.dec : d === "reject" && !(scope?.folder)) return false;
  if (!(scope?.folder === fullId) && fullId && (v.folders || []).includes(fullId) && !s.folder) return false; // teasers stay out of the mix
  if (scope?.list === "watchlist" && !v.wl_at) return false;
  if (scope?.folder && !(v.folders || []).includes(scope.folder)) return false;
  if (s.list === "watchlist" && !v.wl_at) return false;
  if (s.list === "later" && !v.later_at) return false;
  if (s.list === "fav" && !v.favorite) return false;
  if (s.folder && !(v.folders || []).includes(s.folder)) return false;
  if (s.category && v.category !== s.category && !(v.cats || []).some((c) => c.c === s.category)) return false; // main or any
  if (s.site && v.site !== s.site) return false;
  if (s.fav === "yes" && !v.favorite) return false;
  if (s.status && v.status !== s.status) return false; // old saved views
  if (s.recent === "yes" && (v.source === "excel" || !v.source)) return false;
  if (s.src === "nolink" ? !(v.local && !v.url) : s.src && v.source !== s.src) return false;
  if (s.minRating && (v.rating || 0) < s.minRating) return false;
  if (s.minMatch && !((v._m ?? -1) >= s.minMatch)) return false;
  if (s.len) {
    const [lo, hi] = s.len.split("-").map(Number), dd = (v.duration || 0) / 60;
    if (!v.duration || dd < lo || (hi && dd >= hi)) return false;
  }
  if (s.q) {
    const hay = `${v.id} ${v.title} ${v.tags.join(" ")} ${v.performers || ""} ${v.studio || ""} ${v.note || ""} ${v.site} ${v.file_name || ""} ${(v.cats || []).map((c) => c.c).join(" ")} ${JSON.stringify(v.custom)}`.toLowerCase();
    if (!s.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  if (s.series && v.series !== s.series) return false;
  return true;
}

function FieldModal({ app, onClose }) {
  const [name, setName] = useState("");
  const [type, setType] = useState("Text");
  const [opts, setOpts] = useState("");
  const add = async () => {
    const n = name.trim() || "New field";
    const fields = await api.post("/api/fields", { name: n, type, options: type === "Dropdown" ? opts.split(",").map((s) => s.trim()).filter(Boolean) : [] });
    app.setFields(fields);
    app.toast(`Field “${n}” added to every video`);
    onClose();
  };
  return (
    <div className="modal on" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog">
        <h3>Add a field</h3>
        <label>Name</label>
        <input type="text" autoFocus value={name} placeholder="e.g. Mood, Watch again, Rewatch count" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <label>Type</label>
        <div className="types">
          {TYPES.map(([t, g]) => <button key={t} className={t === type ? "on" : ""} onClick={() => setType(t)}><b>{g}</b>{t}</button>)}
        </div>
        {type === "Dropdown" && <><label>Options (comma separated, you can add more later)</label><input type="text" value={opts} onChange={(e) => setOpts(e.target.value)} placeholder="Chill, Intense, Story" /></>}
        <div className="end"><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={add}>Add field</button></div>
      </div>
    </div>
  );
}

/** Library, and the same screen scoped to the Watchlist or one folder (each keeps its own filters and selection). */
export default function Library({ app, active, scope }) {
  const { videos, fields } = app;
  const sk = scope?.list ? "wl" : scope?.folder ? `f${scope.folder}` : "lib";
  const fullId = (app.folders || []).find((f) => f.kind === "full")?.id;
  const folder = scope?.folder ? (app.folders || []).find((f) => f.id === scope.folder) : null;
  const [spec, setSpec] = useState({});
  const [mode, setMode] = useState(() => localStorage.getItem(`ah-${sk}-mode`) || (sk === "lib" ? localStorage.getItem("ah-lib-mode") || "grid" : "grid"));
  const [hidden, setHidden] = useState(() => JSON.parse(localStorage.getItem("ah-lib-hidden") || JSON.stringify(DEFAULT_HIDDEN)));
  const [sortV, setSortV] = useState(() => localStorage.getItem(`ah-${sk}-sort`) || (scope ? "listed" : "new"));
  const [sort, setSort] = useState(null); // a clicked table column overrides the Sort menu
  const [kind, setKind] = useState(() => localStorage.getItem(`ah-${sk}-kind`) || "all");
  useEffect(() => { localStorage.setItem(`ah-${sk}-kind`, kind); localStorage.setItem(`ah-${sk}-sort`, sortV); localStorage.setItem(`ah-${sk}-mode`, mode); }, [kind, sortV, mode, sk]);
  const kindOk = (v) => kind === "all" || (kind === "file" ? v.local : !v.local);
  const [order, setOrder] = useState(() => JSON.parse(localStorage.getItem("ah-lib-order") || "[]"));
  const [widths, setWidths] = useState(() => JSON.parse(localStorage.getItem("ah-lib-widths") || "{}"));
  const [dragCol, setDragCol] = useState(null);
  const [sel, setSel] = useState(new Set());
  const [focus, setFocus] = useState(null);
  const [limit, setLimit] = useState(150);
  const [colMenu, setColMenu] = useState(false);
  const [addField, setAddField] = useState(false);
  const [tools, setTools] = useState(null);
  const [bulkPick, setBulkPick] = useState(null); // "folder" | "cat" while choosing in the bulk bar
  const [teasers, setTeasers] = useState(null); // Find full version: short links to look through
  const [ibHit, setIbHit] = useState(null); // same search, but in the Inbox (those aren't in the Library)
  useEffect(() => {
    const q = (spec.q || "").trim();
    if (q.length < 2) { setIbHit(null); return undefined; }
    let dead = false;
    const t = setTimeout(() => {
      const done = (r) => { if (!dead) setIbHit(r); };
      if (/^v\d+$/i.test(q)) api.get(`/api/videos/${q}`).then((v) => done(v && v.inbox ? { total: 1, items: [v] } : { total: 0, items: [] })).catch(() => done(null));
      else api.get(`/api/inbox?q=${encodeURIComponent(q)}&limit=8`).then(done).catch(() => done(null));
    }, 300);
    return () => { dead = true; clearTimeout(t); };
  }, [spec.q]);
  const box = useRef(null);
  const sites = useMemo(() => [...new Set(videos.map((v) => v.site))].sort(), [videos]);
  const siteCount = useMemo(() => { const st = {}; videos.forEach((v) => { if (v.status !== "rejected") st[v.site] = (st[v.site] || 0) + 1; }); return st; }, [videos]);
  const allCats = useMemo(() => {
    const c = {};
    videos.forEach((v) => { if (v.status !== "rejected") new Set([v.category, ...(v.cats || []).map((x) => x.c)]).forEach((n) => { if (n) c[n] = (c[n] || 0) + 1; }); });
    return Object.entries(c).sort((a, b) => b[1] - a[1]);
  }, [videos]);
  const sitesByCount = useMemo(() => [...sites].sort((a, b) => (siteCount[b] || 0) - (siteCount[a] || 0)), [sites, siteCount]);

  // A saved view or a "See all" link opens here with its filters
  useEffect(() => { if (app.libView && !scope) { setSpec(app.libView.spec || {}); app.setLibView(null); } }, [app.libView]); // eslint-disable-line
  useEffect(() => localStorage.setItem("ah-lib-hidden", JSON.stringify(hidden)), [hidden]);
  useEffect(() => localStorage.setItem("ah-lib-order", JSON.stringify(order)), [order]);
  useEffect(() => localStorage.setItem("ah-lib-widths", JSON.stringify(widths)), [widths]);
  useEffect(() => { if (active) app.setModal(addField || !!tools); }, [addField, tools]); // eslint-disable-line

  const listedAt = (v) => (scope?.list ? v.wl_at : scope?.folder ? String((v.folders || []).indexOf(scope.folder)) : v.created_at) || "";
  const rows = useMemo(() => {
    const askIds = app.askList && !scope ? new Set(app.askList.ids) : null;
    const r = videos.filter((v) => !askIds || askIds.has(v.id)).map((v) => (spec.minMatch ? { ...v, _m: app.taste[v.id]?.m } : v)).filter((v) => kindOk(v) && matches(v, spec, app.keepCfg, scope, fullId));
    const so = sort || SORTS.find((x) => x.value === sortV) || SORTS[0];
    const k = so.key;
    const val = (v) => (k === "match" ? app.taste[v.id]?.m : k === "_listed" ? listedAt(v) : k === "tags" ? v.tags.length : k.startsWith("custom.") ? v.custom[k.slice(7)] : v[k]);
    return r.sort((a, b) => {
      const x = val(a), y = val(b);
      if (x == null || x === "") return 1;
      if (y == null || y === "") return -1;
      return (x > y ? 1 : x < y ? -1 : 0) * so.dir || a.id.localeCompare(b.id);
    });
  }, [videos, spec, sort, sortV, kind, app.keepCfg, app.taste, app.askList, scope, fullId]); // eslint-disable-line
  const ids = useMemo(() => rows.map((r) => r.id), [rows]);

  const set = (k, val) => { setSpec((s) => ({ ...s, [k]: val || undefined })); setLimit(150); };
  const allCols = [...CORE_COLS.map(([k, l]) => ({ k, l })), ...fields.map((f) => ({ k: `custom.${f.key}`, l: f.name, f }))];
  const rank = (k) => { const i = order.indexOf(k); return i < 0 ? 1000 + allCols.findIndex((c) => c.k === k) : i; };
  const shown = allCols.filter((c) => !hidden.includes(c.k)).sort((a, b) => (a.k === "thumb" ? -1 : b.k === "thumb" ? 1 : rank(a.k) - rank(b.k)));
  const moveCol = (from, to) => {
    if (from === to || from === "thumb" || to === "thumb") return;
    const keys = shown.map((c) => c.k).filter((k) => k !== from);
    keys.splice(keys.indexOf(to) + (rank(from) < rank(to) ? 1 : 0), 0, from);
    setOrder([...keys, ...allCols.map((c) => c.k).filter((k) => !keys.includes(k))]);
  };
  const resizeStart = (e, k) => {
    e.preventDefault(); e.stopPropagation();
    const th = e.currentTarget.parentElement, x0 = e.clientX, w0 = th.getBoundingClientRect().width;
    document.body.classList.add("col-resizing");
    const move = (m) => setWidths((w) => ({ ...w, [k]: Math.max(48, Math.round(w0 + m.clientX - x0)) }));
    const up = () => { document.body.classList.remove("col-resizing"); window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };
  const setSortCol = (k) => setSort((s) => ({ key: k, dir: s?.key === k ? -s.dir : 1 }));

  // ---------- actions on the selection (or the focused video) ----------
  const dk = decisionKeys(app.keepCfg);
  const bulk = async (body, msg, list) => {
    const xs = list || [...sel];
    await api.post("/api/bulk", { ids: xs, ...body });
    await app.loadVideos(); app.loadStats();
    if (msg) app.toast(msg.replace("N", xs.length));
  };
  const decideMany = async (key, list) => {
    const xs = list || [...sel];
    if (key === "reject") {
      if (xs.length > 1 && !(await ask.confirm(`Mark ${xs.length} videos as not for me?`, { note: "Downloaded files go to the Recycle Bin; links and ratings stay.", danger: true, ok: "Not for me" }))) return;
      xs.forEach((id) => app.setDecision(app.byId[id], "reject"));
    } else {
      for (const id of xs) await app.setDecision(app.byId[id], key, { quiet: xs.length > 1 });
      if (xs.length > 1) app.toast(`${xs.length} → ${key === "sort" ? "decision cleared" : app.keepCfg.levels.find((l) => l.key === key)?.label}`);
    }
  };
  const listMany = async (which, xs) => {
    if (xs.length === 1) { const v = app.byId[xs[0]]; if (v) await app.setList(v, which, !(which === "watchlist" ? v.wl_at : v.later_at)); return; }
    const allOn = xs.every((id) => (which === "watchlist" ? app.byId[id]?.wl_at : app.byId[id]?.later_at));
    await bulk({ action: allOn ? `un${which}` : which }, `${allOn ? "Took N off" : "Added N to"} ${which === "watchlist" ? "the watchlist" : "Watch later"}`, xs);
  };
  const acts = {
    k: (xs) => dk.keep && decideMany(dk.keep, xs), l: (xs) => dk.link && decideMany(dk.link, xs), x: (xs) => decideMany("reject", xs),
    w: (xs) => listMany("watchlist", xs), t: (xs) => listMany("later", xs),
    f: (xs) => (xs.length === 1 ? app.toggleFav(app.byId[xs[0]]) : bulk({ field: "favorite", value: 1 }, "Added N to favourites", xs)),
    g: () => setBulkPick("folder"), "/": () => setBulkPick("cat"),
    ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [String(n), (xs) => (xs.length === 1 ? app.rate(app.byId[xs[0]], n) : Promise.all(xs.map((id) => app.rate(app.byId[id], n, { quiet: true }))).then(() => app.toast(`Rated ${xs.length} · ${n}★`)))])),
  };
  const openOne = (id) => app.openDetail(id, ids);
  const toggleSel = useGridKeys({ active: active && !teasers, ids, focus, setFocus, box, onOpen: openOne, onPlay: (id) => { const v = app.byId[id]; if (v?.local) app.play(v); else { app.playOnOpen.current = true; openOne(id); } }, sel, setSel, acts, table: mode === "table" });

  const saveView = async () => {
    const name = await ask.prompt("Name this view", spec.q || spec.category || "My view", { note: "It appears under Saved views in the menu." });
    if (!name) return;
    app.setViews(await api.post("/api/views", { name, spec }));
    app.toast("Saved to the sidebar");
  };
  const fieldMenu = async (f) => {
    const a = await ask.prompt(`Rename field “${f.name}”`, f.name, { note: "Type DELETE to remove this field from all videos." });
    if (!a || a === f.name) return;
    if (a === "DELETE") {
      if (!(await ask.confirm(`Delete the field “${f.name}” and its values from every video?`, { danger: true, ok: "Delete field" }))) return;
      app.setFields(await api.del(`/api/fields/${f.key}`));
    } else app.setFields(await api.patch(`/api/fields/${f.key}`, { name: a }));
  };
  const folderMenu = async (x) => {
    if (x === "rename") { const n = await ask.prompt("Rename folder", folder.name); if (n) { try { await api.patch(`/api/folders/${folder.id}`, { name: n }); app.loadFolders(); } catch (e) { app.toast(e.message); } } }
    if (x === "delete" && await ask.confirm(`Delete the folder “${folder.name}”?`, { note: "Only the folder goes. The videos stay in your library.", danger: true, ok: "Delete folder" })) { await api.del(`/api/folders/${folder.id}`); app.loadFolders(); app.loadVideos(); app.go("library"); }
  };

  const colW = (k) => widths[k] || DEFAULT_W[k] || 150;
  const th = ({ k, l, f }) => (
    <th key={k} className={`${f ? "custom" : ""} ${dragCol === k ? "dragging" : ""}`} style={{ cursor: k === "thumb" ? "default" : "pointer" }}
      draggable={k !== "thumb"} onDragStart={(e) => { setDragCol(k); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setDragCol(null)}
      onDragOver={(e) => { if (dragCol && k !== "thumb") { e.preventDefault(); e.currentTarget.classList.add("drop"); } }}
      onDragLeave={(e) => e.currentTarget.classList.remove("drop")}
      onDrop={(e) => { e.currentTarget.classList.remove("drop"); moveCol(dragCol, k); setDragCol(null); }}
      onClick={() => k !== "thumb" && setSortCol(k)}
      title={k !== "thumb" ? "Click to sort · drag to move · drag the edge to resize" : undefined}>
      <span className="th-l">{l}{sort?.key === k ? (sort.dir > 0 ? " ↑" : " ↓") : ""}</span>
      {f && <button className="th-more" title="Rename or delete" onClick={(e) => { e.stopPropagation(); fieldMenu(f); }}>⋯</button>}
      {k !== "thumb" && <span className="col-grip" onMouseDown={(e) => resizeStart(e, k)} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => { e.stopPropagation(); setWidths((w) => { const n = { ...w }; delete n[k]; return n; }); }} />}
    </th>
  );
  const customVal = (v, f) => {
    const val = v.custom?.[f.key];
    if (val == null || val === "") return <span className="faint">—</span>;
    if (f.type === "Stars") return <span className="mini-stars ro">{"★".repeat(val)}<span className="faint">{"★".repeat(5 - val)}</span></span>;
    if (f.type === "Yes/No") return val ? "Yes" : "No";
    return Array.isArray(val) ? val.join(", ") : String(val);
  };

  const cell = (v, k) => {
    switch (k) {
      case "thumb": return <td key={k}><Thumb v={v} mini /></td>;
      case "id": return <td key={k} className="mono" style={{ color: "var(--muted)" }}>{v.id}</td>;
      case "title": return <td key={k} className="title-cell">{isNew(v) && <span className="new-chip">NEW</span>}{v.link_status === "dead" && <span className="dead-dot" title="Link looks dead" />}{v.title}</td>;
      case "seen_count": return <td key={k} className="mono" style={{ color: v.seen_count >= 2 ? "var(--accent)" : "var(--faint)" }} title={v.seen_first ? `First seen ${v.seen_first.slice(0, 10)} · last ${(v.seen_last || "").slice(0, 10)}` : ""}>{v.seen_count >= 2 ? `×${v.seen_count}` : "—"}</td>;
      case "watch_pct": return <td key={k} className="mono" style={{ color: v.watch_pct ? "var(--ink2)" : "var(--faint)" }}>{v.watch_pct ? `${Math.round(v.watch_pct * 100)}%` : "—"}</td>;
      case "match": return <td key={k}><Match s={app.taste[v.id]} /></td>;
      case "keep": return <td key={k}><KeepPill cfg={app.keepCfg} v={v} /></td>;
      case "kind": return <td key={k}>{v.local ? <span className="kind file" title={v.url ? "Downloaded file" : "Downloaded file · source link not found yet"}><Icon n="play" size={12} />File{!v.url && <i>no link</i>}</span> : <span className="kind link" title="Only a link, not downloaded"><Icon n="globe" size={12} />Link</span>}</td>;
      case "created_at": return <td key={k} className="mono" style={{ color: "var(--muted)" }}>{v.source === "excel" ? "first import" : (v.created_at || "").slice(5, 16).replace("-", "/")}</td>;
      case "source": return <td key={k} style={{ color: "var(--ink2)" }}>{SRC[v.source] || v.source || "—"}</td>;
      case "category": return <td key={k} style={{ color: "var(--ink2)" }}>{v.category}</td>;
      case "tags": return <td key={k} className="tags-cell" title={v.tags.join(", ")}>{v.tags.slice(0, 3).map((t) => <span key={t} className="pill">{t}</span>)}{v.tags.length > 3 && <span className="pill more">+{v.tags.length - 3}</span>}</td>;
      case "site": return <td key={k} style={{ color: "var(--ink2)" }}>{v.site}</td>;
      case "duration": return <td key={k} className="mono">{v.duration ? fmt(v.duration) : "—"}</td>;
      case "rating": return <td key={k}><span className="mini-stars ro">{"★".repeat(v.rating || 0)}<span className="faint">{"★".repeat(5 - (v.rating || 0))}</span></span></td>;
      case "status": { const d = decisionOf(v, app.keepCfg); const l = app.keepCfg?.levels.find((x) => x.key === d); return <td key={k}><span className={`st st-${d}`} style={l ? { color: l.color } : undefined}>{d === "sort" ? "Not decided" : l?.label || d}</span>{v.wl_at ? <span className="mini-list" title="Watchlist">WL</span> : null}{v.later_at ? <span className="mini-list" title="Watch later">later</span> : null}</td>; }
      case "local": return <td key={k}>{v.local ? <button className="ibtn soft" title="Play in VLC" onClick={() => app.play(v)}><Icon n="play" /></button> : <button className="ibtn soft" title="Download" onClick={() => app.download(v)}><Icon n="dl" /></button>}</td>;
      case "last_visit": return <td key={k} className="mono" style={{ color: "var(--muted)" }}>{v.last_visit?.slice(0, 10) || "—"}</td>;
      case "times_opened": return <td key={k} className="mono">{v.times_opened || 0}</td>;
      case "favorite": return <td key={k} className="fav-cell"><button className={`heart sm ${v.favorite ? "on" : ""}`} onClick={(e) => { e.stopPropagation(); app.toggleFav(v); }} title={v.favorite ? "Remove from favourites" : "Add to favourites"}><Icon n="heart" size={14} /></button></td>;
      case "series": return <td key={k} className="txt-cell" style={{ color: "var(--ink2)" }}>{v.series ? `${v.series}${v.part ? ` · ${v.part}` : ""}` : ""}</td>;
      default: return <td key={k} className="txt-cell" style={{ color: "var(--ink2)" }}>{v[k] || ""}</td>;
    }
  };

  const title = scope?.list ? "Watchlist" : folder ? folder.name : "Library";
  const sub = scope?.list ? "Want to watch soon · newest added first · W adds or removes"
    : folder?.kind === "full" ? "Short links you saved only to find the longer version. Kept out of Home and the main Library."
      : folder ? "Your folder · a video can be in several folders · files don't move"
        : "Click or Enter opens a video · ← → moves through this list · Space opens VLC · Ctrl V pastes new links";
  const filtersOn = Object.values(spec).some(Boolean);
  const levelOpts = (app.keepCfg?.levels || []).filter((l) => l.key !== app.keepCfg?.map?.fav).map((l) => ({ value: l.key, label: l.label }));
  const decOpts = [{ value: "", label: "Any (hide Not for me)" }, ...levelOpts, { value: "sort", label: "Not decided yet" }];
  const folderOpts = (app.folders || []).map((f) => ({ value: f.id, label: f.name, dot: f.color, hint: f.kind === "full" ? "built in" : `${f.n}` }));
  const catOpts = (app.cats?.taxonomy || []).map((c) => ({ value: c.name, label: c.name, group: c.group, hint: c.group }));
  return (
    <section className="screen on lib2">
      <div className="top">
        <div><h1>{title}</h1><div className="sub">{sub}</div></div>
        {folder && folder.kind !== "full" && <Select variant="btn" className="ghost-sel" value="" placeholder="Folder ▾" align="right" options={[{ value: "rename", label: "Rename…" }, { value: "delete", label: "Delete folder…" }]} onChange={folderMenu} />}
        <div className="kind-seg">
          {KINDS.map(([k, l]) => <button key={k} className={kind === k ? "on" : ""} onClick={() => { setKind(k); setLimit(150); }}>{k === "file" && <Icon n="play" size={12} />}{k === "link" && <Icon n="globe" size={12} />}{l}</button>)}
        </div>
        <div className="search lib-search"><Icon n="search" size={16} /><input placeholder="Search titles, categories, performers, notes…" value={spec.q || ""} onChange={(e) => set("q", e.target.value)} /></div>
        {!scope && <button className="btn primary" onClick={() => app.openAddLinks()} title="Or press Ctrl V anywhere"><Icon n="plus" />Add links</button>}
      </div>
      {ibHit?.total > 0 && (
        <div className="chrome-inbox ib-find">
          <div className="ib-find-h"><Icon n="inbox" size={16} /><span><b>{ibHit.total}</b> with “{spec.q}” {ibHit.total === 1 ? "is" : "are"} in the Inbox, not in this list. Click a name to open it.</span>
            <button className="btn" onClick={() => app.go("inbox", { q: spec.q })}>Show in Inbox</button></div>
          <div className="ib-find-list">
            {(ibHit.items || []).map((v) => (
              <button key={v.id} onClick={() => api.get(`/api/videos/${v.id}`).then((full) => app.openDetail(full.id, null, { [full.id]: full }))}><b>{v.id}</b>{v.title}</button>
            ))}
          </div>
        </div>
      )}
      {app.askList && !scope && (
        <div className="ask-banner"><Icon n="search" size={14} />Showing <b>{app.askList.ids.length}</b> results for “{app.askList.q}”
          <button className="btn ghost" onClick={() => app.openFind("ask", app.askList.q)}>Edit question</button>
          <button className="btn ghost" onClick={() => app.setAskList(null)}><Icon n="x" />Clear</button>
        </div>
      )}
      {folder?.kind === "full" && <FullVersionHelper app={app} folder={folder} teasers={teasers} setTeasers={setTeasers} />}
      {!teasers && <>
      <div className="lib-row">
        <Select variant="filter" className={spec.category ? "set" : ""} value={spec.category || ""} onChange={(x) => set("category", x)} searchable menuWidth={300}
          render={(o) => <>Category: <b>{o && o.value ? o.label : "any"}</b></>}
          options={[{ value: "", label: "Any category" }, ...allCats.map(([c, n]) => ({ value: c, label: c, hint: n }))]} />
        <Select variant="filter" className={spec.minRating ? "set" : ""} value={spec.minRating || ""} onChange={(x) => set("minRating", x ? +x : "")}
          render={(o) => <>Rating: <b>{o && o.value ? o.label : "any"}</b></>}
          options={[{ value: "", label: "Any" }, ...[5, 4, 3, 2, 1].map((n) => ({ value: n, label: `${"★".repeat(n)}${n < 5 ? " and up" : ""}` }))]} />
        <Select variant="filter" className={spec.dec ? "set" : ""} value={spec.dec || ""} onChange={(x) => set("dec", x)}
          render={(o) => <>Decision: <b>{o && o.value ? o.label : "any"}</b></>} options={decOpts} />
        <Select variant="filter" value={sort ? "" : sortV} onChange={(x) => { setSortV(x); setSort(null); }}
          render={(o) => <>Sort: <b>{sort ? "column" : o?.label || "Newest"}</b></>} options={SORTS.filter((x) => x.value !== "listed" || scope)} />
        <Select variant="filter" className={spec.site || spec.minMatch || spec.src || spec.len || spec.list || spec.folder ? "set" : ""} value="" placeholder="More filters" menuWidth={260} searchable
          render={() => <>More filters{[spec.site, spec.minMatch, spec.src, spec.len, spec.list, spec.folder].filter(Boolean).length ? <b> · {[spec.site, spec.minMatch, spec.src, spec.len, spec.list, spec.folder].filter(Boolean).length}</b> : null}</>}
          options={[
            ...sitesByCount.slice(0, 12).map((c) => ({ value: `site:${c}`, label: `Site: ${c}`, hint: siteCount[c] || 0 })),
            { value: "list:watchlist", label: "On the watchlist" }, { value: "list:later", label: "In Watch later" }, { value: "list:fav", label: "Favourites" },
            ...(app.folders || []).map((f) => ({ value: `folder:${f.id}`, label: `Folder: ${f.name}`, hint: f.n })),
            { value: "len:0-10", label: "Under 10 min" }, { value: "len:10-20", label: "10–20 min" }, { value: "len:20-40", label: "20–40 min" }, { value: "len:40-0", label: "Over 40 min" },
            { value: "match:75", label: "Match 75% and up" }, { value: "match:85", label: "Match 85% and up" },
            { value: "src:pasted", label: "Added via: pasted links" }, { value: "src:disk", label: "Added via: found on disk" }, { value: "src:browser", label: "Added via: Browser" }, { value: "src:opera", label: "Added via: Opera" }, { value: "src:nolink", label: "Files with no source link" },
            { value: "recent:yes", label: "Added in the last days" },
          ]}
          onChange={(x) => { const [k, ...r] = x.split(":"); const val = r.join(":"); const key = { site: "site", list: "list", folder: "folder", len: "len", match: "minMatch", src: "src", recent: "recent" }[k]; set(key, key === "minMatch" || key === "folder" ? +val : val); }} />
        {filtersOn && <button className="btn ghost lib-clear" onClick={() => setSpec({})}>Clear</button>}
        <span className="count">{rows.length} videos</span>
        <div className="seg lib-view">{[["grid", "Grid"], ["table", "Table"], ["cats", "Categories"]].map(([k, l]) => <button key={k} className={mode === k ? "on" : ""} onClick={() => { setMode(k); if (k === "cats") set("category", ""); }}>{l}</button>)}</div>
        <Select variant="btn" className="ghost-sel" value="" placeholder="More ▾" align="right" menuWidth={240}
          options={[{ value: "ask", label: "Ask in plain words… (Ctrl Shift F)" }, { value: "chrome", label: "Sync from Chrome" }, { value: "cols", label: "Columns…" }, { value: "field", label: "Add a field…" }, { value: "view", label: "Save these filters as a view…" },
            { value: "space", label: "Storage analyser…" }, { value: "series", label: "Series suggestions…" }, { value: "tags", label: "Manage tags…" }, { value: "replace", label: "Find & replace…" }, { value: "xlsx", label: "Export to Excel" }, { value: "csv", label: "Export to CSV" }]}
          onChange={(x) => (x === "xlsx" || x === "csv" ? (window.location.href = `${api.base}/api/export.${x}`) : x === "space" ? app.openAnalyser() : x === "ask" ? app.openFind("ask") : x === "chrome" ? app.syncChrome() : x === "cols" ? (setMode("table"), setColMenu(true)) : x === "field" ? setAddField(true) : x === "view" ? saveView() : setTools(x))} />
        {colMenu && (
          <div className="col-menu" onMouseLeave={() => setColMenu(false)}>
            <div className="col-menu-h">Show columns<button onClick={() => { setOrder([]); setWidths({}); setHidden(DEFAULT_HIDDEN); }}>Reset layout</button></div>
            {allCols.filter((c) => c.k !== "thumb").sort((a, b) => rank(a.k) - rank(b.k)).map(({ k, l }) => (
              <label key={k}><input type="checkbox" checked={!hidden.includes(k)} onChange={() => setHidden((h) => h.includes(k) ? h.filter((x) => x !== k) : [...h, k])} />{l}</label>
            ))}
          </div>
        )}
      </div>

      {mode === "cats" && !spec.category ? (
        <CategoryBrowser app={app} videos={rows} onPick={(c) => set("category", c)} />
      ) : mode === "table" ? (
        <div className="tablewrap" ref={box}>
          {mode === "cats" && <div className="crumb"><button className="btn ghost" onClick={() => set("category", "")}><Icon n="back" />All categories</button><b>{spec.category}</b></div>}
          <table className="lib-table" style={{ tableLayout: "fixed", width: 52 + 130 + shown.reduce((a, c) => a + colW(c.k), 0) }}>
            <colgroup><col style={{ width: 52 }} />{shown.map((c) => <col key={c.k} style={{ width: colW(c.k) }} />)}<col style={{ width: 130 }} /></colgroup>
            <thead><tr>
              <th style={{ width: 36 }}><input type="checkbox" checked={sel.size > 0 && sel.size === rows.length} onChange={(e) => setSel(e.target.checked ? new Set(ids) : new Set())} /></th>
              {shown.map((c) => th(c))}
              <th className="th-end"><button className="addcol" onClick={() => setAddField(true)}>+ Add field</button></th>
            </tr></thead>
            <tbody>
              {rows.slice(0, limit).map((v) => (
                <tr key={v.id} data-id={v.id} className={`row-open ${sel.has(v.id) ? "row-picked" : ""} ${focus === v.id ? "row-focus" : ""} ${v._pending ? "pending" : ""}`}
                  onClick={(e) => { if (e.target.closest("button,input,a")) return; if (e.shiftKey || e.ctrlKey) { toggleSel(v.id, e); return; } setFocus(v.id); openOne(v.id); }}>
                  <td><input type="checkbox" checked={sel.has(v.id)} onChange={(e) => toggleSel(v.id, e.nativeEvent)} /></td>
                  {shown.map((c) => (c.f ? <td key={c.k} className="txt-cell">{customVal(v, c.f)}</td> : cell(v, c.k)))}
                  <td />
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > limit && <button className="btn more-btn" onClick={() => setLimit((l) => l + 200)}>Show {Math.min(200, rows.length - limit)} more</button>}
          {!rows.length && <div className="empty-row" style={{ margin: 20 }}>No videos match these filters.</div>}
        </div>
      ) : (
        <>
          {mode === "cats" && <div className="crumb"><button className="btn ghost" onClick={() => set("category", "")}><Icon n="back" />All categories</button><b>{spec.category}</b><span className="count">{rows.length}</span></div>}
          <div className="grid" ref={box}>{rows.slice(0, limit).map((v) => <Card key={v.id} v={v} app={app} list={ids} sel={sel.has(v.id)} onSel={toggleSel} focus={focus === v.id} onOpen={(id) => { setFocus(id); openOne(id); }} />)}
            {rows.length > limit && <button className="btn more-btn" onClick={() => setLimit((l) => l + 200)}>Show more</button>}
            {!rows.length && <div className="empty-row" style={{ margin: 20 }}>{scope?.list ? "Nothing on your watchlist. Press W on any video." : folder ? "This folder is empty. Press G on any video to add it." : "No videos match these filters."}</div>}
          </div>
        </>
      )}
      </>}

      <div className={`bulk ${sel.size ? "on" : ""}`}>
        <b>{sel.size}</b>selected
        <Select variant="btn" value="" placeholder="Rate…" align="up" options={[5, 4, 3, 2, 1].map((n) => ({ value: n, label: "★".repeat(n) }))} onChange={(x) => acts[String(x)]([...sel])} />
        <Select variant="btn" value="" placeholder="Decision…" align="up" menuWidth={200} options={[...levelOpts, { value: "sort", label: "Clear the decision" }]} onChange={(k) => decideMany(k)} />
        <button className="btn" onClick={() => listMany("watchlist", [...sel])}><Icon n="clock" />Watchlist <kbd>W</kbd></button>
        <button className="btn" onClick={() => listMany("later", [...sel])}><Icon n="later" />Watch later <kbd>T</kbd></button>
        {bulkPick === "folder" ? <TypeAdd className="bulk-ta" options={folderOpts} placeholder="Folder name…" createLabel="New folder" autoFocus
          onPick={async (fid) => { await app.putFolder(fid, [...sel], true); setBulkPick(null); }} onCreate={async (n) => { await app.newFolder(n, [...sel]); setBulkPick(null); }} />
          : <button className="btn" onClick={() => setBulkPick("folder")}><Icon n="folder" />Folder… <kbd>G</kbd></button>}
        {bulkPick === "cat" ? <TypeAdd className="bulk-ta" options={catOpts} placeholder="Category…" createLabel="New category" autoFocus
          onPick={(c) => { bulk({ field: "cats+", value: c }, `Added “${c}” to N`); setBulkPick(null); }} onCreate={(c) => { bulk({ field: "cats+", value: c }, `Added “${c}” to N`); setBulkPick(null); }} />
          : <button className="btn" onClick={() => setBulkPick("cat")}>Category… <kbd>/</kbd></button>}
        <Select variant="btn" value="" placeholder="More…" align="up" menuWidth={230}
          options={[{ value: "fav", label: "♥ Favourite" }, { value: "dl", label: "Download" }, { value: "tag", label: "Add a tag…" }, { value: "tr", label: "Transcribe next" }, { value: "notr", label: "Never transcribe" },
            ...(scope?.folder ? [{ value: "out", label: `Take out of “${folder?.name}”` }] : [])]}
          onChange={async (x) => {
            const xs = [...sel];
            if (x === "fav") bulk({ field: "favorite", value: 1 }, "Added N to favourites");
            if (x === "dl") bulk({ action: "download" }, "Queued N for download");
            if (x === "tag") { const t = await ask.prompt(`Add a tag to ${xs.length} video${xs.length > 1 ? "s" : ""}`, "", { placeholder: "tag", ok: "Add tag" }); if (t) bulk({ field: "tags+", value: t }, `Tagged N with ${t}`); }
            if (x === "tr") { await api.post("/api/speech/queue/act", { action: "top", ids: xs }); app.toast(`${xs.length} moved to the front of the transcript queue`); }
            if (x === "notr") { await api.post("/api/speech/queue/act", { action: "skip", ids: xs }); app.toast(`${xs.length} set to never transcribe`); }
            if (x === "out") { await app.putFolder(scope.folder, xs, false); setSel(new Set()); }
          }} />
        <button className="btn bad" onClick={() => decideMany("reject")}><Icon n="trash" />Not for me <kbd>X</kbd></button>
        <button className="btn ghost" title="Clear the selection (Esc)" onClick={() => { setSel(new Set()); setBulkPick(null); }}><Icon n="x" /></button>
      </div>
      {addField && <FieldModal app={app} onClose={() => setAddField(false)} />}
      {tools && <LibTools app={app} mode={tools} onClose={() => setTools(null)} />}
    </section>
  );
}

/** Find full version: the app lists short links (under 4 min) so you can add the teasers in one go. */
function FullVersionHelper({ app, folder, teasers, setTeasers }) {
  const [pick, setPick] = useState(new Set());
  const [n, setN] = useState(null);
  useEffect(() => { api.get("/api/folders/short-links").then((r) => setN(r.length)).catch(() => {}); }, [folder.n]);
  const show = async () => { const r = await api.get("/api/folders/short-links"); setTeasers(r); setPick(new Set()); };
  if (!teasers) {
    return n ? (
      <div className="chrome-inbox"><Icon n="search" size={16} /><span><b>{n} more short links</b> (under 4 minutes) are in your library. Probably teasers too: pick the ones you only kept to find the full video.</span>
        <button className="btn primary" onClick={show}>Look through them</button></div>
    ) : null;
  }
  const add = async () => { await app.putFolder(folder.id, [...pick], true); app.toast(`${pick.size} moved to Find full version`); setTeasers(null); };
  return (
    <div className="teasers">
      <div className="teasers-h"><b>{teasers.length} short links</b><span>Click to pick · they leave Home and the main Library, nothing is deleted</span>
        <button className="btn ghost" onClick={() => setPick(new Set(teasers.map((t) => t.id)))}>Pick all</button>
        <button className="btn primary" disabled={!pick.size} onClick={add}>Move {pick.size || ""} here</button>
        <button className="btn ghost" onClick={() => setTeasers(null)}>Done</button></div>
      <div className="grid">{teasers.map((t) => app.byId[t.id] && (
        <div key={t.id} className={`card ${pick.has(t.id) ? "picked" : ""}`} onClick={() => setPick((p) => { const x = new Set(p); x.has(t.id) ? x.delete(t.id) : x.add(t.id); return x; })}>
          <Thumb v={app.byId[t.id]} showBadge={false}><span className={`card-pick ${pick.has(t.id) ? "on" : ""}`}>{pick.has(t.id) ? <Icon n="check" size={13} /> : null}</span></Thumb>
          <div className="info"><div className="t">{t.title}</div><div className="m"><span className="mono">{fmt(t.duration)}</span><span>{t.site}</span></div></div>
        </div>
      ))}</div>
    </div>
  );
}

