import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icons";
import { api, fmtSize } from "../api";
import Thumb from "./Thumb";

/** Downloads tray at the bottom of the menu: what's downloading, what finished or failed, videos found in your
 *  Windows Downloads folder, and (folded) the app's background work. */
export default function Downloads({ app }) {
  const { jobs } = app;
  const [open, setOpen] = useState(false);
  const [bg, setBg] = useState(false);
  const [found, setFound] = useState({ items: [] });
  const box = useRef(null);
  useEffect(() => {
    const load = () => api.get("/api/dlwatch").then(setFound).catch(() => {});
    load(); const t = setInterval(load, open ? 5000 : 20000);
    return () => clearInterval(t);
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    setTimeout(() => window.addEventListener("mousedown", close), 0);
    window.addEventListener("keydown", esc, true);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("keydown", esc, true); };
  }, [open]);
  const dl = jobs.downloads || [];
  const active = dl.filter((d) => ["queued", "running"].includes(d.status));
  const running = active.find((d) => d.status === "running");
  const failed = dl.filter((d) => ["failed", "blocked"].includes(d.status));
  const done = dl.filter((d) => d.status === "done");
  const items = found.items || [];
  const m = jobs.media || {};
  const bgJobs = [
    m.running && { t: "Making pictures and previews for downloaded files", d: m.done, n: m.total },
    jobs.meta?.running && { t: "Getting pictures and details for links", sub: [`${(jobs.meta.left || 0).toLocaleString("en-IN")} left`, jobs.meta.vpn ? `${jobs.meta.vpn.toLocaleString("en-IN")} need VPN` : "", jobs.meta.dead ? `${jobs.meta.dead.toLocaleString("en-IN")} no longer work` : ""].filter(Boolean).join(" · ") },
    jobs.speech?.current && { t: `Writing the transcript of ${jobs.speech.current}`, d: Math.round((jobs.speech.progress || 0) * 100), n: 100, sub: `${jobs.speech.queue} waiting` },
    jobs.visual?.running && { t: "Visual fingerprints (for “looks like”)", d: jobs.visual.done, n: jobs.visual.total },
    jobs.storage?.running && { t: `Moving videos to ${jobs.storage.target}`, d: jobs.storage.done, n: jobs.storage.total },
    app.cats?.state?.running && { t: "Sorting videos into categories", d: app.cats.state.done, n: app.cats.state.total },
  ].filter(Boolean);
  const eta = (s) => (s > 5400 ? `about ${Math.round(s / 3600)} hours left` : s > 90 ? `about ${Math.round(s / 60)} min left` : "almost done");
  const sum = running ? `${Math.round(running.progress || 0)}% · ${running.title || "downloading"}` : active.length ? `${active.length} waiting` : items.length ? `${items.length} new in Downloads` : failed.length ? `${failed.length} failed` : bgJobs.length ? "Working in the background" : "No downloads";
  const hot = active.length || items.length || failed.length;
  const act = async (fn, msg) => { try { await fn(); if (msg) app.toast(msg); app.loadJobs?.(); api.get("/api/dlwatch").then(setFound); } catch (e) { app.toast(e.message); } };
  return (
    <div className="dltray" ref={box}>
      <button className={`dltray-b ${hot ? "hot" : ""}`} onClick={() => setOpen((o) => !o)} title="Downloads">
        <Icon n="dl" size={15} /><span className="dltray-s">{sum}</span>
        {running && <i className="dltray-bar" style={{ width: `${running.progress || 0}%` }} />}
        {items.length > 0 && <b className="dltray-n">{items.length}</b>}
      </button>
      {open && (
        <div className="dltray-pop">
          <div className="dlp-h"><b>Downloads</b><span>{found.on ? `watching ${found.dir}` : "Downloads folder not watched"}</span></div>
          {items.length > 0 && (
            <section>
              <h5>New videos in your Downloads folder</h5>
              {items.map((x) => (
                <div key={x.path} className="dlp-row found">
                  <div className="dlp-t"><b title={x.name}>{x.title || x.name}</b>
                    <small>{fmtSize(x.size)}{x.height ? ` · ${x.height}p` : ""} · {x.guess ? <>looks like <span className="mono">{x.guess.id}</span> “{x.guess.title.slice(0, 50)}”{x.guess.inbox ? " (in your Inbox)" : ""}{x.guess.sure ? " · same length" : ""}</> : "no matching link found"}</small></div>
                  <div className="dlp-acts">
                    {x.guess && <button className="btn primary" onClick={() => act(() => api.post("/api/dlwatch/add", { path: x.path, video_id: x.guess.id }), `Added · attached to ${x.guess.id}`)}>Add to {x.guess.id}</button>}
                    <button className={`btn ${x.guess ? "" : "primary"}`} onClick={() => act(() => api.post("/api/dlwatch/add", { path: x.path }), "Added to the library as a new video")}>{x.guess ? "Add as new" : "Add to library"}</button>
                    <button className="bicon" title="Leave it there (don't ask again)" onClick={() => act(() => api.post("/api/dlwatch/dismiss", { path: x.path }))}><Icon n="x" /></button>
                  </div>
                </div>
              ))}
              <p className="hint-s">Adding moves the file into your Afterhours folder; it then waits in Home → Review.</p>
            </section>
          )}
          {active.length > 0 && (
            <section>
              <h5>Downloading</h5>
              {active.map((d) => (
                <div key={d.id} className="dlp-row">
                  <div className="dlp-t"><b>{d.title || d.url}</b><small>{d.status === "running" ? `${Math.round(d.progress || 0)}% · ${d.speed || ""} · ${d.eta ? `${d.eta} left` : ""}` : "Waiting"}</small>
                    <div className="bar"><i style={{ width: `${d.progress || 0}%` }} /></div></div>
                  <button className="bicon" title={d.status === "running" ? "Cancel (the part downloaded so far is deleted)" : "Remove from the queue"} onClick={() => act(() => api.post(`/api/downloads/${d.id}/cancel`), "Cancelled")}><Icon n="x" /></button>
                </div>
              ))}
            </section>
          )}
          {failed.length > 0 && (
            <section>
              <h5>Failed</h5>
              {failed.map((d) => (
                <div key={d.id} className="dlp-row bad">
                  <div className="dlp-t"><b>{d.title || d.url}</b><small>{(d.error || d.status).slice(0, 140)}</small></div>
                  <div className="dlp-acts"><button className="btn" onClick={() => act(() => api.post(`/api/downloads/${d.id}/retry`), "Trying again")}>Retry</button>
                    <button className="bicon" title="Remove from this list" onClick={() => act(() => api.del(`/api/downloads/${d.id}`))}><Icon n="x" /></button></div>
                </div>
              ))}
            </section>
          )}
          {done.length > 0 && (
            <section>
              <h5>Finished</h5>
              {done.slice(0, 8).map((d) => {
                const v = app.byId[d.video_id];
                return (
                  <div key={d.id} className="dlp-row">
                    {v && <Thumb v={v} mini />}
                    <div className="dlp-t"><b>{d.title || d.url}</b><small>{v?.rating ? `${v.rating}★` : "not rated yet"}</small></div>
                    <div className="dlp-acts">{v && <button className="btn" onClick={() => { setOpen(false); app.go("home", { focus: v.id }); }}>Watch &amp; rate</button>}
                      <button className="bicon" title="Remove from this list (the video stays)" onClick={() => act(() => api.del(`/api/downloads/${d.id}`))}><Icon n="x" /></button></div>
                  </div>
                );
              })}
            </section>
          )}
          {!items.length && !active.length && !failed.length && !done.length && <p className="hint-s" style={{ padding: "6px 4px" }}>Nothing yet. Press D on a link to download it, or save a video in any browser: it shows up here.</p>}
          <button className="dlp-bg-t" onClick={() => setBg((b) => !b)}>{bg ? "▾" : "▸"} Background work {bgJobs.length ? `· ${bgJobs.length} running` : "· nothing running"}</button>
          {bg && bgJobs.map((j, i) => (
            <div key={i} className="dlp-row bgj">
              <div className="dlp-t"><b>{j.t}</b><small>{j.n ? `${j.d.toLocaleString("en-IN")} of ${j.n.toLocaleString("en-IN")}` : ""}{j.eta ? ` · ${eta(j.eta)}` : ""}{j.sub ? `${j.n ? " · " : ""}${j.sub}` : ""}</small>
                {j.n ? <div className="bar ai"><i style={{ width: `${(j.d / Math.max(1, j.n)) * 100}%` }} /></div> : null}</div>
            </div>
          ))}
          {bg && jobs.meta?.vpn > 0 && (
            <div className="dlp-row bgj">
              <div className="dlp-t"><b>{jobs.meta.vpn.toLocaleString("en-IN")} links need a VPN</b><small>Their sites didn't answer on this connection. Turn Proton VPN on, then try again.</small></div>
              <div className="dlp-acts"><button className="btn" onClick={() => act(() => api.post("/api/meta/retry-vpn"), "Trying those links again")}>Try again</button></div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
