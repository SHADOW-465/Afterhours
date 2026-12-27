import Thumb from "./Thumb";
import { Icon } from "./Icons";
import Heart from "./Heart";
import Match from "./Match";

export function Stars({ value = 0, onChange, size = 14 }) {
  return (
    <span className="mini-stars" style={{ fontSize: size }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className={n <= value ? "on" : ""} onClick={(e) => { e.stopPropagation(); onChange?.(n === value ? 0 : n); }}>★</span>
      ))}
    </span>
  );
}

export default function Card({ v, app, list, sel, onSel, focus, onOpen }) {
  const open = (e) => {
    if (onSel && (e.shiftKey || e.ctrlKey || e.metaKey)) { onSel(v.id, e); return; }
    if (onOpen) onOpen(v.id); else app.openDetail(v.id, list);
  };
  return (
    <div className={`card ${sel ? "picked" : ""} ${focus ? "kfocus" : ""}`} data-id={v.id} onClick={open}>
      <Thumb v={v} showBadge={false}>
        <Heart v={v} app={app} size={15} className="card-heart" />
        <span className={`card-kind ${v.local ? "file" : "link"}`}>{v.local ? "File" : "Link"}</span>
        {app.taste?.[v.id]?.m != null && <span className="card-match"><Match s={app.taste[v.id]} /></span>}
        <div className="hover-acts">
          {v.local ? (
            <button className="ibtn" title="Play here" onClick={(e) => { e.stopPropagation(); app.playOnOpen.current = true; app.openDetail(v.id, list); }}><Icon n="play" /></button>
          ) : (
            <button className="ibtn" title="Download" onClick={(e) => { e.stopPropagation(); app.download(v); }}><Icon n="dl" /></button>
          )}
          <button className={`ibtn ${v.wl_at ? "on" : ""}`} title={v.wl_at ? "On your watchlist (click to take it off)" : "Add to watchlist"} onClick={(e) => { e.stopPropagation(); app.setList(v, "watchlist", !v.wl_at); }}><Icon n="clock" /></button>
          <button className="ibtn" title="Not for me" onClick={(e) => { e.stopPropagation(); app.setDecision(v, "reject"); }}><Icon n="x" /></button>
        </div>
      </Thumb>
      <div className="info">
        <div className="t" title={v.title}>{v.title}</div>
        <div className="m">
          {v.rating ? <span className="m-stars" style={{ color: "var(--warn)" }}>{"★".repeat(v.rating)}</span> : v.status === "rejected" ? <span className="m-no">Not for me</span> : null}
          {v.wl_at && <span className="m-wl" title="On your watchlist">Watchlist</span>}
          <span className="m-cat">{v.category}</span><span>·</span><span className="m-site">{v.site}</span>
        </div>
      </div>
    </div>
  );
}
