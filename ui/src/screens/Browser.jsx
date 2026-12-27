import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../components/Icons";
import { api, fmt, shell, STATUS } from "../api";
import { ask, Select } from "../components/ui";

// Mirrors taken from your own history (the main domains are blocked in India).
const DEFAULT_BM = [["xHamster", "https://xhamster46.desi"], ["xMegaDrive", "https://www.xmegadrive.com"], ["xVideos", "https://www.xvv1deos.com"], ["FaPHouse", "https://faphouse2.com"], ["RedTube", "https://www.redtube.net"], ["EroProfile", "https://www.eroprofile.com"]];
const COLORS = ["#e8572a", "#3d8bff", "#d23c3c", "#c58b2c", "#a43ccf", "#38d6d0", "#c8f23a"];

export default function Browser({ app, overlay }) {
  const hostRef = useRef(null);
  const [st, setSt] = useState({ tabs: [], active: null, blocked: 0 });
  const [page, setPage] = useState(null);
  const [addr, setAddr] = useState("");
  const [editingAddr, setEditingAddr] = useState(false);
  const [bm, setBm] = useState(DEFAULT_BM);
  const [busy, setBusy] = useState(false);
  const [panelOpen, setPanelOpenS] = useState(() => localStorage.getItem("ah-panel") !== "0");
  const setPanelOpen = (v) => setPanelOpenS((o) => { const n = typeof v === "function" ? v(o) : v; localStorage.setItem("ah-panel", n ? "1" : "0"); return n; });
  const [reveal, setReveal] = useState(false); // full screen: toolbar shown because the mouse touched the top edge
  const addrRef = useRef(null);
  const hideTimer = useRef(null);
  const fs = app.fs;

  useEffect(() => {
    const t = () => setPanelOpen((o) => !o);
    const f = () => { setReveal(true); setTimeout(() => addrRef.current?.focus(), 230); };
    window.addEventListener("ah-toggle-panel", t);
    window.addEventListener("ah-focus-address", f);
    return () => { window.removeEventListener("ah-toggle-panel", t); window.removeEventListener("ah-focus-address", f); };
  }, []); // eslint-disable-line

  // Full screen: show the toolbar when the mouse reaches the top edge, hide it when it moves away.
  useEffect(() => {
    if (!shell || !fs) { setReveal(false); return; }
    return shell.onPageMouse((zone) => {
      clearTimeout(hideTimer.current);
      if (zone === "top") setReveal(true);
      else if (zone === "away") hideTimer.current = setTimeout(() => { if (document.activeElement !== addrRef.current) setReveal(false); }, 450);
    });
  }, [fs]);

  useEffect(() => {
    api.get("/api/settings").then((s) => { if (s.bookmarks) try { setBm(JSON.parse(s.bookmarks)); } catch { /* keep default */ } });
  }, []);

  useEffect(() => {
    if (!shell) return;
    const offS = shell.browser.onState(setSt);
    const offP = shell.browser.onPage(setPage);
    shell.browser.ensure(DEFAULT_BM[0][1]).then(setSt);
    return () => { offS(); offP(); shell.browser.setBounds(null); };
  }, []);

  // Keep the native browser view glued to the placeholder box, every frame while anything animates.
  useLayoutEffect(() => {
    if (!shell) return;
    const el = hostRef.current;
    let last = "", until = 0, raf = 0;
    const push = () => {
      if (overlay) { last = ""; return shell.browser.setBounds(null); }
      const r = el.getBoundingClientRect();
      const k = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
      if (k === last) return;
      last = k;
      shell.browser.setBounds({ x: r.left, y: r.top, width: r.width, height: r.height });
    };
    const tick = () => { push(); raf = performance.now() < until ? requestAnimationFrame(tick) : 0; };
    const follow = () => { until = performance.now() + 600; if (!raf) raf = requestAnimationFrame(tick); };
    push();
    follow(); // covers the screen's own fade-in
    const ro = new ResizeObserver(push);
    ro.observe(el);
    window.addEventListener("resize", follow);
    document.addEventListener("transitionrun", follow);
    document.addEventListener("transitionend", follow);
    document.addEventListener("animationstart", follow);
    return () => {
      cancelAnimationFrame(raf); ro.disconnect();
      window.removeEventListener("resize", follow);
      document.removeEventListener("transitionrun", follow);
      document.removeEventListener("transitionend", follow);
      document.removeEventListener("animationstart", follow);
    };
  }, [overlay]);

  const tab = st.tabs.find((t) => t.id === st.active);
  useEffect(() => { if (!editingAddr) setAddr(tab?.url === "about:blank" ? "" : tab?.url || ""); }, [tab?.url, editingAddr]);
  const pg = page && page.tabId === st.active ? page : null;
  const info = pg?.info, res = pg?.result;
  const v = res?.video ? app.byId[res.video.id] || res.video : null;

  const saveBm = async (list) => { setBm(list); await api.put("/api/settings", { bookmarks: JSON.stringify(list) }); };
  const act = async (fn, msg) => {
    setBusy(true);
    try { await fn(); app.toast(msg); await app.loadVideos(); app.loadStats(); shell.browser.inspect(); }
    catch (e) { app.toast(e.message); }
    setBusy(false);
  };
  const payload = (status) => ({ url: info.url, title: info.ogTitle || info.title, tags: info.keywords, duration: info.duration, image: info.ogImage, status });
  const basketCount = res?.basket_count ?? app.findsCount;
  const nextBasket = async (skipUrl) => {
    const list = (await api.get("/api/finds?kind=basket")).filter((c) => c.url !== skipUrl);
    app.setFindsCount(list.length);
    if (list.length) shell.browser.navigate(list[0].url);
    else app.toast("Basket is empty");
  };
  // Decide on a basket item, then move straight to the next one.
  const basketDecide = async (fn, msg) => {
    setBusy(true);
    try { await fn(); app.toast(msg); app.loadVideos(); app.loadStats(); await nextBasket(info.url); }
    catch (e) { app.toast(e.message); }
    setBusy(false);
  };

  if (!shell) {
    return (
      <section className="screen on">
        <div className="top"><div><h1>Browser</h1><div className="sub">The built-in browser only works inside the Afterhours app window.</div></div></div>
        <div className="empty-big"><b>Open Afterhours from the desktop shortcut.</b><p>This page is running in a normal browser tab, which can't host another browser inside it.</p></div>
      </section>
    );
  }

  const linkHits = res ? Object.values(res.links || {}).filter((l) => l.id) : [];
  const uniq = new Map(linkHits.map((l) => [l.id, l]));
  const onDisk = [...uniq.values()].filter((l) => l.local).length;
  const rejected = [...uniq.values()].filter((l) => l.status === "rejected").length;

  return (
    <section className="screen on" id="browser">
      <div className={`bwin ${panelOpen && !fs ? "" : "panel-closed"}`}>
        <div className="bmain">
          <div className={`bchrome ${fs && !reveal ? "hidden" : ""}`}><div className="bchrome-in">
          <div className="btabs">
            {st.tabs.map((t, i) => (
              <div key={t.id} className={`btab ${t.id === st.active ? "on" : ""}`} onClick={() => shell.browser.select(t.id)} onAuxClick={(e) => e.button === 1 && shell.browser.close(t.id)}>
                <span className={`fav ${t.loading ? "spin" : ""}`} style={{ background: COLORS[i % COLORS.length] }} />
                <span className="btab-t">{t.title}</span>
                <span className="x" onClick={(e) => { e.stopPropagation(); shell.browser.close(t.id); }}>×</span>
              </div>
            ))}
            <button className="btab-new" title="New tab (Ctrl T)" onClick={() => shell.browser.newTab()}>+</button>
            {st.tabs.length > 2 && (() => {
              const norm = (u) => { try { const x = new URL(u); return x.hostname.replace(/^www\./, "").split(".").slice(-2, -1)[0] + x.pathname.replace(/\/$/, "").toLowerCase(); } catch { return u; } };
              const dupes = st.tabs.length - new Set(st.tabs.map((t) => norm(t.url))).size;
              return (
                <Select variant="btn" className={`tidy ${dupes ? "warn" : ""}`} value="" placeholder={dupes ? `Tidy · ${dupes} duplicate${dupes > 1 ? "s" : ""}` : `Tidy ${st.tabs.length} tabs`} menuWidth={290}
                  options={[{ value: "basket", label: "Send other video tabs to Basket & close" }, ...(dupes ? [{ value: "dupes", label: `Close ${dupes} duplicate tab${dupes > 1 ? "s" : ""}` }] : [])]}
                  onChange={async (m) => { const r = await shell.browser.tidy(m); app.toast(m === "basket" ? `Sent ${r.sent} to your basket · closed ${r.closed} tabs` : `Closed ${r.closed} duplicate tabs`); app.setFindsCount?.((c) => c + (r.sent || 0)); }} />
              );
            })()}
          </div>
          <div className="btool">
            {!fs && <button className={`bicon btog ${app.railOpen ? "" : "off"}`} onClick={() => app.setRailOpen((o) => !o)} title={`${app.railOpen ? "Hide" : "Show"} menu (Ctrl [)`}><Icon n="sideL" /></button>}
            <button className="bicon" disabled={!tab?.canBack} onClick={() => shell.browser.back()} title="Back (Alt ←)"><Icon n="back" /></button>
            <button className="bicon" disabled={!tab?.canFwd} onClick={() => shell.browser.forward()} title="Forward (Alt →)"><Icon n="fwd" /></button>
            <button className="bicon" onClick={() => shell.browser.reload()} title="Reload"><Icon n="reload" /></button>
            <div className="addr">
              <span className="lock">{tab?.url?.startsWith("https") ? "●" : "○"}</span>
              <input ref={addrRef} spellCheck={false} value={addr} placeholder="Type a site or search" onFocus={(e) => { setEditingAddr(true); e.target.select(); }} onBlur={() => { setEditingAddr(false); if (fs) hideTimer.current = setTimeout(() => setReveal(false), 600); }}
                onChange={(e) => setAddr(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { shell.browser.navigate(addr); e.currentTarget.blur(); } }} />
            </div>
            <div className="zoom">
              <button onClick={() => shell.browser.zoom((st.zoom || 1) - 0.1)} title="Zoom out (Ctrl −)">−</button>
              <span className="mono" onClick={() => shell.browser.zoom(1)} title="Reset (Ctrl 0)">{Math.round((st.zoom || 1) * 100)}%</span>
              <button onClick={() => shell.browser.zoom((st.zoom || 1) + 0.1)} title="Zoom in (Ctrl +)">+</button>
            </div>
            <span className="shield" title="Pop-ups, ads and cookie banners blocked since the app opened">◆ {st.blocked} blocked</span>
            {(!panelOpen || fs) && info?.isVideo && !res?.blocked && (
              v ? <span className={`mini-chip ${v.file_path ? "good" : ""}`} title="This page is in your library">{v.id}{v.file_path ? " · on disk" : ""}</span>
                : res?.in_basket ? <span className="mini-chip warn">In basket</span>
                : <button className="mini-chip act" disabled={busy} onClick={() => act(() => api.post("/api/finds/basket", { url: info.url, title: info.ogTitle || info.title, thumb: info.ogImage, duration: info.duration }), "Added to basket")}>+ Basket</button>
            )}
            <button className={`bicon btog ${fs ? "on" : ""}`} onClick={() => shell.fullscreen()} title={fs ? "Exit full screen (F11 or Esc)" : "Full screen (F11)"}><Icon n={fs ? "shrink" : "expand"} /></button>
            {!fs && <button className={`bicon btog ${panelOpen ? "" : "off"}`} onClick={() => setPanelOpen((o) => !o)} title={`${panelOpen ? "Hide" : "Show"} side panel (Ctrl ])`}><Icon n="sideR" /></button>}
          </div>
          <div className={`bmarks-wrap ${fs ? "hidden" : ""}`}><div className="bmarks">
            {bm.map(([n, u], i) => (
              <button key={u} onClick={() => shell.browser.navigate(u)} onContextMenu={async (e) => { e.preventDefault(); if (await ask.confirm(`Remove the bookmark “${n}”?`, { danger: true, ok: "Remove" })) saveBm(bm.filter((_, j) => j !== i)); }} title={`${u} · right-click to remove`}>
                <span className="fav" style={{ background: COLORS[i % COLORS.length] }} />{n}
              </button>
            ))}
            <button style={{ color: "var(--accent)" }} onClick={async () => { if (!tab?.url || tab.url === "about:blank") { app.toast("This tab has no page yet. Open a site first, then bookmark it."); return; } const n = await ask.prompt("Bookmark this page", (tab.title || "").slice(0, 30), { note: tab.url, ok: "Add bookmark" }); if (n) saveBm([...bm, [n, tab.url]]); }}>+ Bookmark this page</button>
          </div></div>
          </div></div>
          <div className="bpage native" ref={hostRef}>
            {overlay && <div className="bpage-paused">Browser paused while a panel is open</div>}
          </div>
        </div>

        <aside className="bside" aria-hidden={!panelOpen || fs}>
          <div className="bside-h"><b>On this page</b><span className="live"><span className="dot" />{tab?.loading ? "loading…" : "reading page"}</span></div>
          <div className="bside-body">
            {basketCount > 0 && !res?.in_basket && (
              <div className="basket-strip">
                <span><b>Basket</b> · {basketCount} waiting</span>
                <button className="btn" onClick={() => nextBasket()}>Go through ▶</button>
              </div>
            )}
            {res?.in_basket && info && (
              <div className="det basket-det">
                <div className="lbl" style={{ color: "var(--warn)" }}>From your basket · {basketCount} left</div>
                <h3>{info.ogTitle || info.title}</h3>
                <div className="meta">{info.duration ? fmt(info.duration) + " · " : ""}decide, then the next one opens</div>
                <div className="acts">
                  <button className="btn primary wide" disabled={busy} onClick={() => basketDecide(async () => { const v = await api.post("/api/browser/save", payload()); app.download({ ...v, url: info.url }); }, "Saved · choose a size")}><Icon n="dl" />Keep &amp; download…</button>
                  <button className="btn" disabled={busy} onClick={() => basketDecide(() => api.post("/api/browser/save", payload("watchlist")), "Added to watchlist")}><Icon n="clock" />Watchlist</button>
                  <button className="btn" disabled={busy} onClick={() => basketDecide(() => api.post("/api/browser/save", payload()), "Saved to library")}><Icon n="save" />Save</button>
                  <button className="btn bad wide" disabled={busy} onClick={() => basketDecide(() => api.post("/api/finds/status", { url: info.url, status: "dismissed" }), "Skipped")}><Icon n="x" />Skip · next</button>
                </div>
              </div>
            )}
            {!info && <p className="hint-s">Open a site. Video pages are detected automatically, and thumbnails you already have get badges.</p>}
            {info && res?.blocked && (
              <div className="det blocked"><div className="lbl" style={{ color: "var(--bad)" }}>Blocked by safety filter</div><p className="summary">This page matched “{res.blocked}”. It won't be saved, downloaded or suggested.</p></div>
            )}
            {info && !res?.blocked && info.isVideo && !res?.in_basket && (
              <div className="det">
                <div className="lbl">{v ? `In your library · ${v.id}` : "Video detected"}</div>
                <h3>{v?.title || info.ogTitle || info.title}</h3>
                <div className="meta">{info.duration ? fmt(info.duration) + " · " : ""}{v ? `${STATUS[v.status]}${v.rating ? ` · ${v.rating}★` : ""}${v.local ? " · on disk" : ""}` : "not saved yet"}</div>
                <div className="rate-row">
                  <span>{v?.rating ? "Your rating" : "Watched it? Rate it"}</span>
                  <div className="rate-stars">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} className={n <= (v?.rating || 0) ? "on" : ""} disabled={busy} title={`${n}★ · keep`}
                        onClick={() => act(async () => { const s = v || await api.post("/api/browser/save", payload()); await api.post(`/api/videos/${s.id}/decide`, { action: "keep", rating: n }); }, `Rated ${n}★`)}>★</button>
                    ))}
                  </div>
                </div>
                {info.keywords?.length > 0 && <div className="why" style={{ margin: "10px 0 0" }}>{info.keywords.slice(0, 10).map((t) => <span key={t} className="chip">{t}</span>)}</div>}
                <div className="acts">
                  {v?.local ? (
                    <button className="btn primary wide" onClick={() => app.play(v)}><Icon n="play" />Play my copy in VLC</button>
                  ) : (
                    <button className="btn primary wide" disabled={busy} onClick={() => act(async () => { const s = await api.post("/api/browser/save", payload()); app.download({ ...s, url: info.url }); }, "Saved · choose a size")}><Icon n="dl" />Download…</button>
                  )}
                  {!v && <button className="btn" disabled={busy} onClick={() => act(() => api.post("/api/finds/basket", { url: info.url, title: info.ogTitle || info.title, thumb: info.ogImage, duration: info.duration }), "Added to basket")}>+ Basket</button>}
                  <button className="btn" disabled={busy} onClick={() => act(() => api.post("/api/browser/save", payload()), "Saved to library")}><Icon n="save" />{v ? "Saved" : "Save"}</button>
                  <button className="btn" disabled={busy} onClick={() => act(() => api.post("/api/browser/save", payload("watchlist")), "Added to watchlist")}><Icon n="clock" />Watchlist</button>
                  {v && <button className="btn" onClick={() => app.openDetail(v.id)}>Details</button>}
                  <button className={`btn bad ${v ? "" : "wide"}`} disabled={busy} onClick={() => act(() => api.post("/api/browser/save", payload("reject")), "Not for me · won't be suggested")}><Icon n="x" />Not for me</button>
                </div>
              </div>
            )}
            {info && !info.isVideo && (
              <div className="stat3">
                <div><b>{info.links.length}</b><small>thumbnails here</small></div>
                <div><b style={{ color: "var(--good)" }}>{onDisk}</b><small>on your disk</small></div>
                <div><b style={{ color: "var(--bad)" }}>{rejected}</b><small>rejected</small></div>
              </div>
            )}
            {info && uniq.size > 0 && (
              <>
                <div className="side-sec"><span>Already in your library</span><span>{uniq.size}</span></div>
                <div className="mlist">
                  {[...uniq.values()].slice(0, 12).map((l) => {
                    const x = app.byId[l.id];
                    return x ? (
                      <div key={l.id} className="mitem" onClick={() => app.openDetail(l.id)}>
                        <div className="mi-id mono">{l.id}</div>
                        <div style={{ minWidth: 0 }}><div className="t">{x.title}</div><div className="s">{STATUS[x.status]}{x.rating ? ` · ${x.rating}★` : ""}{x.local ? " · on disk" : ""}</div></div>
                      </div>
                    ) : null;
                  })}
                </div>
              </>
            )}
            {info?.isVideo && res && <p className="hint-s">Noted {res.recorded} suggestions from this page for the pool. They're only shown to you if they turn up under 2+ videos you rated 4★+.</p>}
            <div className="legend-b">
              <span><i className="lb-have" />on disk</span><span><i className="lb-basket" />in basket</span><span><i className="lb-strong" />strong suggestion</span><span><i className="lb-seen" />seen before</span><span><i className="lb-rej" />not for me</span>
            </div>
            <p className="hint-s">Press <b>+</b> on a thumbnail to add it to your basket. Right-click any link for more. Ctrl / middle-click opens a background tab.</p>
          </div>
          <div className="side-foot">
            <div className="row2">Pop-ups blocked on this tab<b className="mono" style={{ marginLeft: "auto" }}>{tab?.blockedPopups ?? 0}</b></div>
            <button className="chrome-btn" onClick={() => tab?.url && api.post("/api/open-chrome", { url: tab.url })}><Icon n="ext" size={13} /> Open in my real Chrome (Profile 5)</button>
          </div>
        </aside>
      </div>
    </section>
  );
}
