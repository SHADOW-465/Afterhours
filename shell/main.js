// Afterhours desktop shell: window, engine process, and the built-in browser.
const { app, BrowserWindow, WebContentsView, ipcMain, session, shell, Menu, clipboard, dialog } = require("electron");
const crypto = require("node:crypto");
const path = require("node:path");
const fs = require("node:fs");
const { spawn } = require("node:child_process");

// Installed app: loader.js sets AH_ROOT / AH_PYTHON / AH_DATA (bundled copy or this project folder).
const ROOT = process.env.AH_ROOT || path.resolve(__dirname, "..");
const PORT = +(process.env.AH_PORT || 47321); // AH_PORT: tests only
const ENGINE = `http://127.0.0.1:${PORT}`;
const PYTHON = process.env.AH_PYTHON || "C:/Python312/python.exe";
const DATA = process.env.AH_DATA || path.join(ROOT, "data");
process.env.AH_DATA = DATA; // the engine inherits it

if (process.env.AH_DEBUG) app.commandLine.appendSwitch("remote-debugging-port", process.env.AH_DEBUG);

let win = null;
let engineProc = null;
let bsession = null;
const tabs = new Map(); // id -> { view, blocked }
let activeId = null;
let nextId = 1;
let bounds = null; // null = hidden
let appFs = false;  // Afterhours full-screen browsing (F11)
let htmlFs = false; // a site's own video player is full screen
let mouseZone = null;
let blockedTotal = 0;
const TOKEN = "__AH_" + crypto.randomBytes(8).toString("hex") + "__";
const PREFS_FILE = path.join(DATA, "browser-prefs.json");
let prefs = { zoom: 1, uiZoom: 1 };
try { prefs = { ...prefs, ...JSON.parse(fs.readFileSync(PREFS_FILE, "utf8")) }; } catch {}
const savePrefs = () => fs.writeFile(PREFS_FILE, JSON.stringify(prefs), () => {});

// ---------------- engine ----------------
async function engineUp() {
  try { return (await fetch(`${ENGINE}/api/health`)).ok; } catch { return false; }
}

async function startEngine() {
  // An engine we didn't start (left over from a crash, an old version or a test) may run old code:
  // ask it to stop, then always start our own so a restart really loads the latest version.
  if (await engineUp()) {
    try { await fetch(`${ENGINE}/api/shutdown`, { method: "POST" }); } catch {}
    for (let i = 0; i < 20 && (await engineUp()); i++) await new Promise((r) => setTimeout(r, 250));
    if (await engineUp()) {
      // an older engine without /api/shutdown: stop whatever listens on our port (only ever our own engine)
      try {
        const out = require("child_process").execSync("netstat -ano -p TCP", { encoding: "utf8", windowsHide: true });
        const pids = new Set(out.split(/\r?\n/).filter((l) => l.includes(`127.0.0.1:${PORT} `) && /LISTENING/.test(l)).map((l) => l.trim().split(/\s+/).pop()));
        for (const pid of pids) if (/^\d+$/.test(pid) && +pid !== process.pid) require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { windowsHide: true });
      } catch {}
      for (let i = 0; i < 20 && (await engineUp()); i++) await new Promise((r) => setTimeout(r, 250));
    }
  }
  const log = fs.openSync(path.join(DATA, "engine.log"), "a");
  engineProc = spawn(PYTHON, [path.join(ROOT, "engine", "server.py"), "--port", String(PORT)], {
    cwd: ROOT, windowsHide: true, stdio: ["ignore", log, log],
  });
  for (let i = 0; i < 240; i++) { // first start on a new laptop is slower
    if (await engineUp()) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Engine did not start. See data/engine.log");
}

async function post(p, body) {
  const r = await fetch(ENGINE + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return r.json();
}

// ---------------- browser session ----------------
async function setupSession() {
  bsession = session.fromPartition("persist:afterhours");
  // Look like regular Chrome so sites don't treat us differently.
  const ua = bsession.getUserAgent().replace(/\s?Electron\/\S+/, "").replace(/\s?afterhours-shell\/\S+/i, "").replace(/\s?shell\/\S+/i, "");
  bsession.setUserAgent(ua);
  try {
    const { ElectronBlocker } = require("@ghostery/adblocker-electron");
    const cache = path.join(DATA, "adblock-full.bin");
    const blocker = await ElectronBlocker.fromPrebuiltFull(fetch, {
      path: cache,
      read: fs.promises.readFile,
      write: fs.promises.writeFile,
    });
    blocker.enableBlockingInSession(bsession);
    blocker.on("request-blocked", () => { blockedTotal++; });
  } catch (e) {
    console.error("adblock unavailable:", e.message);
  }
}

const HELPERS = `
  const __reg = (h) => h.split(".").slice(-2).join(".");
  const __unwrap = (u) => {
    try {
      for (let i = 0; i < 3; i++) {
        const x = new URL(u, location.href);
        const inner = ["url", "u", "to", "redirect", "target"].map((p) => x.searchParams.get(p)).find((v) => v && (v.startsWith("/") || v.startsWith("http")));
        if (!inner) return x.href.split("#")[0];
        u = new URL(inner, x.origin).href;
      }
    } catch (e) {}
    return String(u).split("#")[0];
  };
  const __vidLike = (u) => {
    try {
      const x = new URL(__unwrap(u), location.href);
      if (__reg(x.hostname) !== __reg(location.hostname) || x.pathname === location.pathname) return false;
      return /\\/(videos?|watch|v|movies?)[\\/.]|\\/video[\\w.-]*\\/|^\\/\\d{5,}\\/?$/i.test(x.pathname);
    } catch (e) { return false; }
  };
  const __dur = (t) => {
    const m = /\\b(?:(\\d{1,2}):)?(\\d{1,2}):(\\d{2})\\b/.exec(t || "");
    return m ? (+m[1] || 0) * 3600 + (+m[2]) * 60 + (+m[3]) : null;
  };
  const __card = (a) => {
    const img = a.querySelector("img");
    let thumb = img ? (img.currentSrc || img.src || img.dataset.src || "") : "";
    if (thumb.startsWith("data:")) thumb = img.dataset.src || img.dataset.original || "";
    const box = a.closest("[class*=thumb],[class*=item],[class*=video],[class*=card],li,article") || a.parentElement || a;
    const tEl = box.querySelector("[class*=title]");
    let title = a.title || (tEl && tEl.textContent.trim()) || (img && img.alt) || a.getAttribute("aria-label") || a.textContent.trim();
    title = (title || "").replace(/\\s+/g, " ").trim().slice(0, 200);
    return { url: __unwrap(a.href), title, thumb: thumb || null, duration: __dur(box.innerText) };
  };
`;

// Runs inside the visited page. Reads what the page is about; changes nothing.
const EXTRACT = `(() => {${HELPERS}
  const m = (n) => document.querySelector('meta[property="' + n + '"],meta[name="' + n + '"]')?.content || null;
  const path = location.pathname;
  const ogType = (m("og:type") || "").toLowerCase();
  const hasVideo = !!document.querySelector("video");
  let duration = Number(m("video:duration") || m("og:video:duration")) || null;
  let ldTitle = null;
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const j = JSON.parse(s.textContent);
      const arr = Array.isArray(j) ? j : [j];
      for (const o of arr) {
        if (o && /VideoObject/i.test(o["@type"] || "")) {
          ldTitle = ldTitle || o.name;
          const d = /PT(?:(\\d+)H)?(?:(\\d+)M)?(?:(\\d+)S)?/.exec(o.duration || "");
          if (d && !duration) duration = (+d[1] || 0) * 3600 + (+d[2] || 0) * 60 + (+d[3] || 0);
        }
      }
    } catch (e) {}
  }
  const isVideo = ogType.includes("video") || !!ldTitle || (hasVideo && /\\/(videos?|watch|v|embed)\\b|video[s]?[-_/]/i.test(path));
  const tagSet = new Set();
  (m("keywords") || "").split(",").forEach((t) => { t = t.trim(); if (t && t.length < 40) tagSet.add(t); });
  // Tags: only from the block around the video title, never from site menus.
  if (isVideo && tagSet.size === 0) {
    const TAGSEL = 'a[href*="/tags/"],a[href*="/tag/"],a[href*="/categories/"],a[href*="/category/"],a[href*="/search/"]';
    const h1 = document.querySelector("h1");
    let box = h1;
    for (let i = 0; box && i < 6; i++) {
      box = box.parentElement;
      const found = box ? [...box.querySelectorAll(TAGSEL)].filter((a) => !a.closest("nav,header,footer,aside,[class*=menu],[class*=nav],[class*=sidebar]")) : [];
      if (found.length >= 2) { found.slice(0, 40).forEach((a) => { const t = a.textContent.trim(); if (t && t.length < 40) tagSet.add(t); }); break; }
    }
  }
  const links = [];
  const seen = new Set();
  document.querySelectorAll("a[href]").forEach((a) => {
    if (links.length > 600 || !a.querySelector("img,picture,video")) return;
    const h = a.href.split("#")[0];
    if (!h.startsWith("http") || seen.has(h)) return;
    seen.add(h); links.push(h);
  });
  // Related / suggested videos shown on a video page (cards that link to other videos).
  const related = [];
  if (isVideo) {
    const rs = new Set();
    document.querySelectorAll("a[href]").forEach((a) => {
      if (related.length >= 80 || !a.querySelector("img") || !__vidLike(a.href)) return;
      if (a.closest("header,nav,footer,[class*=menu],[class*=promo],[class*=banner],[class*=ad-]")) return;
      const c = __card(a);
      if (rs.has(c.url)) return;
      rs.add(c.url); related.push(c);
    });
  }
  return {
    url: location.href, title: document.title, ogTitle: m("og:title") || ldTitle, ogImage: m("og:image"),
    duration, keywords: [...tagSet].slice(0, 40), isVideo, links, related,
  };
})()`;

const BADGE_CSS = `
.ah-badge{position:absolute!important;left:6px!important;top:6px!important;z-index:2147483646!important;font:700 11px/1.2 system-ui,sans-serif!important;
  padding:3px 7px!important;border-radius:6px!important;box-shadow:0 3px 10px #0009!important;pointer-events:none!important;letter-spacing:.02em!important;max-width:80%!important;white-space:nowrap!important}
.ah-have{background:#0b2a17!important;color:#5fd38d!important;border:1px solid #5fd38d66!important}
.ah-lib{background:#1b1917!important;color:#f4efe8!important;border:1px solid #ffffff33!important}
.ah-watch,.ah-strong{background:#ff6a3d!important;color:#1a0a04!important}
.ah-basket{background:#f2c14e!important;color:#1a1204!important}
.ah-seen{background:#000c!important;color:#cfc8bf!important;border:1px solid #ffffff26!important;font-weight:600!important}
.ah-rej{background:#2a0b0b!important;color:#ff5d5d!important;border:1px solid #ff5d5d66!important}
.ah-dim img,.ah-dim picture,.ah-dim video{opacity:.3!important;filter:grayscale(1)!important}
.ah-plus{position:absolute!important;right:6px!important;top:6px!important;z-index:2147483647!important;width:28px!important;height:28px!important;border-radius:8px!important;
  border:1px solid #ffffff40!important;background:#000b!important;color:#fff!important;font:700 18px/26px system-ui,sans-serif!important;text-align:center!important;cursor:pointer!important;
  padding:0!important;margin:0!important;opacity:.85!important}
.ah-plus:hover{background:#f2c14e!important;color:#1a1204!important;border-color:#f2c14e!important;opacity:1!important}
.ah-plus.ah-done{background:#f2c14e!important;color:#1a1204!important}`;

function badgeScript(links) {
  return `(() => {${HELPERS}
    const L = ${JSON.stringify(links)};
    const fmtDay = (s) => { const d = new Date(String(s).replace(" ", "T")); return isNaN(d) ? "" : d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }); };
    document.querySelectorAll(".ah-badge,.ah-plus").forEach((e) => e.remove());
    document.querySelectorAll("a[data-ah-badge]").forEach((a) => { delete a.dataset.ahBadge; a.classList.remove("ah-dim"); });
    document.querySelectorAll("a[href]").forEach((a) => {
      const h = a.href.split("#")[0];
      const media = a.querySelector("img,picture,video");
      if (!media || a.dataset.ahBadge) return;
      const s = L[h];
      const vid = __vidLike(h);
      if (!s && !vid) return;
      const host = media.parentElement || a;
      if (getComputedStyle(host).position === "static") host.style.position = "relative";
      let cls = null, txt = null, plus = vid;
      if (s && s.id) {
        plus = false; cls = "ah-lib"; txt = "In library";
        if (s.status === "rejected") { cls = "ah-rej"; txt = "✕ Not for me"; a.classList.add("ah-dim"); }
        else if (s.local) { cls = "ah-have"; txt = "✓ On disk" + (s.rating ? " · " + s.rating + "★" : ""); }
        else if (s.status === "watchlist") { cls = "ah-watch"; txt = "Watchlist"; }
        else if (s.rating) { txt = s.rating + "★"; }
      } else if (s) {
        if (s.cand === "basket") { cls = "ah-basket"; txt = "In basket"; plus = false; }
        else if (s.cand === "dismissed") { cls = "ah-rej"; txt = "Skipped"; a.classList.add("ah-dim"); plus = false; }
        else if (s.strong) { cls = "ah-strong"; txt = "★ Suggested ×" + s.strong; }
        else if (s.visited) { cls = "ah-seen"; txt = "Seen " + fmtDay(s.visited); }
      }
      if (cls) {
        const b = document.createElement("span");
        b.className = "ah-badge " + cls; b.textContent = txt; host.appendChild(b);
      }
      if (plus) {
        const p = document.createElement("button");
        p.className = "ah-plus"; p.textContent = "+"; p.title = "Add to basket (Afterhours)";
        const stop = (e) => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
        ["pointerdown", "mousedown", "mouseup", "touchstart"].forEach((t) => p.addEventListener(t, stop, true));
        p.addEventListener("click", (e) => {
          stop(e);
          console.debug("${TOKEN}" + JSON.stringify({ type: "basket", item: __card(a) }));
          p.textContent = "✓"; p.classList.add("ah-done");
        }, true);
        host.appendChild(p);
      }
      a.dataset.ahBadge = "1";
    });
  })()`;
}

// ---------------- tabs ----------------
function tabState() {
  return {
    active: activeId,
    blocked: blockedTotal,
    zoom: prefs.zoom,
    tabs: [...tabs.entries()].map(([id, t]) => {
      const wc = t.view.webContents;
      return {
        id, title: wc.getTitle() || "New tab", url: wc.getURL(), loading: wc.isLoading(),
        canBack: wc.navigationHistory.canGoBack(), canFwd: wc.navigationHistory.canGoForward(), blockedPopups: t.blocked,
      };
    }),
  };
}

let saveTabsTimer = null;
function sendState() {
  if (win && !win.isDestroyed()) win.webContents.send("browser:state", tabState());
  clearTimeout(saveTabsTimer);
  saveTabsTimer = setTimeout(() => {
    const ids = [...tabs.keys()].filter((i) => { const u = tabs.get(i).view.webContents.getURL(); return u && u !== "about:blank"; });
    prefs.tabs = ids.map((i) => tabs.get(i).view.webContents.getURL());
    prefs.activeTab = Math.max(0, ids.indexOf(activeId));
    savePrefs();
  }, 1000);
}

async function inspect(id) {
  const t = tabs.get(id);
  if (!t || t.view.webContents.isDestroyed()) return;
  try {
    const info = await t.view.webContents.executeJavaScript(EXTRACT, true);
    const result = await post("/api/browser/page", info);
    if (!t.cssInjected) { await t.view.webContents.insertCSS(BADGE_CSS); t.cssInjected = true; }
    await t.view.webContents.executeJavaScript(badgeScript(result.links || {}), true);
    t.lastLinks = info.links.length;
    t.page = { tabId: id, info, result };
    if (id === activeId) win.webContents.send("browser:page", t.page);
  } catch (e) {
    // Usually the page navigated away mid-read; log anything else.
    if (!/destroyed|navigat|Object has been destroyed/i.test(String(e))) console.error("inspect failed:", e && e.message ? e.message : e);
  }
}

function layout() {
  const full = htmlFs && win ? { x: 0, y: 0, ...win.getContentBounds() } : null;
  if (full) { full.x = 0; full.y = 0; }
  for (const [id, t] of tabs) {
    const show = id === activeId && (bounds || full);
    t.view.setVisible(!!show);
    if (show) t.view.setBounds(full || bounds);
  }
}

function setAppFs(on) {
  appFs = !!on;
  mouseZone = null;
  if (win.isFullScreen() !== appFs) win.setFullScreen(appFs);
  win.webContents.send("fullscreen", appFs);
}

function createTab(url, openerUrl) {
  const id = nextId++;
  const view = new WebContentsView({ webPreferences: { session: bsession, sandbox: true, contextIsolation: true } });
  view.setBackgroundColor("#0f0e0d");
  const t = { view, blocked: 0, page: null, lastLinks: 0, opener: openerUrl || null, clickedFrom: null };
  tabs.set(id, t);
  win.contentView.addChildView(view);
  const wc = view.webContents;

  wc.setWindowOpenHandler(({ url: u, disposition }) => {
    // Allow real "open in new tab" clicks on the same site; block pop-ups and pop-unders.
    const cur = wc.getURL();
    let same = false;
    try { same = new URL(u).hostname.split(".").slice(-2).join(".") === new URL(cur).hostname.split(".").slice(-2).join("."); } catch {}
    if (same && (disposition === "foreground-tab" || disposition === "background-tab")) {
      const nid = createTab(u, cur);
      if (disposition === "foreground-tab") selectTab(nid);
    } else {
      t.blocked++; blockedTotal++;
      sendState();
    }
    return { action: "deny" };
  });
  ["did-start-loading", "did-stop-loading", "page-title-updated", "did-navigate", "did-navigate-in-page"].forEach((ev) => wc.on(ev, sendState));
  wc.on("did-navigate", (e, navUrl) => {
    t.cssInjected = false; applyZoom(wc);
    // Trail: remember which page led here (new tab opened from a page, or a click in the same tab).
    // Only real clicks count ("will-navigate" fires for those, not for the address bar, bookmarks or the basket).
    const from = t.opener || t.clickedFrom;
    t.opener = null; t.clickedFrom = null;
    if (from && navUrl && from !== navUrl) post("/api/trail", { from, to: navUrl }).catch(() => {});
  });
  wc.on("will-navigate", () => { t.clickedFrom = wc.getURL(); });
  wc.on("dom-ready", () => applyZoom(wc));
  wc.on("did-finish-load", () => applyZoom(wc));
  wc.on("zoom-changed", (e, dir) => setZoom(prefs.zoom + (dir === "in" ? 0.1 : -0.1))); // Ctrl + mouse wheel
  wc.on("console-message", (e, level, message) => {
    const msg = (e && e.message) || message;
    if (typeof msg !== "string" || !msg.startsWith(TOKEN)) return;
    try {
      const d = JSON.parse(msg.slice(TOKEN.length));
      if (d.type === "basket") addToBasket(d.item, id);
    } catch {}
  });
  wc.on("context-menu", (e, params) => linkMenu(id, params));
  // A site's own full-screen button (video player): give the view the whole window.
  wc.on("enter-html-full-screen", () => { htmlFs = true; layout(); });
  wc.on("leave-html-full-screen", () => {
    htmlFs = false; layout();
    if (appFs) setTimeout(() => win.setFullScreen(true), 50); // stay in full-screen browsing
  });
  // In full-screen browsing, tell the UI when the mouse touches the top edge or moves well away from it.
  wc.on("before-mouse-event", (e, m) => {
    if (!appFs || htmlFs || m.type !== "mouseMove" || id !== activeId) return;
    const zone = m.y <= 4 ? "top" : m.y > 90 ? "away" : "mid";
    if (zone !== mouseZone) { mouseZone = zone; win.webContents.send("page-mouse", zone); }
  });
  wc.on("did-stop-loading", () => inspect(id));
  wc.on("did-navigate-in-page", () => setTimeout(() => inspect(id), 600));
  wc.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return;
    const k = input.key.toLowerCase();
    if (input.control && (k === "k" || k === "b")) { e.preventDefault(); win.webContents.send("shortcut", k === "k" ? "cmdk" : "browser"); }
    if (input.key === "F11") { e.preventDefault(); setAppFs(!appFs); }
    if (input.key === "Escape" && appFs && !htmlFs) setAppFs(false);
    if (input.control && input.key === "[") { e.preventDefault(); win.webContents.send("shortcut", "rail"); }
    if (input.control && input.key === "]") { e.preventDefault(); win.webContents.send("shortcut", "panel"); }
    if (input.control && k === "l") { e.preventDefault(); win.webContents.send("shortcut", "address"); }
    if (input.control && k === "t") { e.preventDefault(); selectTab(createTab("about:blank")); }
    if (input.control && k === "w") { e.preventDefault(); closeTab(id); }
    const zk = zoomKey(input);
    if (zk !== null) { e.preventDefault(); setZoom(zk === 0 ? 1 : prefs.zoom + zk * 0.1); }
    if (input.alt && input.key === "ArrowLeft") wc.navigationHistory.goBack();
    if (input.alt && input.key === "ArrowRight") wc.navigationHistory.goForward();
  });
  if (url && url !== "about:blank") wc.loadURL(normalize(url));
  layout();
  return id;
}

function normalize(u) {
  u = u.trim();
  if (/^[a-z]+:\/\//i.test(u) || u.startsWith("about:")) return u;
  if (/^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(u)) return "https://" + u;
  return "https://duckduckgo.com/?q=" + encodeURIComponent(u);
}

function selectTab(id) {
  if (!tabs.has(id)) return;
  activeId = id;
  applyZoom(tabs.get(id).view.webContents);
  layout();
  sendState();
  const t = tabs.get(id);
  if (t.page) win.webContents.send("browser:page", t.page);
  else inspect(id);
}

function closeTab(id) {
  const t = tabs.get(id);
  if (!t) return;
  win.contentView.removeChildView(t.view);
  t.view.webContents.close();
  tabs.delete(id);
  if (activeId === id) activeId = [...tabs.keys()].pop() ?? null;
  if (activeId == null) activeId = createTab("about:blank");
  layout();
  sendState();
}

const active = () => tabs.get(activeId)?.view.webContents;

// Re-check the active page every few seconds (infinite-scroll pages load more thumbnails).
setInterval(async () => {
  const t = tabs.get(activeId);
  if (!t || !bounds || t.view.webContents.isLoading()) return;
  try {
    const n = await t.view.webContents.executeJavaScript('document.querySelectorAll("a[href] img").length', true);
    if (n !== t.lastImgs) { t.lastImgs = n; inspect(activeId); }
  } catch {}
}, 5000);

// ---------------- basket, menu, zoom ----------------
function toast(msg) { if (win && !win.isDestroyed()) win.webContents.send("toast", msg); }

async function addToBasket(item, tabId) {
  try {
    const r = await post("/api/finds/basket", item);
    toast(r.detail ? r.detail : r.already ? "Already in your library" : "Added to basket");
    if (tabId === activeId) inspect(tabId);
    win.webContents.send("finds:changed");
  } catch (e) { toast("Couldn't add: " + e.message); }
}

async function engineAction(label, fn, tabId) {
  try { const r = await fn(); toast(r && r.detail ? r.detail : label); }
  catch (e) { toast("Failed: " + e.message); }
  if (tabId === activeId) inspect(tabId);
  win.webContents.send("finds:changed");
}

// Ctrl +/−/0 (main keys or numpad). Returns +1, -1, 0 or null.
function zoomKey(input) {
  if (input.type !== "keyDown" || !input.control || input.alt) return null;
  if (input.key === "=" || input.key === "+" || input.code === "NumpadAdd") return 1;
  if (input.key === "-" || input.key === "_" || input.code === "NumpadSubtract") return -1;
  if (input.key === "0" || input.code === "Numpad0") return 0;
  return null;
}
let uiScreen = "home"; // reported by the UI on every screen change
const browserShown = () => uiScreen === "browser" && !!(bounds && activeId && tabs.has(activeId));

// Zoom for the app's own screens (Library, Settings...), separate from the website zoom.
function setUiZoom(z) {
  prefs.uiZoom = Math.round(Math.min(1.5, Math.max(0.7, z)) * 10) / 10;
  savePrefs();
  win.webContents.setZoomFactor(prefs.uiZoom);
  win.webContents.send("ui-zoom", prefs.uiZoom);
  toast(`App zoom ${Math.round(prefs.uiZoom * 100)}%  ·  Ctrl 0 resets`);
}

// Chromium sometimes drops a zoom set during/just after a navigation (new tabs especially),
// so set it, then check again shortly after and re-apply if it didn't stick.
function applyZoom(wc) {
  if (!wc || wc.isDestroyed()) return;
  wc.setZoomFactor(prefs.zoom);
  setTimeout(() => { if (!wc.isDestroyed() && Math.abs(wc.getZoomFactor() - prefs.zoom) > 0.01) wc.setZoomFactor(prefs.zoom); }, 300);
}

function setZoom(z) {
  prefs.zoom = Math.round(Math.min(2, Math.max(0.5, z)) * 10) / 10;
  savePrefs();
  for (const [, t] of tabs) applyZoom(t.view.webContents);
  sendState();
  toast(`Page zoom ${Math.round(prefs.zoom * 100)}%`);
}

async function linkMenu(tabId, params) {
  const t = tabs.get(tabId);
  const wc = t.view.webContents;
  const tpl = [];
  if (params.linkURL) {
    const url = params.linkURL;
    let item = { url, title: params.linkText || null };
    try {
      const c = await wc.executeJavaScript(`(() => {${HELPERS} const el = document.elementFromPoint(${params.x}, ${params.y}); const a = el && el.closest("a"); return a ? __card(a) : null; })()`, true);
      if (c) item = { ...item, ...c, title: c.title || item.title };
    } catch {}
    tpl.push(
      { label: "Open in new tab", click: () => selectTab(createTab(url, wc.getURL())) },
      { label: "Open in background tab", click: () => { createTab(url, wc.getURL()); sendState(); } },
      { type: "separator" },
      { label: "Add to basket", click: () => addToBasket(item, tabId) },
      { label: "Add to watchlist", click: () => engineAction("Added to watchlist", () => post("/api/browser/save", { ...item, image: item.thumb, status: "watchlist" }), tabId) },
      { label: "Download… (choose size)", click: async () => {
        try { const v = await post("/api/browser/save", { ...item, image: item.thumb }); win.webContents.send("download:pick", { id: v.id, url, title: v.title }); }
        catch (e) { win.webContents.send("toast", String(e.message || e)); }
      } },
      { label: "Not for me", click: () => engineAction("Marked not for me", () => post("/api/browser/save", { ...item, image: item.thumb, status: "reject" }), tabId) },
      { type: "separator" },
      { label: "Copy link", click: () => clipboard.writeText(url) },
      { label: "Open in my real Chrome", click: () => post("/api/open-chrome", { url }) },
    );
  } else {
    if (t.page && t.page.info && t.page.info.isVideo) {
      const i = t.page.info;
      const item = { url: i.url, title: i.ogTitle || i.title, thumb: i.ogImage, duration: i.duration };
      tpl.push(
        { label: "Add this video to basket", click: () => addToBasket(item, tabId) },
        { label: "Add this video to watchlist", click: () => engineAction("Added to watchlist", () => post("/api/browser/save", { ...item, image: item.thumb, tags: i.keywords, status: "watchlist" }), tabId) },
        { type: "separator" },
      );
    }
    tpl.push(
      { label: "Back", enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
      { label: "Forward", enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
      { label: "Reload", click: () => wc.reload() },
    );
  }
  if (params.selectionText) tpl.push({ type: "separator" }, { label: "Copy", role: "copy" });
  if (params.isEditable) tpl.push({ type: "separator" }, { label: "Paste", role: "paste" });
  tpl.push({ type: "separator" }, { label: `Zoom ${Math.round(prefs.zoom * 100)}%  (Ctrl + / Ctrl −)`, enabled: false });
  Menu.buildFromTemplate(tpl).popup({ window: win });
}


// Tab tidy-up: close duplicate tabs, or send every other video tab to the basket and close it.
const normUrl = (u) => { try { const x = new URL(u); return x.hostname.replace(/^www\./, "").split(".").slice(-2, -1)[0] + x.pathname.replace(/\/$/, "").toLowerCase(); } catch { return u; } };
const VIDEO_RX = /\/(videos?|watch|v|movies?)[\/.]|\/video[\w.-]*\/|view_video\.php/i;
async function tidyTabs(mode) {
  let closed = 0, sent = 0;
  if (mode === "dupes") {
    const seen = new Map();
    const ids = [activeId, ...[...tabs.keys()].filter((i) => i !== activeId)];
    for (const id of ids) {
      const k = normUrl(tabs.get(id).view.webContents.getURL());
      if (seen.has(k)) { closeTab(id); closed++; } else seen.set(k, id);
    }
  } else if (mode === "basket") {
    for (const id of [...tabs.keys()]) {
      if (id === activeId) continue;
      const wc = tabs.get(id).view.webContents;
      const u = wc.getURL();
      if (!VIDEO_RX.test(u)) continue;
      const info = tabs.get(id).page?.info;
      try { await post("/api/finds/basket", { url: u, title: info?.ogTitle || wc.getTitle(), thumb: info?.ogImage, duration: info?.duration }); sent++; } catch {}
      closeTab(id); closed++;
    }
    win.webContents.send("finds:changed");
  }
  sendState();
  return { closed, sent };
}

// ---------------- IPC ----------------
ipcMain.handle("browser:ensure", (e, url) => {
  if (!tabs.size) {
    const saved = Array.isArray(prefs.tabs) ? prefs.tabs.filter((u) => /^https?:/.test(u)).slice(0, 20) : [];
    if (saved.length) {
      const ids = saved.map((u) => createTab(u));
      selectTab(ids[Math.min(prefs.activeTab || 0, ids.length - 1)]);
    } else selectTab(createTab(url || "about:blank"));
  }
  else {
    const t = tabs.get(activeId);
    if (t?.page) setTimeout(() => win.webContents.send("browser:page", t.page), 60);
  }
  return tabState();
});
ipcMain.handle("browser:new", (e, url) => { const id = createTab(url || "about:blank"); selectTab(id); return id; });
ipcMain.handle("browser:close", (e, id) => closeTab(id));
ipcMain.handle("browser:select", (e, id) => selectTab(id));
ipcMain.handle("browser:navigate", (e, url) => { active()?.loadURL(normalize(url)); });
ipcMain.handle("browser:back", () => active()?.navigationHistory.goBack());
ipcMain.handle("browser:forward", () => active()?.navigationHistory.goForward());
ipcMain.handle("browser:reload", () => active()?.reload());
ipcMain.handle("browser:inspect", () => inspect(activeId));
ipcMain.handle("browser:bounds", (e, r) => {
  const k = prefs.uiZoom || 1; // the UI measures in its own (zoomed) pixels
  bounds = r ? { x: Math.round(r.x * k), y: Math.round(r.y * k), width: Math.max(1, Math.round(r.width * k)), height: Math.max(1, Math.round(r.height * k)) } : null;
  layout();
});
ipcMain.handle("open-external", (e, url) => shell.openExternal(url));
ipcMain.handle("browser:zoom", (e, z) => setZoom(z));
ipcMain.handle("browser:tidy", (e, mode) => tidyTabs(mode));
ipcMain.handle("ui:screen", (e, name) => { uiScreen = name; });
// Native Windows pickers for folders and programs (Settings).
ipcMain.handle("pick:folder", async (e, opts = {}) => {
  const r = await dialog.showOpenDialog(win, { title: opts.title || "Choose a folder", defaultPath: opts.start || undefined, properties: ["openDirectory", "createDirectory"] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle("pick:file", async (e, opts = {}) => {
  const r = await dialog.showOpenDialog(win, { title: opts.title || "Choose a program", defaultPath: opts.start || undefined, properties: ["openFile"], filters: opts.filters || [{ name: "Programs", extensions: ["exe"] }] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle("app:relaunch", () => { app.relaunch(); app.quit(); });
ipcMain.handle("app:info", () => ({ version: app.getVersion(), packaged: app.isPackaged, root: ROOT, data: DATA, python: PYTHON }));
ipcMain.handle("ui:zoom", (e, z) => { if (z !== undefined) setUiZoom(z); return prefs.uiZoom; });
ipcMain.handle("win:fullscreen", (e, on) => { setAppFs(on === undefined ? !appFs : on); return appFs; });

// ---------------- app ----------------
if (!app.requestSingleInstanceLock()) app.quit(); // a second launch just focuses the open window
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });

async function main() {
  app.setAppUserModelId("Afterhours.PrivateLibrary");
  fs.mkdirSync(DATA, { recursive: true });
  Menu.setApplicationMenu(null); // the default menu's zoom shortcuts shrank the whole app
  await startEngine();
  await setupSession();
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1000, minHeight: 640, backgroundColor: "#0c0b0a", title: "Afterhours",
    autoHideMenuBar: true, show: false,
    // Full-bleed: no white Windows title bar. The app draws its own; Windows keeps the min/max/close buttons, in our colours.
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#0c0b0a", symbolColor: "#cfc8bf", height: 34 },
    icon: fs.existsSync(path.join(__dirname, "icon.ico")) ? path.join(__dirname, "icon.ico") : undefined,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, autoplayPolicy: "no-user-gesture-required" }, // Space plays at once
  });
  win.once("ready-to-show", () => { win.maximize(); win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return;
    if (input.control && input.shift && input.key.toLowerCase() === "i") win.webContents.toggleDevTools();
    if (input.key === "F11") { e.preventDefault(); setAppFs(!appFs); }
    // On the Browser screen, zoom keys zoom the website; elsewhere they zoom the app.
    const zk = zoomKey(input);
    if (zk !== null) {
      e.preventDefault();
      if (browserShown()) setZoom(zk === 0 ? 1 : prefs.zoom + zk * 0.1);
      else setUiZoom(zk === 0 ? 1 : prefs.uiZoom + zk * 0.1);
    }
  });
  win.webContents.on("zoom-changed", (e, dir) => {
    if (browserShown()) setZoom(prefs.zoom + (dir === "in" ? 0.1 : -0.1));
    else setUiZoom(prefs.uiZoom + (dir === "in" ? 0.1 : -0.1));
  });
  win.webContents.on("did-finish-load", () => win.webContents.setZoomFactor(prefs.uiZoom));
  win.on("leave-full-screen", () => { if (appFs && !htmlFs) setTimeout(() => { if (!win.isFullScreen() && !htmlFs) setAppFs(false); }, 120); });
  win.on("resize", () => { if (htmlFs) layout(); });
  await win.loadURL(ENGINE + "/");
}

app.whenReady().then(main).catch((e) => {
  const { dialog } = require("electron");
  dialog.showErrorBox("Afterhours could not start", String(e.message || e));
  app.quit();
});
app.on("window-all-closed", () => app.quit());
// Kill the engine *and* its children (the Whisper worker would otherwise keep running after the app closes).
app.on("will-quit", () => {
  if (!engineProc) return;
  try { require("node:child_process").execFileSync("taskkill", ["/PID", String(engineProc.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }); }
  catch { try { engineProc.kill(); } catch {} }
});
