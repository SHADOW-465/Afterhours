# Afterhours

A **local-only** desktop app for a private video library. Electron window + FastAPI engine on `127.0.0.1` + React UI + SQLite.

This repository is **source code only**. It does not contain a library, database, downloads, or screenshots of real videos.

## Stack

| Part | What |
|---|---|
| `shell/` | Electron window and in-app browser |
| `engine/` | Python FastAPI on `127.0.0.1:47321` |
| `ui/` | React screens (`cd ui && npm run build`) |
| `data/` | **Not in git.** SQLite, thumbnails, logs, backups |
| `docs/` | PRD, roadmap, architecture, decisions, API |

## Privacy

- The engine binds to localhost only.
- Never commit `data/`.
- Guide screenshots in `ui/public/guide/` are gitignored because they can show real titles.

## Run (developer laptop)

Needs Python 3.12, Node, ffmpeg, and (optional) VLC.

```text
cd ui && npm install && npm run build
cd ../shell && npm install
# start from the installed Afterhours.exe, or:
#   electron shell/   with AH_DATA pointing at your data folder
```

See `docs/BUILD.md` and `AGENTS.md`.
