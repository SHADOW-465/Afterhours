import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icons";
import Thumb from "../components/Thumb";
import { api, fmt, shell } from "../api";
import { Select, ask } from "../components/ui";
import TypeAdd from "../components/TypeAdd";
import useGridKeys from "../components/useGridKeys";

const PAGE = 60;
const ACTS = { keep: "Moved to Library", watchlist: "Added to the watchlist (and the Library)", later: "Moved to Watch later (and the Library)", reject: "Marked not for me" };

/** Inbox: big imports wait here until sorted. Loads 60 at a time from the engine (scales to thousands). */
export default function Inbox({ app, active }) {
  const [view, setView] = useState(() => localStorage.getItem("ah-ib-view") || "grid");
  useEffect(() => { localStorage.setItem("ah-ib-view", view); }, [view]);
  const [tiles, setTiles] = useState(null);
  const [bulkPick, setBulkPick] = useState(null);
  const box = useRef(null);
  const [f, setF] = useState({ sort: "seen", site: "", q: "", min_seen: 0, unsure: 0, dead: "hide", cat: "" });
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [st, setSt] = useState(null);
  const [sel, setSel] = useState(new Set());
  const [focus, setFocus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const qs = (o) => Object.entries(o).filter(([, v]) => v !== "" && v !== 0).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");

  const loadStats = () => api.get("/api/inbox/stats").then(setSt);
  const load = useCallback(async (more = false) => {
    setBusy(true);
    const r = await api.get(`/api/inbox?${qs({ ...f, offset: more ? items.length : 0, limit: PAGE })}`);
    setItems((xs) => (more ? [...xs, ...r.items] : r.items)); setTotal(r.total); setBusy(false);
    if (!more) { setSel(new Set()); setFocus(null); }
  }, [f, items.length]); // eslint-disable-line
  useEffect(() => { const t = setTimeout(() => load(false), f.q ? 300 : 0); return () => clearTimeout(t); }, [f]); // eslint-disable-line
  useEffect(() => { if (!active) return undefined; loadStats(); const t = setInterval(loadStats, 5000); return () => clearInterval(t); }, [active]);
  useEffect(() => { if (view === "cats" && active) api.get("/api/inbox/cats").then(setTiles).catch(() => {}); }, [view, active, total]);
  useEffect(() => {
    if (!app.inboxFind) return;
    setF((cur) => ({ ...cur, q: app.inboxFind }));
    app.setInboxFind(null);
  }, [app.inboxFind]); // eslint-disable-line
  // videos decided from the video window move to the Library: drop them from here
  useEffect(() => { setItems((xs) => { const ys = xs.filter((x) => !app.byId[x.id]); if (ys.length !== xs.length) setTotal((t) => t - (xs.length - ys.length)); return ys.length !== xs.length ? ys : xs; }); }, [app.byId]);
  useEffect(() => { if (st?.import?.running === false && st?.import?.result && !items.length) load(false); }, [st?.import?.running]); // eslint-disable-line

  const act = async (action, ids, quiet) => {
    ids = ids || [...sel];
    if (!ids.length) return;
    // gone from the list at once; if saving fails, the list is read again
    setItems((xs) => xs.filter((x) => !ids.includes(x.id))); setTotal((t) => t - ids.length); setSel((s) => { const n = new Set(s); ids.forEach((i) => n.delete(i)); return n; });
    try { await api.post("/api/inbox/act", { ids, action }); }
    catch (e) { app.toast(`Couldn't save: ${e.message}`); load(false); return; }
    if (!quiet) app.toast(`${ACTS[action]} · ${ids.length}`);
    loadStats(); app.loadVideos(); app.loadStats();
  };
  const toFolder = async (fid, name) => {
    const ids = [...sel]; if (!ids.length) return;
    await act("keep", ids, true);
    if (name) await app.newFolder(name, ids); else await app.putFolder(fid, ids, true);
    setBulkPick(null);
  };
  const toCat = async (c) => {
    const ids = [...sel]; if (!ids.length) return;
    await api.post("/api/bulk", { ids, field: "cats+", value: c });
    app.toast(`Added “${c}” to ${ids.length}`); app.loadCats?.(); setBulkPick(null); load(false);
  };
  const actSite = async (action) => {
    const n = st.sites.find((s) => s.site === f.site)?.n || total;
    if (!(await ask.confirm(`${action === "reject" ? "Mark all" : "Move all"} ${n} videos from ${f.site}?`, { note: action === "reject" ? "They leave the Inbox as “not for me”, so they won't be imported again." : "They go to your Library as new.", ok: action === "reject" ? "Not for me" : "Move all", danger: action === "reject" }))) return;
    const r = await api.post("/api/inbox/act", { action, filter: { site: f.site } });
    app.toast(`${ACTS[action]} · ${r.moved}`); setF({ ...f, site: "" }); loadStats(); app.loadVideos(); app.loadStats();
  };
  const openPage = (v) => { if (!shell) return window.open(v.url); app.go("browser"); setTimeout(() => shell.browser.newTab(v.url), 150); };
  const ids = useMemo(() => items.map((x) => x.id), [items]);
  const extra = useMemo(() => Object.fromEntries(items.map((x) => [x.id, x])), [items]);
  // double-click / Enter opens the same video window as everywhere else (never the browser)
  const openWin = (id, play) => { if (play) app.playOnOpen.current = true; app.openDetail(id, ids, extra); };
  const showTiles = view === "cats" && !f.cat;
  const toggle = useGridKeys({
    active: active && !showTiles, ids, focus, setFocus, box, sel, setSel,
    onOpen: (id) => openWin(id), onPlay: (id) => openWin(id, true),
    acts: { k: (xs) => act("keep", xs), w: (xs) => act("watchlist", xs), t: (xs) => act("later", xs), x: (xs) => act("reject", xs), g: () => sel.size && setBulkPick("folder"), "/": () => sel.size && setBulkPick("cat") },
  });

  const imp = st?.import;
  const empty = st && st.total === 0 && !imp?.running;
  return (
    <section className="screen on">
      <div className="top">
        <div>
          <h1>Inbox</h1>
          <div className="sub">{st ? <>{st.total} waiting · details fetched for {st.details} · {st.repeats} opened 2+ times · {st.dead} dead links hidden</> : "…"}</div>
        </div>
        <button className="btn ghost" style={{ marginLeft: "auto" }} onClick={async () => setPreview(await api.get("/api/inbox/opera/preview").catch((e) => ({ error: e.message })))}><Icon n="globe" />Import from Opera…</button>
      </div>

      {imp?.running && <div className="pool-note">Importing · {imp.stage} {imp.total ? `${imp.done}/${imp.total}` : ""}<div className="bar"><i style={{ width: `${(imp.done / Math.max(1, imp.total)) * 100}%` }} /></div></div>}
      {imp?.error && <div className="pool-note warn">Import failed: {imp.error}</div>}

      {preview && (
        <div className="panel ib-preview">
          {preview.error ? <p>{preview.error}</p> : (
            <>
              <h3>Opera: {preview.new} new videos</h3>
              <p className="hint">{preview.distinct} distinct links (from {preview.raw} bookmarks + history entries). {preview.already} already in your library get their “seen” count. {preview.skipped_pages} non-video or non-adult pages and {preview.blocked} blocked by the safety filter stay out. {preview.new_unsure} are on sites the app doesn't recognise; they come in marked “unsure site”.</p>
              <div className="set-acts" style={{ justifyContent: "flex-start" }}>
                <button className="btn primary" disabled={imp?.running} onClick={async () => { await api.post("/api/inbox/opera/import", {}); setPreview(null); loadStats(); }}>Import {preview.new} to Inbox</button>
                <button className="btn ghost" onClick={() => setPreview(null)}>Cancel</button>
              </div>
            </>
          )}
        </div>
      )}

      {!empty && (
        <div className="ib-viewbar">
          <div className="seg"><button className={view === "grid" ? "on" : ""} onClick={() => { setView("grid"); }}>Grid</button><button className={view === "cats" ? "on" : ""} onClick={() => { setView("cats"); setF({ ...f, cat: "" }); }}>Categories</button></div>
          {view === "cats" && f.cat && <><button className="btn ghost" onClick={() => setF({ ...f, cat: "" })}><Icon n="back" />All categories</button><b>{f.cat}</b></>}
          <span className="hint-s">Click selects · double-click or Enter opens · Space plays · S select · K Library · W watchlist · T later · X not for me</span>
        </div>
      )}
      {empty ? (
        <div className="empty-big"><b>Inbox is empty.</b><p>Big imports (like your Opera bookmarks and history) land here first, so they don't bury your Library. Sort them, and what you keep moves to the Library.</p></div>
      ) : (
        <>
          <div className="filters ib-filters">
            <div className="search lib-search"><Icon n="search" size={16} /><input placeholder="Search titles, performers, tags" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></div>
            <Select variant="filter" value={f.sort} onChange={(x) => setF({ ...f, sort: x })} render={(o) => <>Sort: <b>{o?.label}</b></>}
              options={[{ value: "seen", label: "Opened most" }, { value: "match", label: "Best match" }, { value: "newest", label: "Newest" }, { value: "oldest", label: "Oldest" }, { value: "title", label: "Title" }]} />
            <Select variant="filter" className={f.site ? "set" : ""} value={f.site} onChange={(x) => setF({ ...f, site: x })} render={(o) => <>Site: <b>{o?.value ? o.label : "all"}</b></>} menuWidth={280}
              options={[{ value: "", label: "All sites" }, ...(st?.sites || []).map((s) => ({ value: s.site, label: s.site + (s.unsure ? " · unsure" : ""), hint: s.n }))]} />
            <Select variant="filter" className={f.cat ? "set" : ""} value={f.cat} onChange={(x) => setF({ ...f, cat: x })} searchable menuWidth={300}
              render={(o) => <>Category: <b>{o?.value ? o.label : "all"}</b></>}
              options={[{ value: "", label: "All categories" }, ...Object.entries(app.cats?.inbox_counts || {}).sort((a, b) => b[1].n - a[1].n).map(([c, x]) => ({ value: c, label: c, hint: x.n }))]} />
            <Select variant="filter" className={f.min_seen ? "set" : ""} value={String(f.min_seen)} onChange={(x) => setF({ ...f, min_seen: +x })} render={(o) => <>Opened: <b>{o?.label}</b></>}
              options={[{ value: "0", label: "any" }, { value: "2", label: "2+ times" }, { value: "3", label: "3+ times" }, { value: "5", label: "5+ times" }]} />
            <Select variant="filter" className={f.dead !== "hide" ? "set" : ""} value={f.dead} onChange={(x) => setF({ ...f, dead: x })} render={(o) => <>Dead links: <b>{o?.label}</b></>}
              options={[{ value: "hide", label: "hidden" }, { value: "", label: "shown" }, { value: "only", label: "only dead" }]} />
            <label className="check"><input type="checkbox" checked={!!f.unsure} onChange={(e) => setF({ ...f, unsure: e.target.checked ? 1 : 0 })} />Unsure sites only</label>
            <span className="ib-count mono">{total}</span>
          </div>

          {f.site && (
            <div className="pool-note">Everything from <b>{f.site}</b>:
              <button className="btn" style={{ marginLeft: 10 }} onClick={() => actSite("keep")}>Move all to Library</button>
              <button className="btn bad" style={{ marginLeft: 6 }} onClick={() => actSite("reject")}>Not for me (whole site)</button>
            </div>
          )}

          {showTiles ? (
            <div className="ib-tiles">
              {!tiles && <div className="hint-s">Loading categories…</div>}
              {(tiles || []).map((t) => (
                <button key={t.cat} className="catb-tile" onClick={() => setF({ ...f, cat: t.cat })}>
                  <div className="catb-thumbs">{t.pics.slice(0, 3).map((p) => <Thumb key={p.id} v={{ ...p, duration: null }} showBadge={false} />)}</div>
                  <div className="catb-l"><b>{t.cat}</b><span>{t.n}</span></div>
                </button>
              ))}
            </div>
          ) : (<>
          <div className="grid inbox-grid" ref={box}>
            {items.map((v, i) => (
              <div key={v.id} data-i={i} data-id={v.id} className={`card ib-card ${sel.has(v.id) ? "picked" : ""} ${focus === v.id ? "kfocus" : ""}`} onClick={(e) => { if (e.detail > 1) return; toggle(v.id, e); }} onDoubleClick={() => { setSel((s) => { const n = new Set(s); n.delete(v.id); return n; }); openWin(v.id); }}>
                <Thumb v={v} showBadge={false}>
                  {v.seen_count >= 2 && <span className="seen-b">seen ×{v.seen_count}</span>}
                  {v.m != null && <span className={`match ib-m ${v.m >= 80 ? "hi" : v.m >= 60 ? "mid" : "lo"}`}>{v.m}%</span>}
                  <span className={`ib-tick ${sel.has(v.id) ? "on" : ""}`}><Icon n="check" size={12} /></span>
                </Thumb>
                <div className="info">
                  <div className="t" title={v.title}>{v.title}</div>
                  <div className="m"><span>{v.site}{v.site_unsure ? " · unsure" : ""}</span><span>{v.duration ? fmt(v.duration) : ""}</span><span>{(v.seen_last || "").slice(0, 10)}</span></div>
                  {(v.cats || []).length > 0 && <div className="ib-cats" title={v.cats.map((c) => c.c).join(" · ")}>{v.cats.slice(0, 3).map((c) => c.c).join(" · ")}</div>}
                  <div className="cand-acts">
                    <button className="btn" title="Open the page in the Browser tab" onClick={(e) => { e.stopPropagation(); openPage(v); }}><Icon n="globe" /></button>
                    <button className="btn" title="Keep → Library (K)" onClick={(e) => { e.stopPropagation(); act("keep", [v.id]); }}><Icon n="plus" /></button>
                    <button className="btn" title="Watchlist (W)" onClick={(e) => { e.stopPropagation(); act("watchlist", [v.id]); }}><Icon n="clock" /></button>
                    <button className="btn bad" title="Not for me (X)" onClick={(e) => { e.stopPropagation(); act("reject", [v.id]); }}><Icon n="x" /></button>
                  </div>
                </div>
              </div>
            ))}
          </div>
          {items.length < total && <div className="ib-more"><button className="btn" disabled={busy} onClick={() => load(true)}>{busy ? "Loading…" : `Show ${Math.min(PAGE, total - items.length)} more (${total - items.length} left)`}</button></div>}
          </>)}

          {sel.size > 0 && (
            <div className="bulk on ib-bulk">
              <b>{sel.size} selected</b>
              <button className="btn primary" onClick={() => act("keep")}><Icon n="plus" />To Library <kbd>K</kbd></button>
              <button className="btn" onClick={() => act("watchlist")}><Icon n="clock" />Watchlist <kbd>W</kbd></button>
              <button className="btn" onClick={() => act("later")}><Icon n="later" />Watch later <kbd>T</kbd></button>
              {bulkPick === "folder" ? <TypeAdd className="bulk-ta" autoFocus options={(app.folders || []).map((x) => ({ value: x.id, label: x.name, dot: x.color }))} placeholder="Folder…" createLabel="New folder" onPick={(fid) => toFolder(fid)} onCreate={(n) => toFolder(null, n)} />
                : <button className="btn" onClick={() => setBulkPick("folder")}><Icon n="folder" />Folder… <kbd>G</kbd></button>}
              {bulkPick === "cat" ? <TypeAdd className="bulk-ta" autoFocus options={(app.cats?.taxonomy || []).map((c) => ({ value: c.name, label: c.name, hint: c.group }))} placeholder="Category…" createLabel="New category" onPick={toCat} onCreate={toCat} />
                : <button className="btn" onClick={() => setBulkPick("cat")}>Category… <kbd>/</kbd></button>}
              <button className="btn bad" onClick={() => act("reject")}><Icon n="x" />Not for me <kbd>X</kbd></button>
              <button className="btn ghost" onClick={() => setSel(new Set(items.map((x) => x.id)))}>Select all shown</button>
              <button className="btn ghost" onClick={() => { setSel(new Set()); setBulkPick(null); }}>Clear <kbd>Esc</kbd></button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
