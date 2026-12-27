// Entry point. In the installed app it decides which code and data to use, then loads main.js.
// %APPDATA%\Afterhours\config.json (optional):
//   data_dir  where the library lives (default %LOCALAPPDATA%\Afterhours\data)
//   code_dir  a project folder to run instead of the bundled copy (this laptop: the dev folder, so edits apply at once)
//   python    python.exe to use with code_dir
const { app } = require("electron");
const path = require("node:path");
const fs = require("node:fs");

// Keep the same browser profile folder (logins, cookies, saved tabs) as before packaging.
app.setPath("userData", process.env.AH_USERDATA || path.join(app.getPath("appData"), "afterhours-shell")); // AH_USERDATA: tests only

if (!app.isPackaged) {
  require("./main.js");
} else {
  const res = process.resourcesPath;
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(path.join(app.getPath("appData"), "Afterhours", "config.json"), "utf8")); } catch {}
  const dev = !process.env.AH_BUNDLED && cfg.code_dir && fs.existsSync(path.join(cfg.code_dir, "shell", "main.js"));
  const root = dev ? cfg.code_dir : res;
  process.env.AH_ROOT = root;
  process.env.AH_UI = path.join(root, "ui", "dist");
  process.env.AH_PYTHON = (dev && cfg.python && fs.existsSync(cfg.python)) ? cfg.python : path.join(res, "python", "python.exe");
  process.env.AH_FFMPEG = path.join(res, "ffmpeg", "ffmpeg.exe");
  process.env.AH_FFPROBE = path.join(res, "ffmpeg", "ffprobe.exe");
  process.env.AH_DATA = process.env.AH_DATA || cfg.data_dir || path.join(process.env.LOCALAPPDATA || app.getPath("appData"), "Afterhours", "data");
  require(dev ? path.join(cfg.code_dir, "shell", "main.js") : "./main.js");
}
