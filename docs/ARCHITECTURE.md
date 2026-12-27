# Architecture

## Processes
```
Afterhours.lnk ─► Electron (shell/main.js)
                    ├─ starts engine: python engine/server.py  → 127.0.0.1:47321 (FastAPI)
                    ├─ main window loads the React UI (ui/dist) from the engine
                    └─ WebContentsView tabs = embedded browser (session "persist:afterhours", Ghostery)
Hermes bot "afterhours" ─► curl 127.0.0.1:47321/api/*  (only while the app runs)
```
The engine stops when the window closes. Debug: `AH_DEBUG=9339` opens a DevTools port.

## Folders
| Path | What |
|---|---|
| `engine/` | Python backend, one module per job (below) |
| `shell/` | Electron: `main.js` (window, tabs, injected page scripts, menus, IPC), `preload.js` (`window.ah` bridge), `icon.ico` |
| `ui/src/` | React: `App.jsx` (state, routing, windows), `screens/*`, `components/*`, `index.css` |
| `ui/public/` | logo, Guide screenshots (blurred) |
| `data/` | **private** (also `data/models/clip`, the image model): `library.db`, `media/<id>/` (thumbs, sprites, site.jpg), `backups/`, `bot-context.md`, logs, browser prefs |
| `docs/` | PRD, roadmap, architecture, decisions, API |
| Videos | the Afterhours folder on disk (setting `download_dir`; never committed) |

## Engine modules
| Module | Job |
|---|---|
| `server.py` | All HTTP routes; startup; hourly thread (prune, retry, backup); Chrome inbox thread |
| `db.py` | SQLite connection, schema, settings, `set_field` (undoable edits), `log` (events), ids |
| `importer.py` | Excel import, disk scan, `VIDEO_EXT` |
| `media.py` | ffprobe/ffmpeg thumbnails + 12-frame sprites (background queue) |
| `meta.py` | Page details for links: og tags / JSON-LD / yt-dlp; performers, studio, category guess, dead links |
| `downloads.py` | yt-dlp queue (one at a time), quality formats, cancel + partial cleanup |
| `finds.py` | Basket + suggestion pool, live strength from ratings, prune |
| `trail.py` | Video→video edges (Chrome history + live), best starts, Chrome sync |
| `orphans.py` | Import files not in the library and find their source page |
| `organize.py` | Category › Series folder layout, series detection, auto-place |
| `storage.py` | Folder summary/move, analyser, delete-file-keep-entry |
| `keep.py` | Keep levels config, suggested level, quality per level, shrink (re-download/re-encode), weekly link health |
| `taste.py` | Themes, theme tagging, match % + why, accuracy, theme stats, smart rules |
| `speech.py` + `speech_worker.py` | Transcript queue (speech-heavy first), worker subprocess (ffmpeg → faster-whisper), FTS5 search |
| `visual.py` | CLIP ONNX embeddings of sprite frames / thumbnails, looks-like, text→frame search, duplicates |
| `watch.py` | VLC launch with HTTP interface, watch sessions, coverage, replayed parts |
| `discover.py` | Reads related videos under loved pages into the Finds pool; New finds shelf |
| `adapt.py` | Recency weights, taste-shift suggestions, Live taste section in bot-context.md |
| `ask.py` | Plain-language question → filters + words → results |
| `safety.py` | Blocked-content regex filter |

## Data model (SQLite `data/library.db`)
- **videos**: id `V###`, title, short_title, category, tags (JSON), performers, studio, site, url, url_key (unique, mirror-insensitive), duration, width/height/bitrate/size, status (new/later/watchlist/kept/rejected), rating 0–5, note, favorite, fav_at, series, part, file_path, file_name, thumb, sprite, remote_thumb, description, views, link_status (ok/dead/error/mismatch), meta_at/meta_tries, cat_auto, source (excel/pasted/disk/browser/download/chrome), custom (JSON), created_at, updated_at, blocked.
- **themes** (name, level, keywords, unless, note, examples) · **video_themes** (manual yes/no per video) · videos.keep (level key)
- **transcripts**, **segments**, **seg_fts** (FTS5) · **visual** (embeddings, frame vectors, hashes) · **watch** (sessions) · videos.watch_pct/watched_at/watch_secs/discovered_at
- **events**: per-video history (found, rated, rejected, edit [undo], moved, downloaded, favorite, file_deleted, …).
- **fields** (custom columns) · **views** (saved filters) · **settings** (key/value) · **downloads** (queue, fmt) · **visits** (page visits, dwell) · **trail** (from_key, to_key, at, source) · **candidates/suggestions** (Finds pool).

## Background jobs
transcripts (1 at a time, subprocess) · visual fingerprints · discovery (every 3 h, ≤40 pages/day) · media thumbnails · meta (1 page / 2 s) · downloads (1 at a time) · Chrome inbox (hourly) · prune + retry + daily backup (hourly) · storage move / organise / orphan import (on demand). Shown on Home → Jobs.

## Conventions
- Every new UI control uses `components/ui.jsx` (Select, ask dialogs, tooltips). Never native ones.
- State classes must be unique (`row-picked`, not `sel`); see DECISIONS.
- After UI edits: `cd ui && npm run build`. Shell/engine edits need an app restart; check the user isn't mid-download first.
- Screenshots for testing or the Guide: blur thumbnails with injected CSS first.
