import { useEffect, useMemo, useRef, useState } from "react";

/** Type a few letters, pick with ↑ ↓ Enter (or click). Used for categories and folders everywhere.
 *  options: [{ value, label, hint, group }] · onPick(value) · onCreate(text) shows "+ New … “text”". */
export default function TypeAdd({ options, onPick, onCreate, placeholder = "+ add…", createLabel = "New", className = "", inputRef, max = 60, autoFocus }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [up, setUp] = useState(false);
  const own = useRef(null);
  const ref = inputRef || own;
  const box = useRef(null);
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return options.slice(0, max);
    const starts = [], has = [];
    for (const o of options) {
      const l = o.label.toLowerCase();
      if (l.startsWith(s) || l.split(/[\s/&-]+/).some((w) => w.startsWith(s))) starts.push(o);
      else if (l.includes(s)) has.push(o);
    }
    return [...starts, ...has].slice(0, max);
  }, [q, options, max]);
  const exact = options.some((o) => o.label.toLowerCase() === q.trim().toLowerCase());
  const rows = [...hits.map((o) => ({ ...o, kind: "pick" })), ...(onCreate && q.trim() && !exact ? [{ kind: "new", label: q.trim() }] : [])];
  useEffect(() => { setHi(0); }, [q]);
  useEffect(() => {
    if (!open || !box.current) return;
    const r = box.current.getBoundingClientRect();
    setUp(r.bottom + 300 > window.innerHeight && r.top > 320);
  }, [open]);
  useEffect(() => {
    const el = box.current?.querySelector(".ta-row.hi");
    el?.scrollIntoView({ block: "nearest" });
  }, [hi]);
  const choose = (r) => {
    if (!r) return;
    if (r.kind === "new") onCreate(r.label); else onPick(r.value);
    setQ(""); setHi(0);
  };
  const key = (e) => {
    e.stopPropagation(); // typing here never triggers the app's single-key shortcuts
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi((h) => Math.min(rows.length - 1, h + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); choose(rows[hi]); }
    else if (e.key === "Escape") { e.preventDefault(); setQ(""); setOpen(false); ref.current?.blur(); }
  };
  let lastGroup = null;
  return (
    <div className={`ta ${className}`} ref={box}>
      <input ref={ref} autoFocus={autoFocus} value={q} placeholder={placeholder} onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={key} spellCheck={false} />
      {open && rows.length > 0 && (
        <div className={`ta-pop ${up ? "up" : ""}`} onMouseDown={(e) => e.preventDefault()}>
          {rows.map((r, i) => {
            const g = !q.trim() && r.group && r.group !== lastGroup ? (lastGroup = r.group) : null;
            return (
              <div key={(r.kind === "new" ? "+" : "") + (r.value ?? r.label)}>
                {g && <div className="ta-g">{g}</div>}
                <button className={`ta-row ${i === hi ? "hi" : ""} ${r.kind === "new" ? "new" : ""}`} onMouseEnter={() => setHi(i)} onClick={() => choose(r)}>
                  {r.kind === "new" ? <>+ {createLabel} “{r.label}”</> : <>{r.dot && <i className="ta-dot" style={{ background: r.dot }} />}<span>{r.label}</span></>}
                  {r.hint && <small>{r.hint}</small>}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
