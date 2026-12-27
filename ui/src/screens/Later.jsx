import { useMemo, useState } from "react";
import Thumb from "../components/Thumb";
import { Icon } from "../components/Icons";
import Match from "../components/Match";
import { api, fmt } from "../api";
import { Select, ask } from "../components/ui";

const SORTS = [
  { value: "parked", label: "Parked most recently" },
  { value: "back", label: "Coming back soonest" },
  { value: "match", label: "Best match" },
  { value: "short", label: "Shortest" },
  { value: "long", label: "Longest" },
];

/** Watch later: videos you don't feel like seeing now. Out of Review and Home until you bring them back. */
export default function Later({ app }) {
  const { videos } = app;
  const [sort, setSort] = useState(() => localStorage.getItem("ah-later-sort") || "parked");
  const [kind, setKind] = useState(() => localStorage.getItem("ah-later-kind") || "all");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(new Set());
  const parked = useMemo(() => videos.filter((v) => v.later_at && !v.inbox), [videos]);
  const shown = useMemo(() => {
    const T = app.taste;
    const r = parked.filter((v) => (kind === "all" || (kind === "file") === !!v.local) &&
      (!q || `${v.id} ${v.title} ${v.tags.join(" ")} ${v.performers || ""} ${v.note || ""}`.toLowerCase().includes(q.toLowerCase())));
    const by = {
      parked: (a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""),
      back: (a, b) => (a.later_until || "9").localeCompare(b.later_until || "9"),
      match: (a, b) => (T[b.id]?.m ?? -1) - (T[a.id]?.m ?? -1),
      short: (a, b) => (a.duration || 9e9) - (b.duration || 9e9),
      long: (a, b) => (b.duration || 0) - (a.duration || 0),
    }[sort];
    return [...r].sort(by);
  }, [parked, kind, q, sort, app.taste]);
  const ids = sel.size ? [...sel] : null;
  const bring = async (list, msg) => {
    await api.post("/api/bulk", { ids: list, action: "unlater" });
    await app.loadVideos(); app.loadStats(); setSel(new Set());
    app.toast(msg || `${list.length} back in Review`);
  };
  const toggle = (id) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  return (
    <section className="screen on later-screen">
      <div className="top">
        <div>
          <h1>Watch later</h1>
          <div className="sub">{parked.length ? `${parked.length} parked · they stay out of Review and Home until you bring them back` : "Nothing parked."}</div>
        </div>
        {parked.length > 0 && <>
          <div className="search"><Icon n="search" size={15} /><input value={q} placeholder="Search…" onChange={(e) => setQ(e.target.value)} /></div>
          <div className="seg">
            {[["all", "All"], ["file", "Files"], ["link", "Links"]].map(([k, l]) => <button key={k} className={kind === k ? "on" : ""} onClick={() => { setKind(k); localStorage.setItem("ah-later-kind", k); }}>{l}</button>)}
          </div>
          <Select variant="filter" value={sort} options={SORTS} onChange={(x) => { setSort(x); localStorage.setItem("ah-later-sort", x); }} render={(o) => <>Sort: <b>{o?.label}</b></>} />
        </>}
      </div>

      {!parked.length ? (
        <div className="empty-big">
          <b>Nothing parked</b>
          <p>In Review press <kbd>L</kbd> (or Watch later) on anything you don't feel like seeing now. The ▾ next to it parks it for a day, a week or a month, then it comes back to Review by itself. Library also has Watch later for many at once.</p>
        </div>
      ) : (<>
        <div className="later-bar">
          <span>{sel.size ? <b>{sel.size} selected</b> : "Click the round selector to pick several"}</span>
          <button className="btn" disabled={!shown.length} onClick={async () => { const list = ids || shown.map((v) => v.id); if (await ask.confirm(`Bring ${list.length} back to Review?`, { ok: "Bring back" })) bring(list); }}><Icon n="review" />{ids ? "Bring selected back" : `Bring all ${shown.length} back`}</button>
          {ids && <>
            <button className="btn" onClick={async () => { await api.post("/api/bulk", { ids, action: "watchlist" }); await app.loadVideos(); app.loadStats(); setSel(new Set()); app.toast(`${ids.length} moved to the watchlist`); }}><Icon n="clock" />Watchlist</button>
            <button className="btn bad" onClick={async () => { if (await ask.confirm(`Mark ${ids.length} as not for me?`, { danger: true, ok: "Not for me", note: "Files go to the Recycle Bin; entries and links stay." })) { ids.forEach((id) => app.decide(app.byId[id], "reject")); setSel(new Set()); } }}><Icon n="trash" />Not for me</button>
            <button className="btn ghost" onClick={() => setSel(new Set())}>Clear</button>
          </>}
        </div>
        <div className="fav-grid">
          {shown.map((v) => (
            <div key={v.id} className={`fav-card later-card ${sel.has(v.id) ? "picked" : ""}`} onClick={() => app.openDetail(v.id, shown.map((x) => x.id))}>
              <Thumb v={v} showBadge={false}>
                <button className={`lc-sel ${sel.has(v.id) ? "on" : ""}`} title="Select" onClick={(e) => { e.stopPropagation(); toggle(v.id); }}>{sel.has(v.id) && <Icon n="check" size={12} />}</button>
                <span className={`card-kind ${v.local ? "file" : "link"}`}>{v.local ? "File" : "Link"}</span>
                {app.taste?.[v.id]?.m != null && <span className="card-match"><Match s={app.taste[v.id]} /></span>}
              </Thumb>
              <div className="fav-info">
                <div className="t" title={v.title}>{v.title}</div>
                <div className="m"><span className="mono">{v.id}</span><span>{v.site}</span><span>{fmt(v.duration)}</span></div>
                <div className="m lc-when">{v.later_until ? <>Back in Review on <b>{v.later_until.slice(0, 10)}</b></> : "Stays here until you bring it back"}</div>
                <div className="lc-acts" onClick={(e) => e.stopPropagation()}>
                  <button className="btn primary" title="Open it in Review now and rate it" onClick={() => { app.setList(v, "later", false); app.go("home", { focus: v.id }); }}><Icon n="star" />Rate now</button>
                  <button className="btn" title="Back to the Review queue" onClick={() => app.setList(v, "later", false)}><Icon n="review" />Back to Review</button>
                  {v.local ? <button className="bicon" title="Play in VLC" onClick={() => app.play(v)}><Icon n="play" /></button>
                    : <button className="bicon" title="Download" onClick={() => app.download(v)}><Icon n="dl" /></button>}
                  <button className="bicon" title="Not for me" onClick={() => app.decide(v, "reject")}><Icon n="x" /></button>
                </div>
              </div>
            </div>
          ))}
        </div>
        {!shown.length && <div className="sel-empty">Nothing matches.</div>}
      </>)}
    </section>
  );
}
