import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./Icons";
import { api, STATUS } from "../api";
import { Select } from "./ui";
import { useCategories } from "./Editors";

/** Floating window: paste links from anywhere (chat apps, notes, Excel, other browsers). */
export default function AddLinks({ app, initial = "", onClose }) {
  const [off, setOff] = useState(() => new Set());
  const [text, setText] = useState(initial);
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [category, setCategory] = useState("__auto");
  const [status, setStatus] = useState("new");
  const [leaving, setLeaving] = useState(false);
  const cats = useCategories(app.videos);
  const box = useRef(null);
  const close = () => { setLeaving(true); setTimeout(onClose, 150); };

  useEffect(() => { setTimeout(() => box.current?.focus(), 60); }, []);
  useEffect(() => {
    const t = setTimeout(() => { text.trim() ? api.post("/api/links/parse", { text }).then(setItems) : setItems([]); }, 250);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape" && !document.querySelector(".sel-menu,.dlg")) { e.stopPropagation(); close(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });

  const counts = useMemo(() => ({
    new: items.filter((i) => i.state === "new" && !off.has(i.url)).length,
    have: items.filter((i) => i.state === "have").length,
    blocked: items.filter((i) => i.state === "blocked").length,
  }), [items, off]);

  const add = async () => {
    setBusy(true);
    try {
      const r = await api.post("/api/links/add", { urls: items.filter((i) => i.state === "new" && !off.has(i.url)).map((i) => i.url), category, status, source: "pasted" });
      await app.loadVideos(); app.loadStats();
      app.toast(`Added ${r.added.length} link${r.added.length === 1 ? "" : "s"} · title, thumbnail, length, tags, performers, studio and category fill in within a minute`);
      close();
    } catch (e) { app.toast(e.message); setBusy(false); }
  };

  return (
    <>
      <div className={`scrim win-scrim on ${leaving ? "out" : ""}`} onClick={close} />
      <div className={`vwin addlinks ${leaving ? "out" : ""}`} role="dialog">
        <div className="vwin-h">
          <Icon n="plus" />
          <b>Add links</b>
          <span className="vwin-sub">Paste one link, a list, or any text with links in it</span>
          <button className="bicon" onClick={close} title="Close (Esc)"><Icon n="x" /></button>
        </div>
        <div className="al-body">
          <textarea ref={box} className="al-in" value={text} spellCheck={false} onChange={(e) => setText(e.target.value)}
            placeholder={"https://xhamster46.desi/videos/…\nhttps://www.xmegadrive.com/videos/…\n\nLinks inside other text work too."} />
          <div className="al-list">
            {!items.length ? (
              <div className="al-empty">
                <b>Tip</b>
                <p>You don't need to open this window. Copy links anywhere, come back to Afterhours and press <kbd>Ctrl V</kbd> on any screen.</p>
              </div>
            ) : (
              <>
                <div className="al-sum">
                  <span className="good">{counts.new} new</span>
                  {counts.have > 0 && <span>{counts.have} already in library</span>}
                  {counts.blocked > 0 && <span className="bad">{counts.blocked} blocked</span>}
                </div>
                <div className="al-rows">
                  {items.map((i) => (
                    <div key={i.url} className={`al-row ${i.state} ${off.has(i.url) ? "off" : ""}`}
                      onClick={() => i.state === "new" && setOff((s) => { const n = new Set(s); n.has(i.url) ? n.delete(i.url) : n.add(i.url); return n; })}
                      title={i.state === "new" ? "Click to include or skip this one" : undefined}>
                      {i.state === "new" ? <input type="checkbox" readOnly checked={!off.has(i.url)} /> : <span />}
                      <span className="al-badge">{i.state === "new" ? "New" : i.state === "have" ? i.id : "Blocked"}</span>
                      <span className="al-url" title={i.url}>{i.state === "have" && i.title && !i.title.startsWith("http") ? i.title : i.url.replace(/^https?:\/\/(www\.)?/, "")}</span>
                      <span className="al-site">{i.state === "have" ? STATUS[i.status] : i.state === "blocked" ? "safety filter" : i.site}</span>
                      {i.state === "have" && <button className="bicon" title="Open it" onClick={() => app.openDetail(i.id)}><Icon n="ext" /></button>}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
        <div className="al-foot">
          <label>Category</label>
          <Select value={category} onChange={setCategory} options={[{ value: "__auto", label: "Auto (from the page's tags)" }, ...[...new Set(["Other", ...cats])].map((c) => ({ value: c, label: c }))]} menuWidth={240} />
          <label>Add as</label>
          <Select value={status} onChange={setStatus} options={[{ value: "new", label: "Unrated" }, { value: "watchlist", label: "Watchlist" }, { value: "later", label: "Later" }]} />
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={close}>Cancel</button>
          <button className="btn primary" disabled={!counts.new || busy} onClick={add}><Icon n="plus" />{busy ? "Adding…" : `Add ${counts.new || ""} link${counts.new === 1 ? "" : "s"}`}</button>
        </div>
      </div>
    </>
  );
}
