import { useEffect, useMemo, useRef, useState } from "react";
import Card from "../components/Card";
import Thumb from "../components/Thumb";
import { Icon } from "../components/Icons";
import { api } from "../api";
import { Select } from "../components/ui";
import VideoPanel from "../components/VideoPanel";

export const REVIEW_ORDERS = [
  { value: "match", label: "Best match first" },
  { value: "new", label: "Newest added first" },
  { value: "old", label: "Oldest added first" },
  { value: "short", label: "Shortest first" },
  { value: "long", label: "Longest first" },
  { value: "seen", label: "Opened most often first" },
  { value: "random", label: "Shuffled" },
];
const SOURCES = [["all", "Everything"], ["dl", "Downloaded"], ["link", "Links"]];
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

function Row({ title, sub, items, app, onAll, empty }) {
  return (
    <>
      <div className="sec-h"><h3>{title}</h3>{sub !== undefined && <span>{sub}</span>}{onAll && <a onClick={onAll}>See all</a>}</div>
      {items.length ? <div className="row">{items.map((v) => <Card key={v.id} v={v} app={app} list={items.map((x) => x.id)} />)}</div> : <div className="empty-row">{empty}</div>}
    </>
  );
}

/** Home = Review (one video at a time, the same panel as the window) + Watch (what to watch tonight). */
export default function Home({ app, active }) {
  const [mode, setMode] = useState(() => localStorage.getItem("ah-home-mode") || "review");
  useEffect(() => { localStorage.setItem("ah-home-mode", mode); }, [mode]);
  useEffect(() => { if (app.reviewFocus) setMode("review"); }, [app.reviewFocus]);
  return (
    <section className="screen on home2">
      <div className="top">
        <div><h1>Home</h1><div className="sub">{mode === "review" ? "Review one at a time: Space plays it, 1–5 rates it and the next one comes up." : "What to watch tonight, from what you already have."}</div></div>
        <div className="seg">
          <button className={mode === "review" ? "on" : ""} onClick={() => setMode("review")}>Review <span className="mono">{app.stats.to_sort ?? ""}</span></button>
          <button className={mode === "watch" ? "on" : ""} onClick={() => setMode("watch")}>Watch</button>
        </div>
        <button className="search" onClick={() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }))}><Icon n="search" size={16} />Search or run a command<kbd>Ctrl K</kbd></button>
      </div>
      {mode === "review" ? <ReviewPart app={app} active={active} /> : <WatchPart app={app} />}
    </section>
  );
}

function ReviewPart({ app, active }) {
  const { videos } = app;
  const [src, setSrc] = useState(() => localStorage.getItem("ah-review-src") || "all");
  const [order, setOrder] = useState(() => localStorage.getItem("ah-review-order") || "match");
  const [seed, setSeed] = useState(() => localStorage.getItem("ah-review-seed") || "1");
  const [cursor, setCursor] = useState(null);
  const [pinned, setPinned] = useState(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => { localStorage.setItem("ah-review-src", src); localStorage.setItem("ah-review-order", order); localStorage.setItem("ah-review-seed", seed); }, [src, order, seed]);
  const fullId = (app.folders || []).find((f) => f.kind === "full")?.id;
  const justDl = useMemo(() => new Set((app.jobs.downloads || []).filter((d) => d.status === "done").map((d) => d.video_id)), [app.jobs.downloads]);
  const waiting = (v) => v.status === "new" && !v.blocked && !v.inbox && !v.later_at && !(v.folders || []).includes(fullId)
    && (v.local || v.link_status !== "dead");
  const okSrc = (v, s) => s === "all" || (s === "dl" ? v.local : !v.local);
  const T = app.taste;
  const sorter = useMemo(() => {
    const m = (v) => T[v.id]?.m ?? -1;
    const base = {
      match: (a, b) => m(b) - m(a),
      new: (a, b) => (b.created_at || "").localeCompare(a.created_at || ""),
      old: (a, b) => (a.created_at || "").localeCompare(b.created_at || ""),
      short: (a, b) => (a.duration || 9e9) - (b.duration || 9e9),
      long: (a, b) => (b.duration || 0) - (a.duration || 0),
      seen: (a, b) => ((b.seen_count || 0) + (b.times_opened || 0)) - ((a.seen_count || 0) + (a.times_opened || 0)),
      random: (a, b) => hash(a.id + seed) - hash(b.id + seed),
    }[order] || (() => 0);
    return (a, b) => (justDl.has(b.id) - justDl.has(a.id)) || base(a, b); // just downloaded first
  }, [order, seed, T, justDl]);
  // The order stays steady while you work: sorted once per order/source change, new arrivals go to the end.
  const frozen = useRef({});
  const counts = useMemo(() => Object.fromEntries(SOURCES.map(([k]) => [k, videos.filter((v) => waiting(v) && okSrc(v, k)).length])), [videos, fullId]); // eslint-disable-line
  const queue = useMemo(() => {
    const list = videos.filter((v) => waiting(v) && okSrc(v, src));
    const key = src + order + seed + (Object.keys(T).length ? "+" : "-");
    const ids = new Set(list.map((v) => v.id));
    if (frozen.current[src]?.k !== key || !frozen.current[src].ids.length) frozen.current[src] = { k: key, ids: [...list].sort((a, b) => sorter(a, b) || a.id.localeCompare(b.id)).map((v) => v.id) };
    const known = new Set(frozen.current[src].ids);
    const extra = list.filter((v) => !known.has(v.id)).sort(sorter).map((v) => v.id);
    return [...frozen.current[src].ids.filter((id) => ids.has(id)), ...extra].map((id) => app.byId[id]);
  }, [videos, src, sorter, fullId]); // eslint-disable-line
  const pv = pinned && app.byId[pinned];
  const q = pv && !queue.some((x) => x.id === pinned) ? [pv, ...queue] : queue;
  useEffect(() => {
    const id = app.reviewFocus;
    if (!id || !app.byId[id]) return;
    setPinned(id); setCursor(id); app.setReviewFocus(null);
  }, [app.reviewFocus]); // eslint-disable-line
  // History: what you already decided (oldest first). Previous walks back through it.
  const [hist, setHist] = useState([]);
  useEffect(() => { api.get("/api/review/history").then(setHist).catch(() => {}); }, []);
  const histIds = useMemo(() => hist.filter((h) => { const x = app.byId[h.id]; return x && okSrc(x, src); }).map((h) => h.id).filter((id) => !q.some((x) => x.id === id)), [hist, app.byId, q, src]); // eslint-disable-line
  const seq = useMemo(() => [...histIds, ...q.map((x) => x.id)], [histIds, q]);
  const v = (cursor && seq.includes(cursor) ? app.byId[cursor] : null) || q[0] || (histIds.length ? app.byId[histIds[histIds.length - 1]] : null);
  const pos = v ? seq.indexOf(v.id) : -1;
  const past = v && histIds.includes(v.id);
  const nav = {
    pos, total: seq.length, canPrev: pos > 0, canNext: pos < seq.length - 1,
    prev: () => pos > 0 && setCursor(seq[pos - 1]), next: () => pos < seq.length - 1 && setCursor(seq[pos + 1]),
    extra: past ? <span className="vp-past">{histIds.length - histIds.indexOf(v.id)} back{q.length > 0 && <a onClick={() => setCursor(q[0].id)}> · back to new</a>}</span> : histIds.length ? <span className="vp-past">{histIds.length} decided before</span> : null,
  };
  // After a decision the video leaves To sort: carry on with the next one in your order.
  const onDecided = () => {
    if (!v) return;
    const i = q.findIndex((x) => x.id === v.id);
    const after = past ? seq[pos + 1] : (q[i + 1] || q[i - 1])?.id;
    if (!past) setHist((h) => [...h.filter((x) => x.id !== v.id), { id: v.id, at: "" }]);
    if (pinned === v.id) setPinned(null);
    setCursor(after || null);
  };
  const upnext = q.filter((x) => x.id !== v?.id).slice(past ? 0 : Math.max(0, q.findIndex((x) => x.id === v?.id)), (past ? 0 : Math.max(0, q.findIndex((x) => x.id === v?.id))) + 10);
  const banner = past ? <><b>{v.status === "rejected" ? "You marked this “not for me”" : v.rating ? `You rated this ${v.rating}★` : "You decided this one"}</b><span>Change anything; a new rating replaces the old one.</span></> : null;
  return (
    <>
      <div className="rv2-bar">
        <div className="seg">{SOURCES.map(([k, l]) => <button key={k} className={src === k ? "on" : ""} onClick={() => { setSrc(k); setCursor(null); }}>{l} <span className="mono">{counts[k]}</span></button>)}</div>
        <span className="rv2-sp" />
        <div className="rv-order">
          <Select value={order} onChange={(x) => { setOrder(x); setCursor(null); }} options={REVIEW_ORDERS} title="Order" />
          {order === "random" && <button className="bicon" title="Shuffle again" onClick={() => { setSeed(String(Date.now() % 100000)); setCursor(null); }}><Icon n="shuffle" /></button>}
        </div>
      </div>
      {v ? (
        <>
          <VideoPanel key="rv" v={v} app={app} nav={nav} keys={active} banner={banner} onDecided={onDecided} playing={playing} setPlaying={setPlaying} />
          {upnext.length > 0 && (
            <>
              <div className="sec-h"><h3>Up next</h3><span>{q.length} to sort</span></div>
              <div className="upnext2">{upnext.map((x) => <button key={x.id} className="mini2" onClick={() => setCursor(x.id)} title={x.title}><Thumb v={x} showBadge={false} /><span>{x.title}</span></button>)}</div>
            </>
          )}
        </>
      ) : (
        <div className="empty-big"><b>All sorted.</b><p>Nothing left in “{SOURCES.find((s) => s[0] === src)[1]}”. Move more in from the Inbox, or switch to Watch.</p>
          <div style={{ display: "flex", gap: 8, justifyContent: "center" }}><button className="btn" onClick={() => app.go("inbox")}><Icon n="inbox" />Open the Inbox</button><button className="btn primary" onClick={() => app.go("browser")}><Icon n="globe" />Open the Browser</button></div></div>
      )}
    </>
  );
}

function WatchPart({ app }) {
  const { videos, stats, jobs } = app;
  const [inbox, setInbox] = useState(null);
  useEffect(() => { api.get("/api/chrome/inbox").then(setInbox).catch(() => {}); }, [jobs.chrome?.at]);
  const [newFinds, setNewFinds] = useState(null);
  const [bk, setBk] = useState(null);
  useEffect(() => { api.get("/api/backup").then(setBk).catch(() => {}); }, []);
  useEffect(() => { api.get("/api/discover").then((d) => setNewFinds(d.shelf)).catch(() => {}); }, []);
  const fullId = (app.folders || []).find((f) => f.kind === "full")?.id;
  const live = videos.filter((v) => v.status !== "rejected" && !v.later_at && !v.inbox && !(v.folders || []).includes(fullId));
  const T = app.taste || {};
  const mOf = (v) => T[v.id]?.m ?? -1;
  const fresh0 = live.filter((v) => !v.rating);
  const picks = fresh0.filter((v) => mOf(v) >= 75).sort((a, b) => mOf(b) - mOf(a));
  const unwatched = fresh0.filter((v) => v.local).sort((a, b) => mOf(b) - mOf(a));
  const watch = live.filter((v) => v.wl_at).sort((a, b) => (b.wl_at || "").localeCompare(a.wl_at || ""));
  const justDl = (jobs.downloads || []).filter((d) => d.status === "done").map((d) => app.byId[d.video_id]).filter(Boolean);
  const favs = live.filter((v) => v.favorite).sort((a, b) => (b.fav_at || "").localeCompare(a.fav_at || ""));
  const recent = useMemo(() => [...live].filter((v) => v.last_visit).sort((a, b) => (b.last_visit > a.last_visit ? 1 : -1)), [live]);
  const rated = stats.rated ?? 0;
  const pct = Math.min(100, Math.round((rated / 30) * 100));
  return (
    <>
      <form className="ask-bar" onSubmit={(e) => { e.preventDefault(); const q = e.target.q.value.trim(); if (q) app.openFind("ask", q); }}>
        <Icon n="search" size={16} /><input name="q" placeholder="Ask: “downloaded chastity 4 stars and up under 20 min”" autoComplete="off" /><kbd>Ctrl Shift F</kbd>
      </form>
      {inbox?.new?.length > 0 && (
        <div className="chrome-inbox">
          <Icon n="globe" /><span><b>{inbox.new.length} video{inbox.new.length > 1 ? "s" : ""} you opened in Chrome</b> aren't in your library yet.</span>
          <button className="btn primary" onClick={() => app.openAddLinks(inbox.new.map((u) => u.url).join("\n"))}>Review &amp; add</button>
          <button className="btn ghost" onClick={async () => { await api.post("/api/chrome/dismiss", { urls: inbox.new.map((u) => u.url) }); setInbox({ ...inbox, new: [] }); }}>Dismiss</button>
        </div>
      )}
      {bk && bk.missing > 0 && bk.videos > 0 && (
        <div className="chrome-inbox"><Icon n="folder" size={18} /><span><b>{bk.missing} video files</b> aren't where the library expects them. Point the app at the folder they're in.</span><button className="btn primary" onClick={() => app.go("settings")}>Find them</button></div>
      )}
      {newFinds?.length > 0 && (
        <div className="chrome-inbox finds-callout"><Icon n="spark" size={18} /><span><b>{newFinds.length} new find{newFinds.length > 1 ? "s" : ""}</b> that videos you loved point to.</span><button className="btn primary" onClick={() => { app.setFindsTab?.("new"); app.go("finds"); }}>See them</button></div>
      )}
      {justDl.length > 0 && <Row title="Just downloaded" sub={justDl.length} items={justDl.slice(0, 14)} app={app} />}
      <Row title="Your watchlist" sub={watch.length} items={watch.slice(0, 14)} app={app} empty="Press W on any video to add it." onAll={() => app.go("watchlist")} />
      {favs.length > 0 && <Row title="♥ Favourites" sub={favs.length} items={favs.slice(0, 14)} app={app} onAll={() => app.go("favourites")} />}
      {picks.length > 0 && <Row title="Top picks for you" sub="not rated yet, best match first" items={picks.slice(0, 14)} app={app} />}
      {unwatched.length > 0 && <Row title="Downloaded, not rated yet" sub={unwatched.length} items={unwatched.slice(0, 14)} app={app} />}
      <Row title="Recently visited" items={recent.slice(0, 14)} app={app} empty="Nothing yet." />
      <div className="train">
        <div className="ring" style={{ "--p": pct }}><span>{rated}</span></div>
        <div><b>{rated >= 30 ? "Your taste engine is on" : "Teach it your taste"}</b><p>{rated} rated so far. {rated >= 30 ? "Every rating and theme sharpens the matches." : "Matches get much better after about 30 ratings."}</p></div>
        <button className="btn" onClick={() => app.go("taste")}>Taste</button>
      </div>
    </>
  );
}
