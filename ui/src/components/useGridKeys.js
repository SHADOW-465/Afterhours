import { useEffect, useRef } from "react";

/** One set of grid keys for Library and Inbox: arrows move, Enter opens, Space plays, S selects, Ctrl A all, Esc clears.
 *  acts: { k: fn(ids), w: …, … } run on the selection, or on the focused video when nothing is selected. */
export default function useGridKeys({ active, ids, focus, setFocus, box, onOpen, onPlay, sel, setSel, acts, table }) {
  const anchor = useRef(null);
  useEffect(() => {
    if (!active) return undefined;
    const cols = () => {
      if (table) return 1;
      const els = box.current?.querySelectorAll("[data-id]");
      if (!els || els.length < 2) return 1;
      const top = els[0].offsetTop; let n = 0;
      for (const el of els) { if (el.offsetTop !== top) break; n++; }
      return Math.max(1, n);
    };
    const k = (e) => {
      const a = document.activeElement;
      if (/INPUT|TEXTAREA|SELECT/.test(a?.tagName) || a?.isContentEditable) return;
      if ([...document.querySelectorAll(".vwin2,.dlg,.sel-menu,.clipper,.cmdk,.modal.on,.dlpick,.ta-pop,.dltray-pop")].some((x) => x.getClientRects().length)) return; // something on top has the keys
      if (e.altKey || e.metaKey) return;
      const i = Math.max(0, ids.indexOf(focus));
      const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols(), ArrowUp: -cols() }[e.key];
      const cur = ids.includes(focus) ? focus : ids[0];
      const key = e.key.toLowerCase();
      let hit = true;
      if (move && !e.ctrlKey) {
        const n = ids[Math.max(0, Math.min(ids.length - 1, (ids.includes(focus) ? i + move : 0)))];
        if (e.shiftKey && cur && n) setSel((s) => new Set([...s, cur, n]));
        setFocus(n);
        setTimeout(() => box.current?.querySelector(`[data-id="${n}"]`)?.scrollIntoView({ block: "nearest" }), 0);
      } else if (e.key === "Enter" && cur) onOpen(cur);
      else if (e.key === " " && cur) onPlay(cur);
      else if (key === "s" && !e.ctrlKey && cur) { setSel((s) => { const x = new Set(s); x.has(cur) ? x.delete(cur) : x.add(cur); return x; }); anchor.current = cur; }
      else if (key === "a" && e.ctrlKey) setSel(new Set(ids));
      else if (e.key === "Escape" && sel.size) setSel(new Set());
      else if (!e.ctrlKey && acts && acts[key] && (sel.size || cur)) acts[key](sel.size ? [...sel] : [cur]);
      else hit = false;
      if (hit) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  // Shift-click range helper for the screens
  return (id, e) => {
    setSel((s) => {
      const n = new Set(s);
      if (e?.shiftKey && anchor.current && ids.includes(anchor.current)) {
        const [x, y] = [ids.indexOf(anchor.current), ids.indexOf(id)].sort((p, q) => p - q);
        for (let j = x; j <= y; j++) n.add(ids[j]);
      } else n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
    anchor.current = id; setFocus(id);
  };
}
