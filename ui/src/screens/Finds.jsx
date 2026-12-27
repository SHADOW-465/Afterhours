import { useCallback, useEffect, useState } from "react";
import { Icon } from "../components/Icons";
import { Select } from "../components/ui";
import { api, fmt, hueOf, shell } from "../api";

function CandThumb({ c }) {
  const [bad, setBad] = useState(false);
  const h = hueOf(c.key);
  return (
    <div className="thumb real">
      {c.thumb && !bad ? (
        <img className="cand-img" src={c.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} />
      ) : (
        <div className="art" style={{ background: `linear-gradient(160deg, hsl(${h} 25% 18%), hsl(${(h + 190) % 360} 18% 9%))` }} />
      )}
      {c.duration ? <span className="dur">{fmt(c.duration)}</span> : null}
      <span className="local remote">{c.site}</span>
    </div>
  );
}

export default function Finds({ app }) {
  const [tab, setTab] = useState(app.findsTab || "new");
  const [disc, setDisc] = useState(null);
  const [items, setItems] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  const [trail, setTrail] = useState(null);
  const load = useCallback(async () => {
    if (tab === "trail") { setTrail(await api.get("/api/trail/starts")); setLoading(false); return; }
    if (tab === "new") { const d = await api.get("/api/discover"); setDisc(d); setItems(d.shelf); setLoading(false); return; }
    const [list, st] = await Promise.all([api.get(`/api/finds?kind=${tab}`), api.get("/api/finds/stats")]);
    setItems(list); setStats(st); setLoading(false);
    app.setFindsCount(st.basket);
  }, [tab]); // eslint-disable-line
  useEffect(() => { setLoading(true); load(); }, [load]);
  useEffect(() => shell?.onFindsChanged?.(load), [load]);

  const act = async (c, action) => {
    setItems((xs) => xs.filter((x) => x.key !== c.key));
    try {
      if (action === "skip") await api.post("/api/finds/status", { key: c.key, status: "dismissed" });
      else if (action === "basket") await api.post("/api/finds/basket", { url: c.url, title: c.title, thumb: c.thumb, duration: c.duration });
      else await api.post("/api/finds/promote", { key: c.key, action });
      app.toast({ skip: "Skipped · won't show again", basket: "Moved to basket", save: "Saved to library", watchlist: "Added to watchlist", download: "Saved and queued for download", reject: "Not for me" }[action]);
      if (action !== "skip" && action !== "basket") { app.loadVideos(); app.loadStats(); }
    } catch (e) { app.toast(e.message); }
    load();
  };
  const open = (c) => {
    if (!shell) return app.toast("Open the app window to browse");
    app.go("browser");
    setTimeout(() => shell.browser.newTab(c.url), 150);
  };
  const walk = () => {
    if (!shell || !items.length) return;
    app.go("browser");
    setTimeout(() => shell.browser.navigate(items[0].url), 150);
  };

  const strongCount = tab === "suggested" ? items.filter((c) => c.strong).length : 0;
  const shown = tab === "suggested" ? items.slice(0, 120) : items;

  return (
    <section className="screen on">
      <div className="top">
        <div>
          <h1>Finds</h1>
          <div className="sub">New finds the app discovered from videos you loved, your basket, and suggestions from pages you browsed.</div>
        </div>
        {tab === "basket" && items.length > 0 && <button className="btn primary" style={{ marginLeft: "auto" }} onClick={walk}><Icon n="play" />Go through basket ({items.length})</button>}
      </div>
      <div className="tabs">
        <button className={`tab ${tab === "new" ? "on" : ""}`} onClick={() => setTab("new")}>New finds<span>{disc ? disc.shelf.length : ""}</span></button>
        <button className={`tab ${tab === "basket" ? "on" : ""}`} onClick={() => setTab("basket")}>Basket<span>{stats?.basket ?? ""}</span></button>
        <button className={`tab ${tab === "suggested" ? "on" : ""}`} onClick={() => setTab("suggested")}>Suggested for you</button>
        <button className={`tab ${tab === "trail" ? "on" : ""}`} onClick={() => setTab("trail")}>Trail</button>
        <button className={`tab ${tab === "how" ? "on" : ""}`} onClick={() => setTab("how")}>How the pool works</button>
      </div>

      {tab === "how" && stats && (
        <div className="taste">
          <div className="panel">
            <h3>Suggestion pool</h3>
            <p className="hint">Every video page you open, the app quietly notes the related videos shown under it. Nothing is added to your library or basket on its own.</p>
            <div className="stat3" style={{ marginBottom: 16 }}>
              <div><b>{stats.pages_read}</b><small>video pages read</small></div>
              <div><b>{stats.pool}</b><small>suggestions held</small></div>
              <div><b>{stats.dismissed}</b><small>skipped (hidden)</small></div>
            </div>
            <ul className="how">
              <li><b>Strong</b> = {stats.strong_rule}. Strong ones show here and get an orange “★ Suggested ×N” badge on the site.</li>
              <li>Each suggestion counts more when the video it appeared under is rated higher: 5★ = +3, 4★ = +2, 3★ = +0.5, low ratings and “not for me” count against it.</li>
              <li>Scores update the moment you rate something, including suggestions collected earlier.</li>
              <li>Anything not strong is <b>deleted after {stats.pool_days} days</b>. Change this in Settings.</li>
            </ul>
            <button className="btn" onClick={async () => { const r = await api.post("/api/finds/prune", { force: true }); app.toast(`Cleared ${r.removed} weak suggestions`); load(); }}>Clear weak suggestions now</button>
          </div>
          <div className="panel">
            <h3>Basket</h3>
            <p className="hint">Your own picks. Press <b>+</b> on any thumbnail in the Browser, or right-click a link → Add to basket.</p>
            <ul className="how">
              <li><b>Go through basket</b> opens each item in the Browser. The side panel shows Save · Watchlist · Download · Skip, then moves to the next one.</li>
              <li>Basket items never expire. They leave when you decide.</li>
            </ul>
          </div>
        </div>
      )}

      {tab === "new" && disc && (
        <div className="pool-note disc-note">
          <span>
            The app reads the related videos under the {disc.settings.min_rating}★+ and ♥ videos you love, {disc.settings.per_day} pages a day at most, slowly. A find shows here when <b>2+ loved videos point to it</b>, or one ♥/5★ video does and 2+ of your themes match. Nothing is added without your OK.
            {disc.state.running ? <> · <b>reading {disc.state.done}/{disc.state.total}</b></> : disc.due ? <> · {disc.due} loved pages still to read</> : <> · all loved pages read</>}
          </span>
          <div className="disc-acts">
            <Select variant="btn" value={String(disc.settings.min_rating)} onChange={async (x) => setDisc(await api.put("/api/discover", { min_rating: +x }))}
              options={[{ value: "5", label: "From 5★ + ♥" }, { value: "4", label: "From 4★+ and ♥" }, { value: "3", label: "From 3★+ and ♥" }]} />
            <Select variant="btn" value={disc.settings.enabled ? "on" : "off"} onChange={async (x) => setDisc(await api.put("/api/discover", { enabled: x === "on" }))}
              options={[{ value: "on", label: "Auto: every 3 h" }, { value: "off", label: "Auto: off" }]} />
            <button className="btn" disabled={disc.state.running} onClick={async () => { await api.post("/api/discover/run"); app.toast("Reading loved pages in the background…"); setTimeout(load, 4000); }}>Look now</button>
          </div>
        </div>
      )}

      {tab === "suggested" && !loading && (
        <div className={`pool-note ${strongCount ? "" : "warn"}`}>
          {strongCount
            ? <><b>{strongCount} strong</b> · suggested under 2+ videos you rated 4★ or more. Weaker ones below are ranked by how many different pages suggested them.</>
            : <>No strong suggestions yet. They need ratings: so far you've rated <b>{app.stats.rated || 0}</b> videos. Until then this list only shows videos suggested under 2+ different pages, ranked by count.</>}
        </div>
      )}

      {tab === "trail" && trail && (
        <div className="trail-view">
          <div className="pool-note">
            <b>{trail.stats.edges}</b> times you went from one video to another ({trail.stats.from_chrome} rebuilt from Chrome, {trail.stats.from_app} recorded in this app).
            {" "}A good starting point is a video whose trail led you to videos you later rated 4★ or more.
            <button className="btn ghost" style={{ marginLeft: 8 }} onClick={async () => { await app.syncChrome(); load(); }}>Sync from Chrome</button>
          </div>
          {!trail.starts.length ? <div className="empty-big"><b>No keepers reached yet.</b><p>Rate more videos 4★+ and this fills in.</p></div> : (
            <div className="starts">
              {trail.starts.map((s, i) => (
                <div key={s.key} className="start-row">
                  <span className="start-n mono">{i + 1}</span>
                  <div className="start-main">
                    <div className="start-t">{s.id ? <b className="mono">{s.id}</b> : null} {s.title || s.url}</div>
                    <div className="start-m">led to <b>{s.keepers} keeper{s.keepers > 1 ? "s" : ""}</b> within 3 clicks · {s.reached} videos reached</div>
                    <div className="src">{s.keeper_ids.map((k) => <span key={k} className="chip plus" onClick={() => app.openDetail(k, s.keeper_ids)}>{k} {app.byId[k]?.rating ? `${app.byId[k].rating}★` : ""}</span>)}</div>
                  </div>
                  <div className="start-acts">
                    {s.id && <button className="btn ghost" onClick={() => app.openDetail(s.id)}>Details</button>}
                    {shell && <button className="btn primary" onClick={() => { app.go("browser"); setTimeout(() => shell.browser.newTab(s.url), 150); }}><Icon n="globe" />Start here</button>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab !== "how" && tab !== "trail" && (loading ? <div className="empty-row">Loading…</div> : shown.length === 0 ? (
        <div className="empty-big">
          {tab === "new" ? <><b>No new finds yet.</b><p>They appear once 2+ of your loved videos point to the same video. Rate more 4–5★, or press Look now.</p></>
            : tab === "basket" ? <><b>Basket is empty.</b><p>In the Browser, press <b>+</b> on a thumbnail, or right-click a link → Add to basket.</p></>
            : <><b>Nothing yet.</b><p>Open a few video pages in the Browser. Suggestions that appear under 2 or more of them show up here.</p></>}
          {shell && <button className="btn primary" onClick={() => app.go("browser")}><Icon n="globe" />Open the Browser</button>}
        </div>
      ) : (
        <div className="grid finds-grid">
          {shown.map((c) => (
            <div key={c.key} className={`card cand ${c.strong ? "strong" : ""}`}>
              <div onClick={() => open(c)} style={{ cursor: "pointer" }}><CandThumb c={c} /></div>
              <div className="info">
                <div className="t" title={c.title}>{c.title || c.url}</div>
                <div className="m">
                  {c.strong ? <span className="pct">★ strong · {c.score}</span> : null}
                  {c.match != null && <span className={`match ${c.match >= 80 ? "hi" : c.match >= 60 ? "mid" : "lo"}`} title={`Theme words in the title: ${(c.match_themes || []).join(", ")}`}>{c.match}%</span>}
                  {c.seen_under ? <span>suggested under {c.seen_under} page{c.seen_under > 1 ? "s" : ""}</span> : <span>{c.site}</span>}
                </div>
                {c.reason && <div className="cand-why">{c.reason}</div>}
                {c.sources?.some((s) => s.id) && (
                  <div className="src">
                    {c.sources.filter((s) => s.id).slice(0, 4).map((s) => (
                      <span key={s.key} className={`chip ${s.rating >= 4 ? "plus" : s.weight < 0 ? "minus" : ""}`} onClick={() => app.openDetail(s.id)} title={s.title}>
                        {s.id}{s.rating ? ` ${s.rating}★` : ""}
                      </span>
                    ))}
                  </div>
                )}
                <div className="cand-acts">
                  <button className="btn" title="Open in the Browser" onClick={() => open(c)}><Icon n="globe" /></button>
                  {(tab === "suggested" || tab === "new") && <button className="btn" title="Move to basket" onClick={() => act(c, "basket")}><Icon n="bag" /></button>}
                  {tab === "new" && <button className="btn" title="Save to library as a link" onClick={() => act(c, "save")}><Icon n="plus" /></button>}
                  <button className="btn" title="Add to watchlist" onClick={() => act(c, "watchlist")}><Icon n="clock" /></button>
                  <button className="btn" title="Download (yt-dlp)" onClick={() => act(c, "download")}><Icon n="dl" /></button>
                  <button className="btn bad" title="Skip · never show again" onClick={() => act(c, "skip")}><Icon n="x" /></button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}
