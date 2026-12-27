import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";

// Screen preferences (appearance, columns, window position, modes) are kept in the library database too,
// not only in the browser's storage: that can be lost when the app is force-closed, and it doesn't move
// with a backup to a new laptop. On start the database copy wins; every change is written back.
const BASE = import.meta.env.DEV ? "http://127.0.0.1:47321" : "";
const KEY = "ui_prefs";
let prefs = {};
let timer = null;
const flush = () => fetch(BASE + "/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [KEY]: JSON.stringify(prefs) }) }).catch(() => {});

async function start() {
  try {
    const s = await (await fetch(BASE + "/api/settings")).json();
    prefs = JSON.parse(s[KEY] || "{}");
  } catch { prefs = {}; }
  const had = Object.keys(prefs).length;
  for (const [k, v] of Object.entries(prefs)) localStorage.setItem(k, v);
  if (!had) { // first run with this feature: adopt what the browser storage already has
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith("ah-")) prefs[k] = localStorage.getItem(k); }
    if (Object.keys(prefs).length) flush();
  }
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    set.call(this, k, v);
    if (this === window.localStorage && k.startsWith("ah-") && prefs[k] !== String(v)) {
      prefs[k] = String(v);
      clearTimeout(timer);
      timer = setTimeout(flush, 400);
    }
  };
  window.addEventListener("beforeunload", () => { if (timer) { clearTimeout(timer); navigator.sendBeacon?.(BASE + "/api/settings/beacon", JSON.stringify({ [KEY]: JSON.stringify(prefs) })); } });
  createRoot(document.getElementById("root")).render(<StrictMode><App /></StrictMode>);
}
start();
