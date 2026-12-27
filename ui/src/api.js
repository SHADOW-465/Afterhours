// Small API client for the local engine.
const BASE = import.meta.env.DEV ? "http://127.0.0.1:47321" : "";

async function req(method, path, body) {
  const r = await fetch(BASE + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    let msg = r.statusText;
    try { msg = (await r.json()).detail || msg; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return r.json();
}

export const api = {
  get: (p) => req("GET", p),
  post: (p, b = {}) => req("POST", p, b),
  patch: (p, b) => req("PATCH", p, b),
  put: (p, b) => req("PUT", p, b),
  del: (p) => req("DELETE", p),
  base: BASE,
};

export const media = (id, kind) => `${BASE}/media/${id}/${kind}.jpg`;

export const fmt = (s) => {
  if (!s && s !== 0) return "—";
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
};

export const fmtSize = (b) => (!b ? "—" : b > 1e9 ? (b / 1e9).toFixed(1) + "G" : Math.round(b / 1e6) + "M");

export const STATUS = {
  new: "Not rated", later: "Watch later", watchlist: "Watchlist", kept: "Decided", rejected: "Not for me",
};

export const hueOf = (id) => {
  let h = 0;
  for (const c of id || "") h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
};

// Electron bridge (undefined when opened in a normal browser).
export const shell = typeof window !== "undefined" ? window.ah : undefined;
