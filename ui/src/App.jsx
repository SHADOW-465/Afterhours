import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, shell } from "./api";
import { Icon } from "./components/Icons";
import Home from "./screens/Home";
import Library from "./screens/Library";
import Browser from "./screens/Browser";
import Taste from "./screens/Taste";
import Settings from "./screens/Settings";
import Guide from "./screens/Guide";
import Finds from "./screens/Finds";
import Inbox from "./screens/Inbox";
import { DialogHost, TooltipLayer, EditMenu, ask, bindDialogs } from "./components/ui";
import AddLinks from "./components/AddLinks";
import Lock from "./components/Lock";
import FindWindow from "./components/FindWindow";
import { levelOf, suggestedKeep } from "./components/Keep";
import DownloadPicker from "./components/DownloadPicker";
import StorageAnalyser from "./components/StorageAnalyser";
import Favourites from "./screens/Favourites";
import Later from "./screens/Later";
import Clips from "./screens/Clips";
import Clipper from "./components/Clipper";
import VideoWindow from "./components/VideoWindow";
import Downloads from "./components/Downloads";
import CommandPalette from "./components/CommandPalette";

const ACCENTS = [["#ff6a3d", "#1a0a04"], ["#c8f23a", "#121a02"], ["#38d6d0", "#03201f"], ["#ff4f8b", "#22030f"], ["#f4efe8", "#111"]];

export default function App() {
  const [screen, setScreen] = useState("home");
  const [videos, setVideos] = useState([]);
  const [fields, setFields] = useState([]);
  const [views, setViews] = useState([]);
  const [stats, setStats] = useState({});
  const [jobs, setJobs] = useState({ media: {}, downloads: [] });
  const [detailId, setDetailId] = useState(null);
  const [detailList, setDetailList] = useState(null);
  const [extra, setExtra] = useState({}); // Inbox videos opened in the window (they aren't in the library list)
  const playOnOpen = useRef(false); // Space on a grid: open the window already playing
  const [folders, setFolders] = useState([]);
  const loadFolders = useCallback(() => api.get("/api/folders").then(setFolders).catch(() => {}), []);
  useEffect(() => { loadFolders(); }, [loadFolders]);
  // screens you've opened stay mounted (hidden) so they keep their search, selection and scroll
  const [visited, setVisited] = useState(() => new Set(["home"]));
  const [addLinks, setAddLinks] = useState(null); // null = closed, string = prefilled text
  const [dlPick, setDlPick] = useState(null);
  const [analyser, setAnalyser] = useState(false);
  const [clipV, setClipV] = useState(null); // { v, then } → the clip window
  const [findWin, setFindWin] = useState(null);
  const [findsTab, setFindsTab] = useState(null);
  const [askList, setAskListRaw] = useState(null);
  const setAskList = (x) => { setAskListRaw(x); if (x) setScreen("library"); };
  const [keepCfg, setKeepCfg] = useState(null);
  const [taste, setTaste] = useState({});
  // PIN lock: locked at start if a PIN is set, after N idle minutes, or with Ctrl L.
  const [locked, setLocked] = useState(false);
  const [pinInfo, setPinInfo] = useState({ set: false, idle_min: 15 });
  useEffect(() => { api.get("/api/pin").then((p) => { setPinInfo(p); if (p.set) setLocked(true); }).catch(() => {}); }, []);
  useEffect(() => {
    if (!pinInfo.set) return;
    let last = Date.now();
    const poke = () => { last = Date.now(); };
    const key = (e) => { if (e.ctrlKey && !e.shiftKey && (e.key === "l" || e.key === "L")) { e.preventDefault(); setLocked(true); } };
    const t = setInterval(() => { if (pinInfo.idle_min > 0 && Date.now() - last > pinInfo.idle_min * 60000) setLocked(true); }, 15000);
    ["mousemove", "keydown", "mousedown", "wheel"].forEach((ev) => window.addEventListener(ev, poke, true));
    window.addEventListener("keydown", key);
    return () => { clearInterval(t); ["mousemove", "keydown", "mousedown", "wheel"].forEach((ev) => window.removeEventListener(ev, poke, true)); window.removeEventListener("keydown", key); };
  }, [pinInfo]);
  // Match scores. The first call takes the last known ones at once; after a change we wait for the new ones.
  // `rev` = the version we already have: unchanged scores come back as just "same", so nothing redraws.
  const tasteRev = useRef(0);
  const loadTaste = useCallback((n = 0) => api.get(`/api/taste/scores?rev=${tasteRev.current}&fresh=${tasteRev.current ? 1 : 0}`).then((d) => {
    if (d.same) return;
    if (!Object.keys(d.scores).length) { if (n < 6) setTimeout(() => loadTaste(n + 1), 3000); return; }  // engine still starting: ask again
    tasteRev.current = d.rev; setTaste(d.scores);
  }).catch(() => { if (n < 6) setTimeout(() => loadTaste(n + 1), 3000); }), []);
  // Re-score shortly after anything changes (ratings, tags, themes).
  useEffect(() => { const t = setTimeout(() => loadTaste(), 700); return () => clearTimeout(t); }, [videos, loadTaste]);
  useEffect(() => { api.get("/api/keep").then(setKeepCfg).catch(() => {}); }, []);
  const [cmdk, setCmdk] = useState(false);
  const [modal, setModal] = useState(false);
  useEffect(() => bindDialogs(setModal), []);
  const [toastS, setToastS] = useState(null);
  const [tweaks, setTweaks] = useState(() => JSON.parse(localStorage.getItem("ah-tweaks") || "{}"));
  const [libView, setLibView] = useState(null);
  const [reviewFocus, setReviewFocus] = useState(null);
  const [inboxFind, setInboxFind] = useState(null); // a search to apply when opening the Inbox
  const [cats, setCats] = useState(null); // the full category list + counts (Settings → Categories)
  const loadCats = useCallback(() => api.get("/api/categories").then(setCats).catch(() => {}), []);
  useEffect(() => { loadCats(); const t = setInterval(loadCats, 60000); return () => clearInterval(t); }, [loadCats]); // "Rate it" from Home etc.: open Review on that exact video
  const [findsCount, setFindsCount] = useState(0);
  const [railOpen, setRailOpenS] = useState(() => localStorage.getItem("ah-rail") !== "0");
  const [showKeys, setShowKeysS] = useState(() => localStorage.getItem("ah-keybar") !== "0");
  const setShowKeys = (b) => { localStorage.setItem("ah-keybar", b ? "1" : "0"); setShowKeysS(b); };
  const [fs, setFs] = useState(false);
  const setRailOpen = useCallback((v) => setRailOpenS((o) => { const n = typeof v === "function" ? v(o) : v; localStorage.setItem("ah-rail", n ? "1" : "0"); return n; }), []);
  const toastT = useRef();
  const pendingReject = useRef(new Map());
  const lastMediaDone = useRef(-1);

  // ---------- data ----------
  // Full reload of the Library. Calls that arrive while one is running share a single follow-up reload,
  // and an answer that was read before your latest edit is dropped, so it can't put an old value back on screen.
  const vload = useRef({ busy: null, next: null });
  const editN = useRef(0);
  const loadVideos = useCallback(() => {
    const L = vload.current;
    if (L.busy) { L.next = L.next || L.busy.catch(() => {}).then(() => { L.next = null; return loadVideos(); }); return L.next; }
    const read = async (tries) => {
      const at = editN.current;
      const list = await api.get("/api/videos");
      if (editN.current !== at && tries < 3) return read(tries + 1);
      setVideos(list);
      return undefined;
    };
    L.busy = read(0).finally(() => { L.busy = null; });
    return L.busy;
  }, []);
  // Sidebar counts: once, shortly after the last change
  const statsT = useRef(null);
  const loadStats = useCallback(() => { clearTimeout(statsT.current); statsT.current = setTimeout(() => api.get("/api/stats").then(setStats).catch(() => {}), 250); }, []);
  useEffect(() => {
    loadVideos(); loadStats();
    api.get("/api/fields").then(setFields);
    api.get("/api/views").then(setViews);
    api.get("/api/finds/stats").then((st) => setFindsCount(st.basket));
  }, [loadVideos, loadStats]);
  const loadJobs = useCallback(() => api.get("/api/jobs").then(setJobs).catch(() => {}), []);
  useEffect(() => {
    const t = setInterval(async () => {
      try {
        if (document.hidden) return;
        const j = await api.get("/api/jobs");
        setJobs((was) => (JSON.stringify(was) === JSON.stringify(j) ? was : j)); // same as last time: nothing redraws
        const done = j.media.done + j.downloads.filter((d) => d.status === "done").length;
        if (lastMediaDone.current !== -1 && done !== lastMediaDone.current) { loadVideos(); loadStats(); }
        lastMediaDone.current = done;
      } catch { /* engine restarting */ }
    }, 2500);
    return () => clearInterval(t);
  }, [loadVideos, loadStats]);

  const byId = useMemo(() => Object.fromEntries(videos.map((v) => [v.id, v])), [videos]);
  const replace = (v) => {
    if (v.inbox == null) setVideos((vs) => (vs.some((x) => x.id === v.id) ? vs.map((x) => (x.id === v.id ? { ...x, ...v } : x)) : [...vs, v]));
    setExtra((e) => (e[v.id] ? { ...e, [v.id]: { ...e[v.id], ...v } } : e));
  };

  // ---------- instant edits ----------
  // Show the change now, save it behind. Saves for one video run in order; if one fails, the old value comes back.
  const patchLocal = useCallback((id, p) => {
    editN.current += 1;
    setVideos((vs) => vs.map((x) => (x.id === id ? { ...x, ...p } : x)));
    setExtra((e) => (e[id] ? { ...e, [id]: { ...e[id], ...p } } : e));
  }, []);
  const saves = useRef({});
  const optimistic = async (v, p, send) => {
    const s = (saves.current[v.id] = saves.current[v.id] || { n: 0, last: Promise.resolve() });
    const mine = ++s.n;
    patchLocal(v.id, p);
    const job = s.last.catch(() => {}).then(send);
    s.last = job;
    try {
      const nv = await job;
      editN.current += 1;
      if (s.n === mine) replace(nv); // a newer click on this video is still saving: its answer has everything
      return nv;
    } catch (e) {
      patchLocal(v.id, Object.fromEntries(Object.keys(p).map((k) => [k, v[k]])));
      throw e;
    }
  };
  const nowS = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace("T", " "); };

  // ---------- toast ----------
  const toast = useCallback((msg, undo, label) => {
    setToastS({ msg, undo, label });
    clearTimeout(toastT.current);
    toastT.current = setTimeout(() => setToastS(null), undo ? 5200 : 2600);
  }, []);

  // ---------- actions ----------
  const edit = async (id, field, value) => {
    const v = byId[id] || extra[id] || { id };
    const p = field.startsWith("custom.") ? { custom: { ...(v.custom || {}), [field.slice(7)]: value } } : { [field]: value };
    try { await optimistic(v, p, () => api.patch(`/api/videos/${id}`, { [field]: value })); loadStats(); }
    catch (e) { toast(`Couldn't save: ${e.message}`); }
  };
  const setCat = async (v, cat, on) => {
    const cats = (v.cats || []).filter((x) => x.c !== cat), no = (v.cats_no || []).filter((x) => x !== cat);
    try { await optimistic(v, { cats: on ? [...cats, { c: cat, src: "manual" }] : cats, cats_no: on === false ? [...no, cat] : no }, () => api.post(`/api/videos/${v.id}/cats`, { cat, on })); loadCats(); }
    catch (e) { toast(`Couldn't save: ${e.message}`); }
  };

  const afterRate = useRef(null);
  const decide = useCallback(async (v, action, rating, days) => {
    if (action === "reject") {
      // 5-second grace period before the file goes to the Recycle Bin.
      setVideos((vs) => vs.map((x) => (x.id === v.id ? { ...x, status: "rejected", _pending: true } : x)));
      const t = setTimeout(async () => {
        pendingReject.current.delete(v.id);
        try { replace(await api.post(`/api/videos/${v.id}/decide`, { action })); loadStats(); }
        catch (e) { toast(`Couldn't remove: ${e.message}`); loadVideos(); }
      }, 5000);
      pendingReject.current.set(v.id, t);
      toast(v.local ? "Not for me · file goes to the Recycle Bin in 5s" : "Not for me · won't be suggested", () => {
        clearTimeout(pendingReject.current.get(v.id));
        pendingReject.current.delete(v.id);
        replace(v);
        toast("Kept it");
      });
      return;
    }
    try {
      const nv = await api.post(`/api/videos/${v.id}/decide`, { action, rating, days });
      replace(nv);
      loadStats();
      if (action === "keep") afterRate.current?.(nv);
      toast(action === "keep" ? `Kept · ${rating}★` : action === "watchlist" ? "Added to watchlist" : action === "later" ? (nv.later_until ? `Watch later · back in Review on ${nv.later_until.slice(0, 10)}` : "Moved to Watch later") : action === "new" ? "Back in Review" : "Updated");
    } catch (e) { toast(e.message); }
  }, [loadStats, loadVideos, toast]);

  // ---------- the one set of actions every screen uses ----------
  const rate = async (v, n, opts = {}) => {
    try {
      const nv = await optimistic(v, { rating: n, status: "kept" }, () => api.post(`/api/videos/${v.id}/decide`, { action: "keep", rating: n }));
      loadStats();
      const key = nv.keep || suggestedKeep(keepCfg, nv);
      if (!opts.quiet) toast(`${n}★${key ? ` · ${levelOf(keepCfg, key)?.label || key}` : ""}`);
      if (key && key !== "reject" && !opts.quiet) await followFile(nv, key, keepCfg);
      return nv;
    } catch (e) { toast(e.message); return null; }
  };
  const setDecision = async (v, key, opts = {}) => {
    if (key === "reject") { decide(v, "reject"); return; }
    try {
      const p = key === "sort" ? { status: "new", keep: null } : { keep: key, status: ["new", "rejected"].includes(v.status) ? "kept" : v.status };
      const nv = await optimistic(v, p, () => api.post(`/api/videos/${v.id}/decision`, { value: key }));
      loadStats();
      if (key !== "sort" && !opts.quiet) { toast(levelOf(keepCfg, key)?.label || key); await followFile(nv, key, keepCfg); }
      if (key === "sort" && !opts.quiet) toast("Decision cleared · back in Review");
    } catch (e) { toast(e.message); }
  };
  const setList = async (v, which, on, days) => {
    try {
      const p = which === "watchlist" ? { wl_at: on ? nowS() : null } : { later_at: on ? nowS() : null, ...(on ? {} : { later_until: null }) };
      await optimistic(v, p, () => api.post(`/api/videos/${v.id}/decide`, { action: on ? which : `un${which}`, days }));
      loadStats();
      toast(`${on ? "Added to" : "Taken off"} ${which === "watchlist" ? "the watchlist" : "Watch later"}`);
    } catch (e) { toast(e.message); }
  };
  const putFolder = async (fid, ids, on = true) => {
    const f = folders.find((x) => x.id === fid);
    editN.current += 1;
    setVideos((vs) => vs.map((x) => (ids.includes(x.id) ? { ...x, folders: on ? [...new Set([...(x.folders || []), fid])] : (x.folders || []).filter((y) => y !== fid) } : x)));
    setExtra((e) => { const n = { ...e }; ids.forEach((id) => { if (n[id]) n[id] = { ...n[id], folders: on ? [...new Set([...(n[id].folders || []), fid])] : (n[id].folders || []).filter((y) => y !== fid) }; }); return n; });
    try { await api.post(`/api/folders/${fid}/items`, { ids, on }); editN.current += 1; }
    catch (e) { toast(`Couldn't save: ${e.message}`); loadVideos(); return; }
    loadFolders();
    toast(`${on ? "Added" : "Taken"} ${ids.length > 1 ? `${ids.length} videos` : ""} ${on ? "to" : "out of"} “${f?.name || "folder"}”`.replace("  ", " "));
  };
  const newFolder = async (name, ids = []) => {
    try {
      const f = await api.post("/api/folders", { name, ids });
      await loadFolders();
      if (ids.length) setVideos((vs) => vs.map((x) => (ids.includes(x.id) ? { ...x, folders: [...(x.folders || []), f.id] } : x)));
      toast(`New folder “${f.name}”${ids.length ? ` with ${ids.length} video${ids.length > 1 ? "s" : ""}` : ""}`);
      return f;
    } catch (e) { toast(e.message); return null; }
  };
  const openPage = (v) => { if (!v.url) return; if (!shell) { window.open(v.url); return; } setDetailId(null); setScreen("browser"); setTimeout(() => shell.browser.newTab(v.url), 200); };

  const play = useCallback(async (v, start = 0) => {
    try { await api.post(`/api/videos/${v.id}/play`, { start }); toast(start ? `Opening in VLC at ${Math.round(start / 60)} min` : "Opening in VLC…"); }
    catch (e) { toast(e.message === "No local file" ? "No local file for this one" : e.message); }
  }, [toast]);

  // Single downloads open the size picker; bulk downloads (quick=true) use the default quality from Settings.
  const download = useCallback(async (v, quick) => {
    if (!quick) { setDlPick(v); return; }
    try { await api.post("/api/downloads", { url: v.url, video_id: v.id, title: v.title }); toast("Queued for download"); }
    catch (e) { toast(e.message); }
  }, [toast]);
  // What happens to the file when a video's keep level changes. Follows Settings → Keep levels.
  const followFile = useCallback(async (v, key, cfg) => {
    const l = levelOf(cfg, key);
    if (!l) return;
    const mb = v.size ? (v.size >= 1e9 ? `${(v.size / 1e9).toFixed(1)} GB` : `${Math.round(v.size / 1e6)} MB`) : "the file";
    if (!l.file && v.local && key !== "reject") {
      if (cfg.downgrade === "never" || v.favorite) return;
      if (cfg.downgrade === "auto") { const r = await api.post("/api/storage/delete-files", { ids: [v.id] }); if (r.deleted.length) { toast(`File deleted · ${v.id} kept as a link`); loadVideos(); } return; }
      // default: no question now. The file waits in Storage analyser → To delete, where you can clip it first.
      loadStats();
      toast(`${v.id} → ${l.label} · its file (${mb}) waits in To delete`, () => setAnalyser(true), "Open");
    } else if (l.file && !v.local && v.url && cfg.downgrade !== "never") {
      if (await ask.confirm(`${v.id} is now “${l.label}”. Download it?`, { note: `Quality for this level: ${l.quality === "best" ? "best available" : (l.quality || "default") + "p"}.`, ok: "Choose size…", cancel: "Not now" })) setDlPick(v);
    } else if (l.file && v.local && l.quality && l.quality !== "best" && v.height && v.height > +l.quality + 8 && cfg.downgrade !== "never") {
      if (await ask.confirm(`${v.id} is ${v.height}p but “${l.label}” keeps ${l.quality}p. Make a smaller copy?`, { note: "Re-downloads at the lower quality (or re-encodes if the link is dead), then the big file goes to the Recycle Bin.", ok: "Shrink", cancel: "Leave it" })) {
        await api.post("/api/storage/shrink", { ids: [v.id] }); toast("Smaller copy queued");
      }
    }
  }, [toast, loadVideos]); // eslint-disable-line
  // After a rating: the suggested level for that rating decides what happens to the file (asks first by default).
  afterRate.current = async (nv) => {
    if (!keepCfg || nv.keep) return;
    const key = suggestedKeep(keepCfg, nv);
    if (!key || key === "reject") return;
    if (keepCfg.suggest === "apply") replace(await api.patch(`/api/videos/${nv.id}`, { keep: key }));
    await followFile(nv, key, keepCfg);
  };
  const setKeep = useCallback(async (v, key) => {
    if (key === "reject") { decide(v, "reject"); return; }
    replace(await api.patch(`/api/videos/${v.id}`, { keep: key }));
    if (key) await followFile(v, key, keepCfg);
  }, [keepCfg, followFile]); // eslint-disable-line
  const toggleFav = async (v) => {
    const on = !v.favorite;
    try { await optimistic(v, { favorite: on ? 1 : 0, fav_at: on ? nowS() : null }, () => api.patch(`/api/videos/${v.id}`, { favorite: on ? 1 : 0 })); toast(on ? `♥ ${v.id} added to favourites` : `${v.id} removed from favourites`); }
    catch (e) { toast(e.message); }
  };

  const undo = useCallback(async () => {
    const r = await api.post("/api/undo");
    if (r.video_id) { replace(await api.get(`/api/videos/${r.video_id}`)); toast(`Undid change to ${r.field} on ${r.video_id}`); }
    else toast("Nothing to undo");
  }, [toast]);

  const go = useCallback((s, opts) => {
    if (s === "review") s = "home"; // Review lives in Home now
    setScreen(s); setDetailId(null);
    if (opts?.view) setLibView(opts.view);
    if (opts?.focus) setReviewFocus(opts.focus);
    if (opts?.q != null) setInboxFind(opts.q);
  }, []);
  useEffect(() => { setVisited((v) => (v.has(screen) ? v : new Set([...v, screen]))); }, [screen]);
  const syncChrome = useCallback(async () => {
    toast("Reading your Chrome history…");
    try {
      const r = await api.post("/api/chrome/sync");
      toast(`Trail: +${r.edges_added} links · ${r.not_in_library.length} visited videos aren't in your library`);
      if (r.not_in_library.length) setAddLinks(r.not_in_library.map((u) => u.url).join("\n"));
    } catch (e) { toast(e.message); }
  }, [toast]);
  const openDetail = useCallback((id, list, more) => { if (more) setExtra(more); setDetailId(id); setDetailList(list || null); }, []);

  useEffect(() => { document.body.dataset.screen = screen; shell?.setScreen?.(screen); }, [screen]);
  useEffect(() => { document.body.classList.toggle("fs", fs); }, [fs]);
  useEffect(() => { document.body.classList.toggle("has-titlebar", !!shell); }, []);

  // ---------- tweaks ----------
  useEffect(() => {
    const [a, ink] = ACCENTS[tweaks.acc ?? 0];
    document.documentElement.style.setProperty("--accent", a);
    document.documentElement.style.setProperty("--accent-ink", ink);
    document.body.classList.toggle("dense", tweaks.dense === "dense");
    document.body.classList.remove("small-cards", "big-cards");
    if (tweaks.card) document.body.classList.add(tweaks.card);
    localStorage.setItem("ah-tweaks", JSON.stringify(tweaks));
  }, [tweaks]);

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e) => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "k") { e.preventDefault(); setCmdk((c) => !c); }
      else if ((e.ctrlKey || e.metaKey) && k === "b") { e.preventDefault(); go("browser"); }
      else if (e.ctrlKey && e.key === "[") { e.preventDefault(); setRailOpen((o) => !o); }
      else if (e.ctrlKey && e.key === "]") { e.preventDefault(); window.dispatchEvent(new Event("ah-toggle-panel")); }
      else if ((e.ctrlKey || e.metaKey) && k === "z" && !/INPUT|TEXTAREA/.test(document.activeElement.tagName) && !document.activeElement.isContentEditable) { e.preventDefault(); undo(); }
      else if (e.ctrlKey && e.shiftKey && k === "r") { e.preventDefault(); shell?.relaunch?.(); } // restart: picks up new app code
      else if (e.key === "Escape" && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) { setCmdk(false); setModal(false); }
    };
    window.addEventListener("keydown", onKey);
    const onFind = (e) => { if (e.ctrlKey && e.shiftKey && (e.key === "F" || e.key === "f")) { e.preventDefault(); setFindWin({ m: "ask", q: "" }); } };
    window.addEventListener("keydown", onFind);
    const onPaste = (e) => {
      const el = document.activeElement;
      if (/INPUT|TEXTAREA/.test(el?.tagName) || el?.isContentEditable) return;
      const t = e.clipboardData?.getData("text") || "";
      if (/https?:\/\//i.test(t)) { e.preventDefault(); setAddLinks(t); }
    };
    window.addEventListener("paste", onPaste);
    const off = shell?.onShortcut?.((k) => {
      if (k === "cmdk") setCmdk((c) => !c);
      else if (k === "browser") go("browser");
      else if (k === "rail") setRailOpen((o) => !o);
      else if (k === "panel") window.dispatchEvent(new Event("ah-toggle-panel"));
      else if (k === "address") window.dispatchEvent(new Event("ah-focus-address"));
    });
    const offFs = shell?.onFullscreen?.((on) => { setFs(on); if (on) go("browser"); });
    const offT = shell?.onToast?.((m) => { toast(m); loadVideos(); loadStats(); });
    const offF = shell?.onFindsChanged?.(() => api.get("/api/finds/stats").then((st) => setFindsCount(st.basket)));
    // Browser right-click "Download…" asks for the size too.
    const offD = shell?.onDownloadPick?.((v) => { loadVideos(); setDlPick(v); });
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("paste", onPaste); window.removeEventListener("keydown", onFind); off?.(); offT?.(); offF?.(); offFs?.(); offD?.(); };
  }, [go, undo, toast, loadVideos, loadStats, setRailOpen]);

  const app = {
    videos, byId, fields, setFields, views, setViews, stats, jobs, edit, decide, play, download, toast, go,
    openDetail, extra, loadVideos, loadStats, replace, undo, api, tweaks, setTweaks, ACCENTS, setModal, libView, setLibView, findsCount, setFindsCount, railOpen, setRailOpen, fs, openAddLinks: (t) => setAddLinks(t || ""), loadJobs, setTaste, findsTab, setFindsTab, openFind: (m, q) => setFindWin({ m: m || "ask", q: q || "" }), askList, setAskList, pinInfo, setPinInfo, lock: () => setLocked(true), taste, loadTaste, keepCfg, setKeepCfg, setKeep, followFile, syncChrome, toggleFav, openAnalyser: () => setAnalyser(true), clip: (v, then) => setClipV({ v, then }), reviewFocus, setReviewFocus, cats, loadCats,
    rate, setDecision, setList, setCat, folders, loadFolders, putFolder, newFolder, openPage, playOnOpen, screen, showKeys, setShowKeys, inboxFind, setInboxFind,
  };
  const favCount = videos.filter((v) => v.favorite).length;
  const overlay = locked || !!findWin || cmdk || !!detailId || modal || addLinks !== null || !!dlPick || analyser;
  const detailV = detailId && (byId[detailId] || extra[detailId]);
  const userFolders = folders.filter((f) => f.kind !== "full");
  const fullF = folders.find((f) => f.kind === "full");
  const NAV = [["home", "home", "Home"], ["inbox", "inbox", "Inbox"], ["library", "lib", "Library"], ["favourites", "heart", "Favourites"], ["watchlist", "clock", "Watchlist"], ["later", "later", "Watch later"], ["clips", "cut", "Clips"], ["browser", "globe", "Browser"], ["finds", "spark", "Finds"], ["taste", "taste", "Taste"]];
  const TITLES = { home: "Home", library: "Library", browser: "Browser", finds: "Finds", taste: "Taste", settings: "Settings", guide: "Guide", favourites: "Favourites", later: "Watch later", inbox: "Inbox", watchlist: "Watchlist", clips: "Clips" };
  // Screens that keep their state when you leave and come back (search, selection, scroll).
  const KEEP = ["home", "inbox", "library", "watchlist", "favourites", "later", "clips"];
  const mounted = [...new Set([...[...visited].filter((x) => KEEP.includes(x) || x.startsWith("folder:")), screen])];
  const render = (id) => {
    const on = id === screen;
    const act = on && !overlay && !clipV;
    if (id === "home") return <Home app={app} active={act} />;
    if (id === "library") return <Library app={app} active={act} />;
    if (id === "watchlist") return <Library app={app} active={act} scope={{ list: "watchlist" }} />;
    if (id.startsWith("folder:")) return <Library app={app} active={act} scope={{ folder: +id.slice(7) }} />;
    if (id === "inbox") return <Inbox app={app} active={act} />;
    if (id === "browser") return <Browser app={app} overlay={overlay} />;
    if (id === "finds") return <Finds app={app} />;
    if (id === "taste") return <Taste app={app} />;
    if (id === "settings") return <Settings app={app} />;
    if (id === "guide") return <Guide app={app} />;
    if (id === "favourites") return <Favourites app={app} />;
    if (id === "later") return <Later app={app} />;
    if (id === "clips") return <Clips app={app} />;
    return null;
  };

  return (
    <div className={`app ${railOpen && !fs ? "" : "rail-closed"}`}>
      {shell && <div className="titlebar"><img className="tb-logo" src="./logo-small.png" alt="" draggable={false} /><b>Afterhours</b><span>{TITLES[screen] || (screen.startsWith("folder:") ? folders.find((f) => `folder:${f.id}` === screen)?.name : "")}</span></div>}
      <nav className="rail" aria-hidden={!railOpen || fs}>
        <div className="brand"><img className="brand-logo" src="./logo-small.png" alt="" draggable={false} /><b>Afterhours</b><span>v0.1</span>
          <button className="rail-x" title="Hide menu (Ctrl [)" onClick={() => setRailOpen(false)}><Icon n="sideL" /></button>
        </div>
        {NAV.map(([id, ic, label]) => (
          <button key={id} className={`nav ${screen === id ? "on" : ""}`} onClick={() => go(id)}>
            <Icon n={ic} />{label}
            {id === "home" && stats.to_sort ? <span className="badge">{stats.to_sort > 999 ? `${(stats.to_sort / 1000).toFixed(1)}k` : stats.to_sort}</span> : null}
            {id === "library" ? <span className="k">{stats.total ?? ""}</span> : null}
            {id === "browser" ? <span className="k">Ctrl B</span> : null}
            {id === "finds" && findsCount ? <span className="badge">{findsCount}</span> : null}
            {id === "favourites" && favCount ? <span className="badge fav-b">{favCount}</span> : null}
            {id === "watchlist" && stats.watchlist ? <span className="k">{stats.watchlist}</span> : null}
            {id === "later" && stats.later ? <span className="k">{stats.later}</span> : null}
            {id === "clips" && stats.clips ? <span className="k">{stats.clips}</span> : null}
            {id === "inbox" && stats.inbox ? <span className="badge ib-b">{stats.inbox > 999 ? `${(stats.inbox / 1000).toFixed(1)}k` : stats.inbox}</span> : null}
          </button>
        ))}
        <h6 className="rail-h">Folders<button title="New folder" onClick={async () => { const n = await ask.prompt("New folder", "", { placeholder: "Folder name", ok: "Create" }); if (n) { const f = await newFolder(n); if (f) go(`folder:${f.id}`); } }}>+</button></h6>
        {fullF && <button className={`nav fold ${screen === `folder:${fullF.id}` ? "on" : ""}`} onClick={() => go(`folder:${fullF.id}`)}><i className="fdot" style={{ background: fullF.color }} />{fullF.name}{fullF.n ? <span className="k">{fullF.n}</span> : null}</button>}
        {userFolders.map((f) => <button key={f.id} className={`nav fold ${screen === `folder:${f.id}` ? "on" : ""}`} onClick={() => go(`folder:${f.id}`)}><i className="fdot" style={{ background: f.color }} />{f.name}<span className="k">{f.n || ""}</span></button>)}
        {views.length > 0 && <h6>Saved views</h6>}
        {views.map((vw) => <a key={vw.id} className="view-link" onClick={() => go("library", { view: vw })}>{vw.name}</a>)}
        <button className={`nav ${screen === "guide" ? "on" : ""}`} style={{ marginTop: "auto" }} onClick={() => go("guide")}><Icon n="info" />Guide</button>
        <button className={`nav ${screen === "settings" ? "on" : ""}`} onClick={() => go("settings")}><Icon n="gear" />Settings</button>
        <Downloads app={app} />
      </nav>

      <main id="main">
        {screen !== "browser" && <button className={`rail-peek ${railOpen ? "" : "on"}`} title="Show menu (Ctrl [)" onClick={() => setRailOpen(true)}><Icon n="menu" /></button>}
        {mounted.map((id) => <div key={id} className="scr-keep" hidden={id !== screen}><KeptScreen on={id === screen} render={() => render(id)} /></div>)}
      </main>
      <KeyBar screen={screen} win={!!detailV} show={showKeys} />

      {detailV && <VideoWindow key="vwin" v={detailV} list={detailList} app={app} keys={!clipV && !locked && !cmdk && !dlPick && !analyser && !addLinks && !findWin} onClose={() => setDetailId(null)} />}
      {addLinks !== null && <AddLinks app={app} initial={addLinks} onClose={() => setAddLinks(null)} />}
      {dlPick && <DownloadPicker v={dlPick} app={app} onClose={() => setDlPick(null)} />}
      {analyser && <StorageAnalyser app={app} onClose={() => { setAnalyser(false); loadStats(); }} />}
      {clipV && <Clipper key={clipV.v.id} app={app} v={clipV.v} then={clipV.then} onClose={() => { setClipV(null); loadStats(); }} />}
      {findWin && <FindWindow app={app} initial={findWin.m} initialQ={findWin.q} onClose={() => setFindWin(null)} />}
      {locked && <Lock onUnlock={() => setLocked(false)} />}
      {cmdk && <CommandPalette app={app} onClose={() => setCmdk(false)} />}

      <DialogHost />
      <TooltipLayer />
      <EditMenu />
      <div className={`toast ${toastS ? "on" : ""}`}>
        <span>{toastS?.msg}</span>
        {toastS?.undo && <button onClick={() => { toastS.undo(); }}>{toastS.label || "Undo"}</button>}
      </div>
    </div>
  );
}

/** A screen you've left keeps its state but doesn't redraw until you come back; then it draws once with the latest data. */
const KeptScreen = memo(function KeptScreen({ render }) { return render(); }, (was, is) => !was.on && !is.on);

/** The keys for what's on screen, always at the bottom. */
function KeyBar({ screen, win, show }) {
  if (!show) return null;
  const k = (x, l) => <span key={x + l}><b>{x}</b> {l}</span>;
  const one = [k("Space", "VLC"), k("← →", "previous / next"), k("1–5", "rate"), k("K L X", "keep · link · not for me"), k("F W T", "♥ · watchlist · later"), k("G", "folder"), k("/", "category"), k("E", "more details"), k("Esc", "close")];
  const grid = [k("arrows", "move"), k("Enter", "open"), k("S", "select"), k("Ctrl A", "all")];
  let keys = null;
  if (win || screen === "home") keys = one;
  else if (screen === "inbox") keys = [k("Space", "play"), ...grid, k("K", "to Library"), k("W T", "watchlist · later"), k("G", "folder"), k("X", "not for me")];
  else if (screen === "library" || screen === "watchlist" || screen.startsWith("folder:")) keys = [k("Space", "VLC"), ...grid, k("1–5", "rate"), k("K L X", "decision"), k("W T", "watchlist · later"), k("G", "folder")];
  if (!keys || screen === "browser") return null;
  return <div className="keybar">{keys}</div>;
}
