import { Icon } from "./Icons";

export const levelOf = (cfg, key) => cfg?.levels.find((l) => l.key === key);

/** The level the rating/heart suggests (null when it doesn't suggest one). */
export function suggestedKeep(cfg, v) {
  if (!cfg || !v) return null;
  if (v.favorite && cfg.map.fav) return cfg.map.fav;
  if (v.status === "rejected") return levelOf(cfg, "reject") ? "reject" : null;
  return cfg.map[String(v.rating || 0)] || null;
}

export function KeepPill({ cfg, v }) {
  const key = v.keep || suggestedKeep(cfg, v);
  const l = levelOf(cfg, key);
  if (!l) return <span className="faint">—</span>;
  return <span className={`keep-pill ${v.keep ? "" : "sugg"}`} style={{ "--kc": l.color }} title={v.keep ? "Your choice" : "Suggested from rating; not confirmed yet"}>{l.label}{!v.keep && " ?"}</span>;
}

/** Row of level buttons. Shows the suggestion as a dashed outline until you confirm. */
export default function KeepPicker({ cfg, v, app, compact }) {
  if (!cfg) return null;
  const sugg = suggestedKeep(cfg, v);
  return (
    <div className={`keep-pick ${compact ? "compact" : ""}`}>
      {cfg.levels.map((l) => {
        const on = v.keep === l.key, s = !v.keep && sugg === l.key;
        return (
          <button key={l.key} className={`${on ? "on" : ""} ${s ? "sugg" : ""}`} style={{ "--kc": l.color }}
            title={`${l.file ? `Keeps a file${l.quality ? ` · ${l.quality === "best" ? "best quality" : l.quality + "p"}` : ""}` : "No file; link, thumbnail and details stay"}${s ? " · suggested from your rating" : ""}`}
            onClick={(e) => { e.stopPropagation(); app.setKeep(v, on ? null : l.key); }}>
            {l.label}
          </button>
        );
      })}
      {!v.keep && sugg && <button className="keep-ok" title="Confirm the suggestion" onClick={(e) => { e.stopPropagation(); app.setKeep(v, sugg); }}><Icon n="check" size={13} />OK</button>}
    </div>
  );
}
