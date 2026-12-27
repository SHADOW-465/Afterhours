import { useRef, useState } from "react";
import { api, media, fmt, hueOf } from "../api";

function art(h) {
  const a = (h + 30) % 360, b = (h + 190) % 360;
  return `radial-gradient(40% 50% at 30% 40%, hsl(${h} 45% 38%) 0%, transparent 70%),radial-gradient(35% 45% at 72% 60%, hsl(${a} 40% 30%) 0%, transparent 70%),radial-gradient(60% 60% at 50% 100%, hsl(${b} 25% 20%) 0%, transparent 70%),linear-gradient(160deg, hsl(${h} 18% 14%), hsl(${b} 14% 8%))`;
}

const FRAMES = 12;

/** Thumbnail with hover-scrub through the 12-frame sprite when available. */
export default function Thumb({ v, className = "", children, mini = false, showBadge = true }) {
  const [f, setF] = useState(null);
  const ref = useRef(null);
  const hasSprite = v.sprite === 1;
  const hasThumb = v.thumb === 1;
  const onMove = (e) => {
    const r = ref.current.getBoundingClientRect();
    setF(Math.min(0.999, Math.max(0, (e.clientX - r.left) / r.width)));
  };
  const idx = f === null ? null : Math.floor(f * FRAMES);
  let style;
  if (hasSprite && idx !== null) {
    style = { backgroundImage: `url("${media(v.id, "sprite")}")`, backgroundSize: `${FRAMES * 100}% 100%`, backgroundPosition: `${(idx / (FRAMES - 1)) * 100}% 0` };
  } else if (hasThumb) {
    style = { backgroundImage: `url("${media(v.id, "thumb")}")`, backgroundSize: "cover", backgroundPosition: "center" };
  } else if (v.remote_thumb) {
    style = { backgroundImage: `url("${v.remote_thumb.startsWith("/") ? api.base + v.remote_thumb : v.remote_thumb}")`, backgroundSize: "cover", backgroundPosition: "center" };
  } else {
    style = { backgroundImage: art(hueOf(v.id)) };
  }
  const real = hasThumb || v.remote_thumb;
  return (
    <div ref={ref} className={`thumb ${real ? "real" : ""} ${mini ? "mini" : ""} ${className}`}
      onMouseMove={hasSprite || !real ? onMove : undefined} onMouseLeave={() => setF(null)}>
      <div className="art" style={style} />
      {!real && !mini && <span className="ph">{v.id}</span>}
      {!mini && v.duration ? <span className="dur">{fmt(v.duration)}</span> : null}
      {!mini && showBadge && <span className={`local ${v.local ? "" : "remote"}`}>{v.local ? "ON DISK" : "LINK"}</span>}
      {f !== null && !mini && (
        <>
          <span className="scrub" style={{ width: `${f * 100}%`, opacity: 1 }} />
          {v.duration ? <span className="stamp" style={{ opacity: 1 }}>{fmt(f * v.duration)}</span> : null}
        </>
      )}
      {children}
    </div>
  );
}
