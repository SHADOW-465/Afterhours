import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

/* ------------------------------------------------------------------ *
 * Select: styled replacement for <select>.
 * options: [{ value, label, hint?, danger? }] or plain strings.
 * ------------------------------------------------------------------ */
const norm = (o) => (typeof o === "object" && o !== null ? o : { value: o, label: String(o) });

export function Select({ value, options, onChange, placeholder = "Choose…", className = "", variant = "field", searchable, title, render, menuWidth, align = "left", disabled }) {
  const opts = useMemo(() => options.map(norm), [options]);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState(null);
  const btn = useRef(null);
  const list = useRef(null);
  const typed = useRef({ s: "", t: 0 });
  const canSearch = searchable ?? opts.length > 10;
  const cur = opts.find((o) => String(o.value) === String(value ?? ""));
  const shown = q ? opts.filter((o) => o.label.toLowerCase().includes(q.toLowerCase())) : opts;

  const place = useCallback(() => {
    const r = btn.current.getBoundingClientRect();
    const want = Math.min(340, 12 + shown.length * 34 + (canSearch ? 46 : 0));
    const below = window.innerHeight - r.bottom - 12, above = r.top - 12;
    const up = below < Math.min(want, 220) && above > below;
    const longest = Math.max(0, ...shown.map((o) => o.label.length + (o.hint != null ? String(o.hint).length + 3 : 0)));
    const width = Math.min(380, Math.max(menuWidth || 0, r.width, 200, 56 + longest * 7.4));
    let left = align === "right" ? r.right - width : r.left;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    setPos({ left, width, up, top: up ? undefined : r.bottom + 6, bottom: up ? window.innerHeight - r.top + 6 : undefined, maxH: Math.max(140, Math.min(340, up ? above : below)) });
  }, [shown.length, canSearch, menuWidth, align]);

  const openMenu = () => {
    if (disabled) return;
    setQ(""); setHi(Math.max(0, opts.findIndex((o) => String(o.value) === String(value ?? ""))));
    place(); setOpen(true);
  };
  const close = (refocus = true) => { setOpen(false); if (refocus) btn.current?.focus(); };
  const pick = (o) => { close(); if (String(o.value) !== String(value ?? "")) onChange?.(o.value); };

  useLayoutEffect(() => { if (open) place(); }, [open, q, place]);
  useEffect(() => {
    if (!open) return;
    const down = (e) => { if (!btn.current?.contains(e.target) && !list.current?.contains(e.target)) close(false); };
    const scroll = (e) => { if (!list.current?.contains(e.target)) close(false); };
    window.addEventListener("mousedown", down, true);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", place);
    return () => { window.removeEventListener("mousedown", down, true); window.removeEventListener("scroll", scroll, true); window.removeEventListener("resize", place); };
  }, [open, place]);
  useEffect(() => { list.current?.querySelector(".sel-opt.hi")?.scrollIntoView({ block: "nearest" }); }, [hi, open]);

  const onKey = (e) => {
    if (!open) {
      if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); openMenu(); }
      return;
    }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(shown.length - 1, h + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); shown[hi] && pick(shown[hi]); }
    else if (e.key === "Tab") close(false);
    else if (!canSearch && e.key.length === 1) {
      const now = Date.now(); const t = typed.current;
      t.s = now - t.t > 700 ? e.key.toLowerCase() : t.s + e.key.toLowerCase(); t.t = now;
      const i = shown.findIndex((o) => o.label.toLowerCase().startsWith(t.s));
      if (i >= 0) setHi(i);
    }
  };

  return (
    <>
      <button ref={btn} type="button" title={title} disabled={disabled}
        className={`sel sel-${variant} ${open ? "open" : ""} ${className}`}
        onClick={(e) => { e.stopPropagation(); open ? close() : openMenu(); }} onKeyDown={onKey}>
        <span className="sel-v">{render ? render(cur) : cur ? cur.label : <span className="sel-ph">{placeholder}</span>}</span>
        <svg className="sel-caret" viewBox="0 0 12 12" width="10" height="10"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && pos && createPortal(
        <div ref={list} className={`sel-menu ${pos.up ? "up" : ""}`} role="listbox" onKeyDown={onKey}
          style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxH }}
          onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
          {canSearch && (
            <div className="sel-search">
              <svg viewBox="0 0 24 24" width="14" height="14"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" /><path d="m16 16 4.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
              <input autoFocus value={q} placeholder="Type to filter…" onChange={(e) => { setQ(e.target.value); setHi(0); }} onKeyDown={onKey} />
            </div>
          )}
          <div className="sel-list">
            {shown.map((o, i) => {
              const on = String(o.value) === String(value ?? "");
              return (
                <div key={String(o.value) + i} role="option" aria-selected={on}
                  className={`sel-opt ${on ? "on" : ""} ${i === hi ? "hi" : ""} ${o.danger ? "danger" : ""} ${o.action ? "action" : ""}`}
                  onMouseEnter={() => setHi(i)} onClick={() => pick(o)}>
                  <span className="sel-check">{on ? "✓" : ""}</span>
                  <span className="sel-l">{o.label}</span>
                  {o.hint != null && <span className="sel-hint">{o.hint}</span>}
                </div>
              );
            })}
            {!shown.length && <div className="sel-empty">Nothing matches “{q}”</div>}
          </div>
        </div>, document.body)}
    </>
  );
}

/* ------------------------------------------------------------------ *
 * Dialogs: styled confirm / prompt, callable from anywhere.
 *   await ask.confirm("Delete?", { danger: true, ok: "Delete" })  -> true/false
 *   await ask.prompt("Name this view", "default")               -> string | null
 * ------------------------------------------------------------------ */
let pushDialog = null;
let openDialogs = 0;
let onDialogs = null;
/** App uses this to hide the built-in browser while a dialog is open (the page sits on top of the window and swallows clicks). */
export function bindDialogs(fn) { onDialogs = fn; }
function push(x) {
  openDialogs += 1;
  onDialogs?.(true);
  const res = x.res;
  pushDialog?.({ ...x, res: (v) => { openDialogs = Math.max(0, openDialogs - 1); onDialogs?.(openDialogs > 0); res(v); } });
}
export const ask = {
  confirm: (message, o = {}) => new Promise((res) => push({ kind: "confirm", message, ...o, res })),
  prompt: (message, value = "", o = {}) => new Promise((res) => push({ kind: "prompt", message, value, ...o, res })),
};

export function DialogHost() {
  const [d, setD] = useState(null);
  const [val, setVal] = useState("");
  const [leaving, setLeaving] = useState(false);
  const input = useRef(null);
  useEffect(() => { pushDialog = (x) => { setVal(x.value ?? ""); setLeaving(false); setD(x); }; return () => { pushDialog = null; }; }, []);
  useEffect(() => { if (d) setTimeout(() => (input.current ? (input.current.focus(), input.current.select()) : document.querySelector(".dlg .btn.primary, .dlg .btn.bad.solid")?.focus()), 30); }, [d]);
  if (!d) return null;
  const done = (ok) => {
    const r = d.kind === "prompt" ? (ok ? val.trim() || null : null) : ok;
    setLeaving(true);
    setTimeout(() => { setD(null); d.res(r); }, 140);
  };
  return createPortal(
    <div className={`dlg-back ${leaving ? "out" : ""}`} onMouseDown={(e) => e.target === e.currentTarget && done(false)}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); done(false); } if (e.key === "Enter" && d.kind === "confirm") done(true); }}>
      <div className="dlg" role="dialog">
        {d.title && <h3>{d.title}</h3>}
        <p>{d.message}</p>
        {d.kind === "prompt" && (
          <input ref={input} className="dlg-in" value={val} placeholder={d.placeholder || ""} onChange={(e) => setVal(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") done(true); }} />
        )}
        {d.note && <div className="dlg-note">{d.note}</div>}
        <div className="dlg-acts">
          <button className="btn ghost" onClick={() => done(false)}>{d.cancel || "Cancel"}</button>
          <button className={`btn ${d.danger ? "bad solid" : "primary"}`} onClick={() => done(true)}>{d.ok || (d.kind === "prompt" ? "Save" : "OK")}</button>
        </div>
      </div>
    </div>, document.body);
}

/* ------------------------------------------------------------------ *
 * Tooltips: every element with a title="" gets a styled tooltip
 * instead of the plain Windows one. No changes needed at call sites.
 * ------------------------------------------------------------------ */
export function TooltipLayer() {
  const [tip, setTip] = useState(null);
  const timer = useRef(null);
  const cur = useRef(null);
  useEffect(() => {
    const hide = () => { clearTimeout(timer.current); cur.current = null; setTip(null); };
    const over = (e) => {
      const el = e.target.closest?.("[title],[data-tip]");
      if (el === cur.current) return;
      hide();
      if (!el) return;
      if (el.hasAttribute("title")) { const t = el.getAttribute("title"); el.removeAttribute("title"); if (t) el.dataset.tip = t; }
      if (!el.dataset.tip) return;
      cur.current = el;
      timer.current = setTimeout(() => {
        if (cur.current !== el || !el.isConnected) return;
        const r = el.getBoundingClientRect();
        const below = r.top < 54;
        setTip({ text: el.dataset.tip, x: Math.max(14, Math.min(window.innerWidth - 14, r.left + r.width / 2)), y: below ? r.bottom + 8 : r.top - 8, below });
      }, 380);
    };
    // React may set title again on re-render; keep moving it into data-tip.
    const mo = new MutationObserver((ms) => ms.forEach((m) => {
      const el = m.target;
      if (el.nodeType === 1 && el.hasAttribute("title")) { const t = el.getAttribute("title"); el.removeAttribute("title"); if (t) el.dataset.tip = t; else delete el.dataset.tip; }
    }));
    mo.observe(document.body, { attributes: true, attributeFilter: ["title"], subtree: true });
    document.addEventListener("mouseover", over);
    // If the element under the tooltip disappears (a window closed), the tooltip must go too.
    const gone = setInterval(() => { if (cur.current && !cur.current.isConnected) hide(); }, 250);
    document.addEventListener("mousedown", hide, true);
    document.addEventListener("keydown", hide, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      clearInterval(gone);
      mo.disconnect();
      document.removeEventListener("mouseover", over);
      document.removeEventListener("mousedown", hide, true);
      document.removeEventListener("keydown", hide, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);
  const box = useRef(null);
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    if (!tip || !box.current) return setShift(0);
    const w = box.current.offsetWidth;
    const left = tip.x - w / 2, right = tip.x + w / 2;
    setShift(left < 8 ? 8 - left : right > window.innerWidth - 8 ? window.innerWidth - 8 - right : 0);
  }, [tip]);
  if (!tip) return null;
  return createPortal(
    <div ref={box} className={`tip ${tip.below ? "below" : ""}`} style={{ left: tip.x + shift, top: tip.y, "--arrow": `${-shift}px` }}>{tip.text}</div>,
    document.body);
}

/* ------------------------------------------------------------------ *
 * Right-click menu for the app's own text boxes and selected text
 * (Electron shows nothing by default).
 * ------------------------------------------------------------------ */
export function EditMenu() {
  const [m, setM] = useState(null);
  useEffect(() => {
    const ctx = (e) => {
      if (e.defaultPrevented) return;
      const el = e.target.closest?.("input:not([type=checkbox]):not([type=radio]),textarea,[contenteditable=true],[contenteditable='']");
      const sel = window.getSelection()?.toString();
      if (!el && !sel) return;
      e.preventDefault();
      setM({ x: Math.min(e.clientX, window.innerWidth - 190), y: Math.min(e.clientY, window.innerHeight - 170), el, sel: !!sel || (el && el.selectionStart !== el.selectionEnd) });
    };
    const close = () => setM(null);
    document.addEventListener("contextmenu", ctx);
    window.addEventListener("mousedown", (e) => { if (!e.target.closest?.(".ctx")) close(); }, true);
    window.addEventListener("blur", close);
    window.addEventListener("scroll", close, true);
    return () => document.removeEventListener("contextmenu", ctx);
  }, []);
  if (!m) return null;
  const run = async (what) => {
    m.el?.focus();
    if (what === "paste") {
      try { const t = await navigator.clipboard.readText(); document.execCommand("insertText", false, t); } catch { /* clipboard blocked */ }
    } else if (what === "all") {
      if (m.el && "select" in m.el) m.el.select(); else document.execCommand("selectAll");
    } else document.execCommand(what);
    setM(null);
  };
  const items = [
    m.el && ["cut", "Cut", "Ctrl X", !m.sel],
    ["copy", "Copy", "Ctrl C", !m.sel],
    m.el && ["paste", "Paste", "Ctrl V", false],
    m.el && ["all", "Select all", "Ctrl A", false],
  ].filter(Boolean);
  return createPortal(
    <div className="ctx" style={{ left: m.x, top: m.y }} onContextMenu={(e) => e.preventDefault()}>
      {items.map(([k, l, key, dis]) => <button key={k} disabled={dis} onMouseDown={(e) => e.preventDefault()} onClick={() => run(k)}><span>{l}</span><kbd>{key}</kbd></button>)}
    </div>, document.body);
}
