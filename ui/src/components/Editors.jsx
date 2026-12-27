import { useEffect, useMemo, useState } from "react";
import EditText from "./EditText";
import { Select, ask } from "./ui";
import { api } from "../api";

export function useCategories(videos) {
  return useMemo(() => {
    const c = {};
    videos.forEach((v) => { c[v.category] = (c[v.category] || 0) + 1; });
    return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  }, [videos]);
}

export function CategorySelect({ v, app, className = "", compact = false }) {
  const used = useCategories(app.videos);
  const all = app.cats?.taxonomy || [];
  const names = [...all.map((c) => ({ value: c.name, label: c.name, hint: c.group })), ...used.filter((c) => !all.some((x) => x.name === c)).map((c) => ({ value: c, label: c }))];
  return (
    <Select variant={compact ? "cell" : "field"} className={className} value={v.category || ""} searchable
      options={[...names, { value: "__new", label: "+ New category…", action: true }]}
      onChange={async (val) => {
        if (val === "__new") {
          val = await ask.prompt("New category name", "", { placeholder: "e.g. Shibari", note: "Words to find it by can be added in Settings → Categories." }); if (!val) return;
          try { await api.post("/api/categories/custom", { name: val }); app.loadCats?.(); } catch { /* already exists */ }
        }
        app.edit(v.id, "category", val);
      }} />
  );
}

export function TagEditor({ v, app }) {
  const [adding, setAdding] = useState(false);
  const [txt, setTxt] = useState("");
  useEffect(() => { setAdding(false); setTxt(""); }, [v.id]);
  const add = () => {
    const t = txt.split(",").map((s) => s.trim()).filter(Boolean).filter((s) => !v.tags.includes(s));
    if (t.length) app.edit(v.id, "tags", [...v.tags, ...t]);
    setTxt(""); setAdding(false);
  };
  return (
    <div className="tags">
      {v.tags.map((t) => (
        <span key={t} className="chip" title="Remove" onClick={() => app.edit(v.id, "tags", v.tags.filter((x) => x !== t))}>{t} ×</span>
      ))}
      {adding ? (
        <input autoFocus className="tag-in" value={txt} placeholder="tag, another tag" onChange={(e) => setTxt(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") add(); if (e.key === "Escape") setAdding(false); }} onBlur={add} />
      ) : (
        <span className="chip add" onClick={() => setAdding(true)}>+ tag</span>
      )}
    </div>
  );
}

/** Editor for one custom field value, by type. */
export function CustomCell({ v, f, app }) {
  const val = v.custom?.[f.key];
  const set = (x) => app.edit(v.id, `custom.${f.key}`, x);
  switch (f.type) {
    case "Stars":
      return (
        <span className="mini-stars">
          {[1, 2, 3, 4, 5].map((n) => <span key={n} className={n <= (val || 0) ? "on" : ""} onClick={(e) => { e.stopPropagation(); set(n === val ? 0 : n); }}>★</span>)}
        </span>
      );
    case "Yes/No":
      return <span className={`tog ${val ? "on" : ""}`} onClick={(e) => { e.stopPropagation(); set(!val); }} />;
    case "Dropdown":
      return (
        <Select variant="cell" value={val || ""} placeholder="—"
          options={[{ value: "", label: "—" }, ...(f.options || []).map((o) => ({ value: o, label: o })), { value: "__new", label: "+ Add option…", action: true }]}
          onChange={async (x) => {
            if (x === "__new") {
              x = await ask.prompt(`New option for “${f.name}”`);
              if (!x) return;
              app.setFields(await app.api.patch(`/api/fields/${f.key}`, { options: [...(f.options || []), x] }));
            }
            set(x);
          }} />
      );
    case "Number":
    case "Date":
    case "Text":
    case "Link":
    case "Tags":
    default:
      return (
        <EditText className="cell-in" type={f.type === "Number" ? "number" : f.type === "Date" ? "date" : "text"}
          value={Array.isArray(val) ? val.join(", ") : val ?? ""} key={v.id + f.key}
          onClick={(e) => e.stopPropagation()}
          onSave={(x) => {
            if (f.type === "Number") x = x === "" ? null : Number(x);
            if (f.type === "Tags") x = x.split(",").map((s) => s.trim()).filter(Boolean);
            if (JSON.stringify(x) !== JSON.stringify(val ?? (f.type === "Tags" ? [] : ""))) set(x);
          }} />
      );
  }
}
