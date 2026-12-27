import { useMemo, useState } from "react";
import Thumb from "../components/Thumb";
import Heart from "../components/Heart";
import { Icon } from "../components/Icons";
import { api, fmt } from "../api";
import { Select, ask } from "../components/ui";

const SORTS = [
  { value: "added", label: "Recently favourited" },
  { value: "rating", label: "Highest rated" },
  { value: "long", label: "Longest" },
  { value: "short", label: "Shortest" },
  { value: "played", label: "Most played" },
];

/** Your favourites: a separate, protected shelf. */
export default function Favourites({ app }) {
  const { videos } = app;
  const [sort, setSort] = useState(() => localStorage.getItem("ah-fav-sort") || "added");
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  const favs = useMemo(() => videos.filter((v) => v.favorite), [videos]);
  const cats = useMemo(() => {
    const c = {};
    favs.forEach((v) => (c[v.category] = (c[v.category] || 0) + 1));
    return Object.entries(c).sort((a, b) => b[1] - a[1]);
  }, [favs]);
  const shown = useMemo(() => {
    const r = favs.filter((v) => (!cat || v.category === cat) && (!q || `${v.id} ${v.title} ${v.tags.join(" ")} ${v.performers || ""} ${v.note || ""}`.toLowerCase().includes(q.toLowerCase())));
    const by = {
      added: (a, b) => (b.fav_at || "").localeCompare(a.fav_at || ""),
      rating: (a, b) => (b.rating || 0) - (a.rating || 0),
      long: (a, b) => (b.duration || 0) - (a.duration || 0),
      short: (a, b) => (a.duration || 0) - (b.duration || 0),
      played: (a, b) => (b.times_opened || 0) - (a.times_opened || 0),
    }[sort];
    return [...r].sort(by);
  }, [favs, cat, q, sort]);
  const notLocal = favs.filter((v) => !v.local);
  const hours = favs.reduce((n, v) => n + (v.duration || 0), 0) / 3600;
  const fives = videos.filter((v) => !v.favorite && v.rating === 5 && v.status !== "rejected");

  const seed = async () => {
    if (!(await ask.confirm(`Add your ${fives.length} 5★ videos to favourites?`, { note: "You can take any of them out again with the heart.", ok: "Add them" }))) return;
    for (const v of fives) await api.patch(`/api/videos/${v.id}`, { favorite: 1 });
    await app.loadVideos(); app.toast(`${fives.length} videos added to favourites`);
  };
  const saveAll = async () => {
    for (const v of notLocal) await api.post("/api/downloads", { url: v.url, video_id: v.id, title: v.title });
    app.toast(`Queued ${notLocal.length} favourites for download`);
  };

  return (
    <section className="screen on fav-screen">
      <div className="fav-hero">
        <div className="fav-glow" />
        <div className="fav-h">
          <Icon n="heart" size={30} />
          <div>
            <h1>Favourites</h1>
            <div className="sub">{favs.length ? `${favs.length} videos · ${hours.toFixed(1)} hours · ${favs.length - notLocal.length} on this laptop` : "The ones you love most. Kept safe, never suggested for deletion."}</div>
          </div>
          <span style={{ flex: 1 }} />
          {notLocal.length > 0 && <button className="btn" onClick={saveAll} title="So a deleted page can't take them away"><Icon n="dl" />Download {notLocal.length} not saved yet</button>}
        </div>
        {favs.length > 0 && (
          <div className="fav-tools">
            <div className="search"><Icon n="search" size={15} /><input value={q} placeholder="Search favourites…" onChange={(e) => setQ(e.target.value)} /></div>
            <div className="fav-chips">
              <button className={!cat ? "on" : ""} onClick={() => setCat("")}>All <span>{favs.length}</span></button>
              {cats.map(([c, n]) => <button key={c} className={cat === c ? "on" : ""} onClick={() => setCat(cat === c ? "" : c)}>{c} <span>{n}</span></button>)}
            </div>
            <Select variant="filter" value={sort} options={SORTS} onChange={(x) => { setSort(x); localStorage.setItem("ah-fav-sort", x); }} render={(o) => <>Sort: <b>{o?.label}</b></>} />
          </div>
        )}
      </div>

      {!favs.length ? (
        <div className="empty-big fav-empty">
          <div className="fav-big-heart"><Icon n="heart" size={54} /></div>
          <b>Nothing here yet</b>
          <p>Tap the heart on any video (or press <kbd>F</kbd> in Review and in a video's window). Favourites are your own shelf, separate from ratings.</p>
          {fives.length > 0 && <button className="btn primary" onClick={seed}><Icon n="heart" />Start with my {fives.length} 5★ videos</button>}
        </div>
      ) : (
        <div className="fav-grid">
          {shown.map((v) => (
            <div key={v.id} className="fav-card" onClick={() => app.openDetail(v.id, shown.map((x) => x.id))}>
              <Thumb v={v}>
                <Heart v={v} app={app} size={16} className="fav-heart" />
                {v.local ? <button className="fav-play" title="Play in VLC" onClick={(e) => { e.stopPropagation(); app.play(v); }}><Icon n="play" size={22} /></button>
                  : <span className="fav-cloud" title="Only a link: download it to keep it safe"><Icon n="globe" size={13} />link only</span>}
              </Thumb>
              <div className="fav-info">
                <div className="t" title={v.title}>{v.title}</div>
                <div className="m"><span className="stars-s">{"★".repeat(v.rating || 0)}</span><span>{v.category}</span><span>{fmt(v.duration)}</span></div>
                {v.note && <div className="n">“{v.note}”</div>}
              </div>
            </div>
          ))}
        </div>
      )}
      {favs.length > 0 && fives.length > 0 && <p className="hint-s" style={{ marginTop: 24 }}>{fives.length} of your 5★ videos aren't favourites. <a onClick={seed}>Add them all</a></p>}
    </section>
  );
}
