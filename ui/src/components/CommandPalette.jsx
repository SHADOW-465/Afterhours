import { useEffect, useMemo, useState } from "react";
import { api } from "../api";

export default function CommandPalette({ app, onClose }) {
  const [q, setQ] = useState("");
  const [extra, setExtra] = useState([]);
  useEffect(() => {
    const s = q.trim();
    if (s.length < 2) { setExtra([]); return undefined; }
    let dead = false;
    const t = setTimeout(() => {
      if (/^v\d+$/i.test(s)) {
        api.get(`/api/videos/${s}`).then((v) => { if (!dead) setExtra(v && v.inbox && !app.byId[v.id] ? [v] : []); }).catch(() => {});
        return;
      }
      api.get(`/api/inbox?q=${encodeURIComponent(s)}&limit=5`).then((r) => {
        if (!dead) setExtra((r.items || []).filter((v) => !app.byId[v.id]).slice(0, 5));
      }).catch(() => {});
    }, 250);
    return () => { dead = true; clearTimeout(t); };
  }, [q, app]);
  const [i, setI] = useState(0);
  const cmds = useMemo(() => [
    ["Go to Home", "Navigate", () => app.go("home")],
    ["Go to Review (Home)", "Navigate", () => app.go("home")],
    ["Go to Library", "Navigate", () => app.go("library")],
    ["Go to Browser", "Navigate", () => app.go("browser")],
    ["Go to Taste", "Navigate", () => app.go("taste")],
    ["Go to Settings", "Navigate", () => app.go("settings")],
    ["Show watchlist", "Navigate", () => app.go("watchlist")],
    ["Show downloaded", "Library", () => app.go("library", { view: { name: "Downloaded", spec: { local: "yes" } } })],
    ["Show videos not decided yet", "Library", () => app.go("library", { view: { name: "Not decided", spec: { dec: "sort" } } })],
    ["Undo last edit", "Action", () => app.undo()],
    ["Rescan video folders", "Action", async () => { const r = await api.post("/api/rescan"); app.toast(`Re-linked ${r.relinked} · missing ${r.missing}`); app.loadVideos(); }],
    ["Export library to Excel", "Action", () => { window.location.href = `${api.base}/api/export.xlsx`; }],
  ], [app]);
  const list = useMemo(() => {
    const s = q.toLowerCase().trim();
    const c = cmds.filter((x) => x[0].toLowerCase().includes(s));
    if (s.length < 2) return c;
    const vids = app.videos.filter((v) => `${v.id} ${v.title} ${v.tags.join(" ")} ${v.performers || ""}`.toLowerCase().includes(s))
      .slice(0, 12).map((v) => [`${v.id} · ${v.title}`, v.local ? "Video · on disk" : "Video", () => app.openDetail(v.id)]);
    const inbox = extra.map((v) => [`${v.id} · ${v.title}`, "In the Inbox", () => api.get(`/api/videos/${v.id}`).then((full) => app.openDetail(full.id, null, { [full.id]: full }))]);
    return [...c, ...vids, ...inbox];
  }, [q, cmds, app, extra]);
  const run = (k) => { onClose(); list[k]?.[2](); };
  return (
    <div className="cmdk on" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cmd">
        <input autoFocus placeholder="Search videos, jump to a screen, run an action…" value={q}
          onChange={(e) => { setQ(e.target.value); setI(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(x + 1, list.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(x - 1, 0)); }
            if (e.key === "Enter") run(i);
          }} />
        <ul>
          {list.map((c, k) => <li key={c[0]} className={k === i ? "act" : ""} onMouseEnter={() => setI(k)} onClick={() => run(k)}>{c[0]}<span className="g">{c[1]}</span></li>)}
          {!list.length && <li>No match</li>}
        </ul>
        <div className="foot"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>Enter</kbd> run</span><span><kbd>Esc</kbd> close</span></div>
      </div>
    </div>
  );
}
