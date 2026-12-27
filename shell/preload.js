const { contextBridge, ipcRenderer } = require("electron");

const on = (ch) => (cb) => {
  const h = (_e, d) => cb(d);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};

contextBridge.exposeInMainWorld("ah", {
  browser: {
    ensure: (url) => ipcRenderer.invoke("browser:ensure", url),
    newTab: (url) => ipcRenderer.invoke("browser:new", url),
    close: (id) => ipcRenderer.invoke("browser:close", id),
    select: (id) => ipcRenderer.invoke("browser:select", id),
    navigate: (url) => ipcRenderer.invoke("browser:navigate", url),
    back: () => ipcRenderer.invoke("browser:back"),
    forward: () => ipcRenderer.invoke("browser:forward"),
    reload: () => ipcRenderer.invoke("browser:reload"),
    inspect: () => ipcRenderer.invoke("browser:inspect"),
    setBounds: (r) => ipcRenderer.invoke("browser:bounds", r),
    zoom: (z) => ipcRenderer.invoke("browser:zoom", z),
    tidy: (mode) => ipcRenderer.invoke("browser:tidy", mode),
    onState: on("browser:state"),
    onPage: on("browser:page"),
  },
  onShortcut: on("shortcut"),
  onToast: on("toast"),
  onFindsChanged: on("finds:changed"),
  onDownloadPick: on("download:pick"),
  fullscreen: (on) => ipcRenderer.invoke("win:fullscreen", on),
  onFullscreen: on("fullscreen"),
  onPageMouse: on("page-mouse"),
  setScreen: (name) => ipcRenderer.invoke("ui:screen", name),
  pickFolder: (opts) => ipcRenderer.invoke("pick:folder", opts),
  relaunch: () => ipcRenderer.invoke("app:relaunch"),
  appInfo: () => ipcRenderer.invoke("app:info"),
  pickFile: (opts) => ipcRenderer.invoke("pick:file", opts),
  uiZoom: (z) => ipcRenderer.invoke("ui:zoom", z),
  onUiZoom: on("ui-zoom"),
  openExternal: (url) => ipcRenderer.invoke("open-external", url),
});
