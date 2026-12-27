import { useEffect, useRef, useState } from "react";
import VideoPanel from "./VideoPanel";
import { Icon } from "./Icons";
import Heart from "./Heart";

/** The floating window: the same panel as Home, with the old top bar. ← → walk the list it was opened from. */
export default function VideoWindow({ v, list, app, onClose, keys }) {
  const [leaving, setLeaving] = useState(false);
  const [playing, setPlaying] = useState(() => !!app.playOnOpen?.current);
  const [off, setOff] = useState(null); // drag offset; null = centred
  const drag = useRef(null);
  useEffect(() => { if (app.playOnOpen) app.playOnOpen.current = false; }, []); // eslint-disable-line
  const ids = list && list.length ? list : [v.id];
  const pos = Math.max(0, ids.indexOf(v.id));
  const go = (d) => { const id = ids[pos + d]; if (id && (app.byId[id] || app.extra[id])) app.openDetail(id, ids); }; // extra = Inbox videos (not in the Library list)
  const close = () => { setLeaving(true); setTimeout(onClose, 140); };
  useEffect(() => {
    if (!keys) return undefined;
    const k = (e) => {
      if (e.key !== "Escape" || document.querySelector(".dlg,.sel-menu,.clipper,.dlpick")) return;
      const a = document.activeElement;
      if (/INPUT|TEXTAREA/.test(a?.tagName)) return; // Esc in a box only leaves the box
      e.stopPropagation(); close();
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });
  // Drag the bar to move the window; double-click puts it back in the middle.
  const onDown = (e) => {
    if (e.target.closest("button")) return;
    drag.current = { px: e.clientX, py: e.clientY, x: off?.x || 0, y: off?.y || 0 };
    const move = (ev) => { const d = drag.current; if (d) setOff({ x: d.x + ev.clientX - d.px, y: d.y + ev.clientY - d.py }); };
    const up = () => { drag.current = null; window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  return (
    <>
      <div className={`scrim win-scrim on ${leaving ? "out" : ""}`} onClick={close} />
      <div className={`vwin2 ${leaving ? "out" : ""}`} role="dialog" style={off ? { transform: `translate(calc(-50% + ${off.x}px), calc(-50% + ${off.y}px))` } : undefined}>
        <div className="vwin-h" onPointerDown={onDown} onDoubleClick={() => setOff(null)}>
          <span className="vwin-id">{v.id}</span>
          <Heart v={v} app={app} size={15} />
          <b title={v.title}>{v.title}</b>
          <span className="vwin-nav">
            <button className="bicon" disabled={pos <= 0} title="Previous (←)" onClick={() => go(-1)}><Icon n="back" /></button>
            <span className="mono">{pos + 1} / {ids.length}</span>
            <button className="bicon" disabled={pos >= ids.length - 1} title="Next (→)" onClick={() => go(1)}><Icon n="fwd" /></button>
          </span>
          <button className="bicon" title="Close (Esc)" onClick={close}><Icon n="x" /></button>
        </div>
        <VideoPanel v={v} app={app} keys={keys} playing={playing} setPlaying={setPlaying} bar
          onDecided={(why) => { if (why === "rate" && pos < ids.length - 1) setTimeout(() => go(1), 260); }}
          nav={{ pos, total: ids.length, canPrev: pos > 0, canNext: pos < ids.length - 1, prev: () => go(-1), next: () => go(1) }} />
      </div>
    </>
  );
}
