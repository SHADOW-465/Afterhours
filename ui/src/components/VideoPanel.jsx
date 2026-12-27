import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./Icons";
import { api, fmt, fmtSize, media, shell } from "../api";
import Player from "./Player";
import TypeAdd from "./TypeAdd";
import EditText from "./EditText";
import Match, { Why } from "./Match";
import Transcript from "./Transcript";
import { TagEditor, CustomCell } from "./Editors";
import { suggestedKeep } from "./Keep";

const FRAMES = 12;
const SRC = { tag: "the site's tags", title: "the title", text: "the page text", speech: "what's said", visual: "the frames", manual: "you" };
const EV = {
  found: "Found", downloaded: "Downloaded", rated: "Rated", rejected: "Not for me", played: "Played in VLC", watchlist: "Added to watchlist",
  unwatchlist: "Off the watchlist", later: "Watch later", unlater: "Back from Watch later", new: "Decision cleared", moved: "File moved", dead_link: "Link looks dead", inbox_kept: "Moved out of the Inbox",
};

/** What the Decision row shows: Keep file, Link only, Not for me, or "sort" = nothing chosen yet.
 *  ♥ Forever is no longer a decision; a favourite's heart already means "keep the best quality". */
export function decisionOf(v, cfg) {
  if (v.status === "rejected") return "reject";
  const fav = cfg?.map?.fav;
  if (v.keep && v.keep !== fav) return v.keep;
  if (v.status === "new" && !v.rating) return "sort";
  let s = suggestedKeep(cfg, v);
  if (s && s === fav) s = cfg?.map?.[String(v.rating || 0)] || null;
  return s || "sort";
}
export function decisionKeys(cfg) {
  const lv = cfg?.levels || []; // ♥ Forever · Keep file · Link only · Not for me (as in Settings)
  return {
    levels: lv,
    keep: (lv.find((l) => l.key === "file") || lv.find((l) => l.file && l.key !== cfg?.map?.fav))?.key,
    link: lv.find((l) => !l.file && l.key !== "reject")?.key,
  };
}

/** ONE panel for a video, used by Home (Review) and by the floating window everywhere else.
 *  nav = { pos, total, prev(), next() } · keys = whether this panel owns the keyboard right now. */
export default function VideoPanel({ v, app, nav, keys, banner, onDecided, onClose, playing, setPlaying, compactTop, bar }) {
  const player = useRef(null);
  const folderIn = useRef(null);
  const catIn = useRef(null);
  const [more, setMore] = useState(() => localStorage.getItem("ah-vp-more") === "1");
  useEffect(() => { localStorage.setItem("ah-vp-more", more ? "1" : "0"); }, [more]);
  const cfg = app.keepCfg;
  const dk = decisionKeys(cfg);
  const dec = decisionOf(v, cfg);
  const T = app.taste?.[v.id];
  const folders = app.folders || [];
  const fmap = useMemo(() => Object.fromEntries(folders.map((f) => [f.id, f])), [folders]);
  const openPage = () => app.openPage(v);

  const rate = async (n) => { await app.rate(v, n); onDecided?.("rate"); };
  const decide = async (key) => { await app.setDecision(v, key); if (key !== "sort") onDecided?.("decision"); };

  // ---------- keys ----------
  useEffect(() => {
    if (!keys) return undefined;
    const k = (e) => {
      const a = document.activeElement;
      if (/INPUT|TEXTAREA|SELECT/.test(a?.tagName) || a?.isContentEditable) return;
      if ([...document.querySelectorAll(".dlg,.sel-menu,.clipper,.cmdk,.dlpick,.dltray-pop")].some((x) => x.getClientRects().length)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      let hit = true;
      if (e.key === " ") { if (playing) player.current?.toggle(); else if (v.local) app.play(v); else setPlaying(true); } // Space opens VLC for a file; while it plays here, Space pauses. A link has no file, so it plays here.
      else if (e.key === "ArrowRight" && !e.shiftKey) nav?.next?.();
      else if (e.key === "ArrowLeft" && !e.shiftKey) nav?.prev?.();
      else if (e.key === "ArrowRight" && e.shiftKey) player.current?.skip(10);
      else if (e.key === "ArrowLeft" && e.shiftKey) player.current?.skip(-10);
      else if (/^[1-5]$/.test(e.key)) rate(+e.key);
      else if (key === "k" && dk.keep) decide(dk.keep);
      else if (key === "l" && dk.link) decide(dk.link);
      else if (key === "x") decide("reject");
      else if (key === "f") app.toggleFav(v);
      else if (key === "w") app.setList(v, "watchlist", !v.wl_at);
      else if (key === "t") app.setList(v, "later", !v.later_at);
      else if (key === "g") folderIn.current?.focus();
      else if (e.key === "/") catIn.current?.focus();
      else if (key === "d" && !v.local) app.download(v);
      else if (key === "o") openPage();
      else if (key === "v" && v.local) app.play(v);
      else if (key === "c" && v.local) app.clip(v);
      else if (key === "e") setMore((m) => !m);
      else hit = false;
      if (hit) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });

  // ---------- folders + categories (type to add) ----------
  const folderOpts = folders.filter((f) => !(v.folders || []).includes(f.id)).map((f) => ({ value: f.id, label: f.name, dot: f.color, hint: f.kind === "full" ? "built in" : `${f.n}` }));
  const tax = app.cats?.taxonomy || [];
  const have = v.cats || [];
  const catOpts = useMemo(() => tax.filter((c) => !have.some((h) => h.c === c.name)).map((c) => ({ value: c.name, label: c.name, group: c.group, hint: c.group })), [tax, have]);
  const setCat = async (cat, on) => { app.replace(await api.post(`/api/videos/${v.id}/cats`, { cat, on })); app.loadCats?.(); };

  const text = (k, multi, ph) => <EditText key={v.id + k} value={v[k] || ""} multi={multi} placeholder={ph || ""} onSave={(x) => app.edit(v.id, k, x)} />;

  return (
    <div className="vp" data-vid={v.id}>
      <div className="vp-l">
        <Player ref={player} v={v} playing={playing} setPlaying={setPlaying} onOpenPage={openPage} />
        {v.local && v.sprite === 1 && (
          <div className="vp-sheet" title="Click a frame to play from there">
            {Array.from({ length: FRAMES }, (_, i) => {
              const t = v.duration ? (v.duration * (i + 0.5)) / FRAMES : 0;
              return <button key={i} style={{ backgroundImage: `url("${media(v.id, "sprite")}")`, backgroundSize: `${FRAMES * 100}% 100%`, backgroundPosition: `${(i / (FRAMES - 1)) * 100}% 0` }} onClick={() => player.current?.seek(t)}><span>{fmt(t)}</span></button>;
            })}
          </div>
        )}
        <div className="vp-acts">
          {v.local ? <>
            <button className="btn" onClick={() => app.play(v)} title="Play in VLC (V)"><Icon n="ext" />VLC</button>
            <button className="btn" onClick={() => app.clip(v)} title="Clip parts of it (C)"><Icon n="cut" />Clip</button>
            <button className="bicon" title="Show the file in Explorer" onClick={() => api.post(`/api/videos/${v.id}/reveal`)}><Icon n="folder" /></button>
          </> : <button className="btn primary" onClick={() => app.download(v)} title="Download (D)"><Icon n="dl" />Download</button>}
          {shell && v.url && <button className="btn" onClick={openPage} title="Open the page in the Browser tab (O)"><Icon n="globe" />Open page</button>}
        </div>
        <div className="vp-why"><Match s={T} /><span>{(T?.why || []).slice(0, 2).map((w) => w.text).join(" · ") || "Not enough info for a match yet"}</span></div>
      </div>

      <div className="vp-r">
        {banner && <div className="past-banner">{banner}</div>}
        {!bar && <div className="vp-head">
          <h2 className="vp-title">{v.title}</h2>
          <div className="vp-meta"><span className="mono">{v.id}</span><span>{v.site}</span>{v.duration ? <span className="mono">{fmt(v.duration)}</span> : null}
            <span className={v.local ? "on-disk" : "is-link"}>{v.local ? `on disk${v.height ? ` · ${v.height}p` : ""}` : "link"}</span>
            {v.link_status === "dead" && <span className="bad-t">link looks dead</span>}
            {onClose && <button className="bicon vp-x" onClick={onClose} title="Close (Esc)"><Icon n="x" /></button>}
          </div>
        </div>}
        <div className="vp-row"><label>Rating</label>
          <div className="vp-stars">
            {[1, 2, 3, 4, 5].map((n) => <button key={n} className={n <= (v.rating || 0) ? "on" : ""} title={v.rating === n ? "Click again to clear the rating" : `${n}★ (key ${n})`} onClick={() => (v.rating === n ? app.edit(v.id, "rating", 0) : rate(n))}>★</button>)}
          </div>
        </div>
        <div className="vp-row"><label>Decision</label>
          <div className="vp-dec">
            {dk.levels.filter((l) => l.key !== cfg?.map?.fav).map((l) => (
              <button key={l.key} className={`${dec === l.key ? "on" : ""} ${l.key === "reject" ? "x" : ""}`} style={{ "--kc": l.color }} onClick={() => decide(dec === l.key && l.key !== "reject" ? "sort" : l.key)}
                title={l.key === "reject" ? "Not for me: file to the Recycle Bin (5 s undo), the link stays" : dec === l.key ? "Click again to clear the decision" : l.file ? `Keep the file${l.quality ? ` · ${l.quality === "best" ? "best" : l.quality + "p"}` : ""}` : "Keep only the link; a file waits in To delete"}>
                {l.label}<small>{l.key === dk.keep ? "K" : l.key === dk.link ? "L" : l.key === "reject" ? "X" : ""}</small>
              </button>
            ))}
          </div>
        </div>
        <div className="vp-row"><label>Lists</label>
          <div className="vp-tog">
            <button className={`fav ${v.favorite ? "on" : ""}`} onClick={() => app.toggleFav(v)}>♥ Favourite<kbd>F</kbd></button>
            <button className={v.wl_at ? "on" : ""} onClick={() => app.setList(v, "watchlist", !v.wl_at)}>Watchlist<kbd>W</kbd></button>
            <button className={v.later_at ? "on" : ""} onClick={() => app.setList(v, "later", !v.later_at)} title={v.later_until ? `Comes back ${v.later_until.slice(0, 10)}` : "Not now: out of Review until you bring it back"}>Watch later<kbd>T</kbd></button>
          </div>
        </div>
        <div className="vp-row"><label>Folders</label>
          <div className="vp-chips">
            {(v.folders || []).filter((id) => fmap[id]).map((id) => (
              <span key={id} className="vp-chip fold" style={{ "--fc": fmap[id].color }}><i />{fmap[id].name}<button title="Take it out of this folder" onClick={() => app.putFolder(fmap[id].id, [v.id], false)}><Icon n="x" size={11} /></button></span>
            ))}
            <TypeAdd inputRef={folderIn} options={folderOpts} placeholder="+ folder… (G)" createLabel="New folder"
              onPick={(fid) => app.putFolder(fid, [v.id], true)} onCreate={(name) => app.newFolder(name, [v.id])} />
          </div>
        </div>
        <div className="vp-row"><label>Categories</label>
          <div className="vp-chips">
            {have.map(({ c, src }) => (
              <span key={c} className={`vp-chip ${src === "manual" ? "" : "auto"} ${v.category === c ? "main" : ""}`} title={src === "manual" ? "You added this" : `Found in ${SRC[src] || src} · click to confirm`}>
                <button className="cc-main" title={v.category === c ? "Main category" : "Make it the main one"} onClick={() => v.category !== c && app.edit(v.id, "category", c)}>★</button>
                <span onClick={() => src !== "manual" && setCat(c, true)}>{c}</span>
                <button title="Not this one (won't come back)" onClick={() => setCat(c, false)}><Icon n="x" size={11} /></button>
              </span>
            ))}
            <TypeAdd inputRef={catIn} options={catOpts} placeholder="+ category… (/)" createLabel="New category"
              onPick={(c) => setCat(c, true)} onCreate={(c) => setCat(c, true)} />
            {(v.cats_no || []).length > 0 && <button className="linkish cat-no" title={`You removed: ${v.cats_no.join(", ")} · click to let the app decide again`}
              onClick={async () => { for (const c of v.cats_no) await api.post(`/api/videos/${v.id}/cats`, { cat: c, on: null }); app.replace(await api.get(`/api/videos/${v.id}`)); }}>{v.cats_no.length} removed · undo</button>}
          </div>
        </div>

        <button className={`vp-more-t ${more ? "on" : ""}`} onClick={() => setMore((m) => !m)}>{more ? "▾" : "▸"} More details <span>title, performers, series, note, link, transcript, history</span><kbd>E</kbd></button>
        {more && <MoreDetails v={v} app={app} text={text} />}
      </div>

      {nav && !bar && (
        <div className="vp-foot">
          <button className="btn ghost" disabled={!nav.canPrev} onClick={nav.prev}><Icon n="back" />Previous</button>
          <span className="mono vp-pos">{nav.pos + 1} / {nav.total}</span>
          {nav.extra}
          <span className="vp-sp" />
          <button className="btn ghost" disabled={!nav.canNext} onClick={nav.next}>Next<Icon n="fwd" /></button>
        </div>
      )}
    </div>
  );
}

function MoreDetails({ v, app, text }) {
  const [events, setEvents] = useState([]);
  const [w, setW] = useState(null);
  const [looks, setLooks] = useState([]);
  const [themes, setThemes] = useState([]);
  useEffect(() => { api.get(`/api/videos/${v.id}/events`).then(setEvents).catch(() => {}); }, [v.id, v.updated_at]);
  useEffect(() => { if (v.local) api.get(`/api/watch/${v.id}`).then(setW).catch(() => setW(null)); else setW(null); }, [v.id, v.local]);
  useEffect(() => { api.get(`/api/visual/similar/${v.id}?k=6`).then(setLooks).catch(() => setLooks([])); }, [v.id]);
  useEffect(() => { api.get("/api/taste").then((d) => setThemes(d.themes || [])).catch(() => {}); }, []);
  const sc = app.taste?.[v.id] || {};
  const [busy, setBusy] = useState(false);
  const RESULT = { ok: "Details and picture updated", dead: "The page says this video was removed", unreachable: "The site didn't answer. Turn the VPN on and try again", wait: "The site asked us to slow down. Try again in a few minutes", error: "The site answered, but no details could be read", mismatch: "Got the page, but its length doesn't match your file", "no link": "This video has no link" };
  const refetch = async () => {
    setBusy(true);
    try { const r = await api.post(`/api/videos/${v.id}/refetch`); app.replace(r.video); app.toast(RESULT[r.result] || r.result); }
    catch (e) { app.toast(e.message); }
    setBusy(false);
  };
  return (
    <div className="vp-more">
      {v.url?.startsWith("http") && (
        <div className="vp-refetch">
          <button className="btn" disabled={busy} onClick={refetch} title="Read the page again for the title, picture, tags, length and performers"><Icon n="reload" />{busy ? "Getting details…" : "Get details again"}</button>
          <small>{v.link_status === "unreachable" ? "Last try: the site didn't answer (needs VPN?)" : v.link_status === "dead" ? "Last try: the page was removed" : v.link_status === "error" ? "Last try: no details could be read" : v.meta_at ? `Last read ${v.meta_at.slice(0, 10)}` : "Not read yet"}</small>
        </div>
      )}
      <div className="vp-fields">
        <span>Title</span>{text("title")}
        <span>Short title</span>{text("short_title", false, "optional")}
        <span>Performers</span>{text("performers")}
        <span>Studio</span>{text("studio")}
        <span>Series</span>
        <div className="series-in">
          <EditText key={v.id + "series"} value={v.series || ""} placeholder="e.g. Locktober 2023" onSave={(x) => x.trim() !== (v.series || "") && app.edit(v.id, "series", x.trim() || null)} />
          <EditText className="set-in part" type="number" min="1" key={v.id + "part"} value={v.part || ""} placeholder="Part" onSave={(x) => app.edit(v.id, "part", x ? +x : null)} />
        </div>
        <span>Tags</span><TagEditor v={v} app={app} />
        {app.fields.map((f) => <Fragment key={f.key}><span>{f.name}</span><div><CustomCell v={v} f={f} app={app} /></div></Fragment>)}
        <span>Link</span>{text("url")}
        <span>Note</span>{text("note", true, "What did you like or skip?")}
      </div>
      {themes.length > 0 && (
        <>
          <div className="dsec">Themes · click: yes → no → clear</div>
          <div className="theme-chips">
            {themes.map((t) => {
              const m = (sc.themes || []).find((x) => x.id === t.id);
              const state = (sc.no || []).includes(t.id) ? "no" : !m ? "none" : m.src === "manual" ? "yes" : "auto";
              const next = state === "yes" ? false : state === "no" ? null : true;
              return (
                <button key={t.id} className={`tchip lvl-${t.level} ${state}`} onClick={async () => {
                  const r = await api.post("/api/taste/tag", { video_id: v.id, theme_id: t.id, on: next });
                  app.setTaste((TT) => ({ ...TT, [v.id]: { ...(TT[v.id] || {}), themes: r.themes, no: r.no } }));
                  setTimeout(app.loadTaste, 4500);
                }}>{state === "no" ? <Icon n="x" size={11} /> : state !== "none" && <Icon n="check" size={11} />}{t.name}</button>
              );
            })}
          </div>
        </>
      )}
      <div className="dsec">Taste match <Match s={app.taste?.[v.id]} /></div>
      <Why s={app.taste?.[v.id]} />
      <div className="dsec">File &amp; link</div>
      <div className="fields ro">
        {v.local && <><span>Quality</span><b className="mono">{v.height ? `${v.width}×${v.height}` : "—"} · {v.bitrate ? (v.bitrate / 1e6).toFixed(1) + " Mbps" : "—"} · {fmtSize(v.size)}</b></>}
        <span>On disk</span><b className="mono small-path">{v.file_path || "—"}</b>
        <span>Link</span><a className="mono small-path" onClick={() => navigator.clipboard.writeText(v.url).then(() => app.toast("Link copied"))} title="Click to copy">{v.url || "—"}</a>
      </div>
      {v.description && <><div className="dsec">From the site</div><p className="vwin-desc">{v.description}</p></>}
      {w && w.sessions > 0 && (
        <>
          <div className="dsec">Watching</div>
          <div className="watch-sum">
            <div className="wbar"><i style={{ width: `${Math.round(w.best_coverage * 100)}%` }} />{w.replayed.map((r, i) => <b key={i} style={{ left: `${(r.start / (v.duration || 1)) * 100}%`, width: `${Math.max(0.8, ((r.end - r.start) / (v.duration || 1)) * 100)}%` }} />)}</div>
            <span>{Math.round(w.best_coverage * 100)}% seen · {w.sessions} time{w.sessions > 1 ? "s" : ""} · {Math.round(w.total_secs / 60)} min</span>
          </div>
        </>
      )}
      {v.local && <><div className="dsec">Transcript</div><Transcript v={v} app={app} height={200} /></>}
      {looks.length > 0 && <><div className="dsec">Looks like</div><div className="vp-looks">{looks.map((t) => <button key={t.id} className="trail-chip" onClick={() => app.openDetail(t.id)}><b className="mono">{t.id}</b><span>{t.title}</span>{t.rating ? <i>{t.rating}★</i> : null}</button>)}</div></>}
      <div className="dsec">History</div>
      <ul className="timeline">
        {events.filter((e) => e.kind !== "edit").slice(-12).map((e) => <li key={e.id} className="done">{EV[e.kind] || e.kind}{e.kind === "rated" && e.data.rating ? ` · ${e.data.rating}★` : ""}<small>{e.at}</small></li>)}
      </ul>
    </div>
  );
}
