import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import Hls from "hls.js";
import Thumb from "./Thumb";
import { Icon } from "./Icons";
import { api } from "../api";

/** The in-app player. Files play from disk; links play the site's own video through the engine (nothing saved).
 *  Space (handled by the panel) calls toggle(). If a site refuses, it says so and offers the Browser. */
const Player = forwardRef(function Player({ v, playing, setPlaying, onOpenPage }, ref) {
  const vid = useRef(null);
  const hls = useRef(null);
  const [state, setState] = useState("idle"); // idle | loading | ready | error
  const [err, setErr] = useState("");
  const [q, setQ] = useState(null);
  const pendingSeek = useRef(null);

  useImperativeHandle(ref, () => ({
    toggle() {
      if (!playing) { setPlaying(true); return; }
      const el = vid.current;
      if (!el || state !== "ready") return;
      if (el.paused) el.play().catch(() => {}); else el.pause();
    },
    seek(t) {
      if (!playing) { pendingSeek.current = t; setPlaying(true); return; }
      if (vid.current) { vid.current.currentTime = t; vid.current.play().catch(() => {}); }
    },
    skip(d) { if (vid.current && state === "ready") vid.current.currentTime = Math.max(0, vid.current.currentTime + d); },
  }), [playing, state, setPlaying]);

  useEffect(() => {
    const cleanup = () => { hls.current?.destroy(); hls.current = null; if (vid.current) { vid.current.removeAttribute("src"); vid.current.load(); } };
    if (!playing) { cleanup(); setState("idle"); return undefined; }
    let dead = false;
    setState("loading"); setErr(""); setQ(null);
    const el = vid.current;
    const go = () => { if (pendingSeek.current != null) { el.currentTime = pendingSeek.current; pendingSeek.current = null; } el.play().catch(() => {}); };
    if (v.local) {
      el.src = `${api.base}/api/videos/${v.id}/stream`;
      el.onloadedmetadata = () => { if (!dead) { setState("ready"); go(); } };
      el.onerror = () => !dead && (setState("error"), setErr("Couldn't open the file. It may have moved; try VLC."));
    } else {
      api.get(`/api/videos/${v.id}/remote`).then((r) => {
        if (dead) return;
        setQ(r.height);
        const src = api.base + r.src;
        if (r.kind === "hls" && Hls.isSupported()) {
          const h = new Hls({ maxBufferLength: 30 });
          hls.current = h;
          h.on(Hls.Events.MANIFEST_PARSED, () => { if (!dead) { setState("ready"); go(); } });
          h.on(Hls.Events.ERROR, (_, d) => { if (d.fatal && !dead) { setState("error"); setErr("The site stopped sending the video."); } });
          h.loadSource(src); h.attachMedia(el);
        } else {
          el.src = src;
          el.onloadedmetadata = () => { if (!dead) { setState("ready"); go(); } };
          el.onerror = () => !dead && (setState("error"), setErr("The site's video didn't load."));
        }
      }).catch((e) => { if (!dead) { setState("error"); setErr(e.message); } });
    }
    return () => { dead = true; cleanup(); };
  }, [playing, v.id, v.local]); // eslint-disable-line

  return (
    <div className={`player ${playing ? "on" : ""}`}>
      <video ref={vid} controls={state === "ready"} playsInline style={{ display: playing && state === "ready" ? "block" : "none" }} />
      {!(playing && state === "ready") && (
        <div className="player-cover" onClick={() => (state === "error" ? null : setPlaying(true))}>
          <Thumb v={v} showBadge={false} />
          {state === "idle" && <span className="player-play"><Icon n="play" size={30} /></span>}
          {state === "loading" && <span className="player-msg">{v.local ? "Opening…" : "Getting the video from the site… (a few seconds)"}</span>}
          {state === "error" && (
            <span className="player-msg err">
              <b>{v.local ? "Can't play it here" : "This site won't play inside the app"}</b><small>{err}</small>
              <span className="player-err-acts">
                {!v.local && onOpenPage && <button className="btn" onClick={(e) => { e.stopPropagation(); onOpenPage(); }}><Icon n="globe" />Open in the Browser tab</button>}
                <button className="btn ghost" onClick={(e) => { e.stopPropagation(); setPlaying(false); }}>Close</button>
              </span>
            </span>
          )}
        </div>
      )}
      {playing && state === "ready" && !v.local && q ? <span className="player-q">{q}p · from the site</span> : null}
    </div>
  );
});
export default Player;
