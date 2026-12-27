# Guide for coding agents

The root `AGENTS.md` has the short rules. This is the full version.

## Before you start
1. Read ROADMAP.md, then ISSUES.md. Read PRD.md and ARCHITECTURE.md as needed, and DECISIONS.md before reversing anything.
2. Tell the user in plain words what you will change, and say what you are doing while you work. For changes to how the app looks, list them and wait for a yes.

## Never
- Upload, paste or commit anything from `data/`. Check a push for personal content first (themes, notes, titles, paths, email), also in source files and docs.
- Delete the user's data or files without a clear yes. Files go to the Recycle Bin.
- Test on the live library, or start an engine by hand on port 47321.
- Restart the app while a download runs or he is using it.

## How to work
| Step | How |
|---|---|
| Back up | Copy the database with `sqlite3.backup` to `data/safety-backups/` before risky work |
| Test | On a copy: own `AH_DATA`, `AH_PORT`, `AH_USERDATA`. Background readers off, own download folder |
| Test a UI build without touching the live one | `npx vite build --outDir <temp>` and start the copy with `AH_UI=<temp>` |
| Measure | Alternate old and new runs. The laptop's speed varies too much to compare single runs |
| Finish | Build `ui`, run `python docs/gen_api.py`, update CHANGELOG, ISSUES, ROADMAP and DECISIONS |

## Rules in the code that are easy to break
- **Edits go through `optimistic()` in `App.jsx`**: show first, save behind, put back on failure. Don't add an edit that waits for the engine.
- **Inbox videos are not in `byId`.** Look in `app.extra` too.
- **Screens you left don't redraw** (`KeptScreen`). Don't rely on a hidden screen reacting to a change.
- **Match scores**: call `loadTaste()` after a change. It waits for fresh scores and gets "same" if nothing changed.
- **`taste.compute()` remembers theme matches** per video. If a new field should count, add it to `_COLS` and `_text()`.
- **Big lists return through `fast()`** in `server.py`, not FastAPI's encoder.
- **`db.x()` commits at once.** Read rows before the next write, and never hold `db._lock` for a long job.
- Custom controls only (`components/ui.jsx`): no native select, prompt, confirm or tooltips.

## Stack
Electron, FastAPI, React and SQLite stay. The lag came from how work was arranged, not from the language: see DECISIONS.md, 28 Dec.
