# Roadmap & status

**Read this first in every session.** Tick items when they ship, add new requests at the bottom of the right phase, and log big choices in [DECISIONS.md](DECISIONS.md).
Legend: `[x]` done · `[~]` in progress · `[ ]` to do.

## Phase 1: Foundation ✅ (17–18 Dec 2026)
- [x] Engine (FastAPI + SQLite), Excel import, safety filter, ffmpeg thumbnails and contact sheets, yt-dlp downloads
- [x] Electron shell, embedded browser (tabs, ad/cookie blocking, zoom, full screen, saved tabs)
- [x] Library: table/grid, floating editor, resizable/reorderable columns, custom fields, views, bulk, undo
- [x] Custom-styled UI controls everywhere (selects, dialogs, tooltips, donut checkboxes)
- [x] Review (Downloaded + Links-only modes, Previous/Next through past reviews)
- [x] Add links (paste anywhere), auto details incl. performers/studio/category, Chrome inbox
- [x] Finds: basket, strong-only suggestion pool, trail + best starting points, tab tidy-up
- [x] Favourites screen and ♥ everywhere
- [x] Storage: move folder, organise Category › Series, storage analyser, delete-file-keep-entry
- [x] Download quality picker (real sizes), cancel and delete partials, download list cleanup
- [x] Orphan files imported (102) + source finding (52 found)
- [x] Private Hermes bot `afterhours` + bot context file
- [x] Logo, full-bleed title bar, Guide page, tag manager, find & replace, CSV export, series

## Phase 1.5: Keep levels ✅ (18 Dec 2026)
- [x] `keep` level per video + customisable levels (Settings → Keep levels: names, colours, file/no file, quality, protect, add/remove)
- [x] Rating/♥ → suggested level (dashed, OK to confirm, or auto); ask / auto / never on file deletion
- [x] Quality preselected from level in the download picker and bulk downloads
- [x] Shrink in the storage analyser (re-download smaller; re-encode fallback) · old file to Recycle Bin after check
- [x] Weekly link-health check for protected + Link-only links (Check now in Settings)
- [x] Fix: xHamster length read from `videoModel` (backfill queued)
- [x] Keep column, Keep filter, bulk Keep in Library

## Phase 2: Taste engine ✅ (18 Dec 2026)
- [x] Themes table (Love / Like / Curious / Avoid, keywords, unless-words, note, examples), seeded with 11 themes from the draft
- [x] Taste screen: four columns, quick add ("Name: words"), full editor, per-theme stats, honest accuracy card
- [x] Match % + "why" (themes with diminishing returns + similar rated videos, leave-one-out), "?" when not enough info
- [x] Library Match column/sort/filter; why in video window; match badge on cards
- [x] Home: best-match pick, Top picks, Because you loved X (rotates daily), Something new, Unwatched downloads
- [x] Theme chips in Review (yes / no overrides keywords)
- [x] Finds suggestions ranked by theme match
- [x] Smart watchlist rules (hourly + Run now)
- [x] PIN lock (start, idle, Ctrl L; not encryption)
- [x] Category suggestions for "Other" videos (approve each)
- [~] Learn from ratings: done the explainable way in Phase 5 (shift suggestions + recency); automatic weights still later
- Baseline accuracy at launch: rated 4–5★ average 74% match vs 62% for the rest; correlation 0.41 over 60 ratings

## Phase 3: AI viewer (local) ✅ (18 Dec 2026)
- [x] faster-whisper base.en int8 transcripts in a separate low-priority process, speech-heavy first (78 queued), ~9× real time measured
- [x] Audio decoded with ffmpeg (PyAV 19 breaks faster-whisper's decoder)
- [x] Transcript panel in Review + video window, find-in-transcript, click line → VLC at that moment; "Transcribe next"
- [x] Settings → AI viewer: pause, on/off, scope (speech-heavy / rated / all), model, threads, live stats
- [x] Visual fingerprint: CLIP ViT-B/32 (quantized ONNX, CPU) on the 12 sprite frames / link thumbnail; 563 videos in ~8.5 min
- [x] "Looks like" in the video window; looks feed the match ("Looks like V114 (5★)")
- [x] Search by description (text → frames) with jump to best frame
- [x] True duplicates by aligned frames (calibrated; library has none) merged into the storage analyser
- [x] VLC watch tracking via VLC's local HTTP interface (random port + password): coverage, time, replayed parts; Watched column; replay chips
- [x] Transcripts feed theme keywords (what's said counts)
- [ ] Optional: small.en for better accuracy (one-time 480 MB download)

## Phase 4: Discovery & Ask ✅ (18 Dec 2026)
- [x] Discovery job: reads related videos under loved pages (4★+/♥, ≤40/day, every 3 h, 3 s between pages) into the Finds pool
- [x] New finds shelf: 2+ loved sources, or 1 ♥/5★ source + 2+ themes; reason on each card; same-title re-uploads collapsed; approve-only
- [x] Home callout for new finds; Finds → New finds tab with source/auto/Look now controls
- [x] Ask: local plain-language parser (stars, length, file/link, favourite, watched, replayed, keep, added when, category, site, themes, words in titles/tags/notes/transcripts, "says …", "looks like …"); shows what it understood; filters always respected; visual fallback
- [x] Ask bar on Home, Ctrl Shift F anywhere, "Show in Library" banner
- [x] Bot skill updated with Ask / speech / visual / watch / discover endpoints

## Phase 5: Taste that adapts ✅ (18 Dec 2026)
- [x] Recency: older ratings fade (half-life 2 mo / 3 mo / 6 mo default / 1 yr / never), Taste screen setting
- [x] "Your taste is shifting" panel: new theme (rare tag/title/note words loved 3+ times), extra spelling for a theme, move a theme up/down from recent averages; apply or dismiss, nothing automatic
- [x] Bot sync: app rewrites a Live taste section in `data/bot-context.md` (themes + avg stars, 15 latest ratings with notes, open shifts) whenever taste data changes; Settings editor keeps the user's words separate
- [x] Bot skill told to trust the Live section and change themes via the API
- [x] UI fixes: Finds card buttons fit (equal icon columns), Home new-finds icon size

## Phase 6: Real Windows app + moving laptops ✅ (18 Dec 2026)
- [x] Paths configurable (AH_ROOT / AH_DATA / AH_UI / AH_PYTHON / AH_FFMPEG); `shell/loader.js` picks bundled copy or `code_dir`
- [x] Bundled runtime: Python 3.12 embeddable + engine/requirements.txt (346 MB) + ffmpeg (`build/make_runtime.py`)
- [x] NSIS installer `dist-installer/Afterhours Setup 1.0.0.exe`: per-user, Start menu + Desktop shortcut, Apps & features uninstall, keeps data
- [x] Move to another laptop: backup zip (DB snapshot + thumbnails + bot context), restore on next start (safety copy kept), find video files by name/size
- [x] Image model downloads itself if missing; single-instance lock; same browser profile folder as before
- [x] Tested the bundled copy as a "new laptop" (fresh data → restore → 648 videos); fixed fresh-database startup order
- [x] Installed on this laptop (runs the project folder via config.json `code_dir`)

## Phase 7: Going big: Inbox + Opera import ✅ built (18 Dec 2026), import run by the user from the Inbox
- [x] `inbox.py`: Opera bookmarks (all folders) + history → video pages only; adult sites in, unknown video sites flagged "unsure", Google/searches/movies/model pages out; safety filter; 9xbuddy-style wrappers unwrapped
- [x] Duplicates merged by url_key; `seen_count` = visits + extra bookmark copies; real dates (sync-day bookmark stamps ignored)
- [x] Existing videos get seen counts; DB snapshot before import; re-import adds nothing
- [x] Inbox screen: 60 per page from the engine, sort (opened most / match / newest / oldest), site/seen/dead filters, keys K/W/X, shift-select, bulk, whole-site keep/reject
- [x] Library hides Inbox items (videos, stats, Ask); details job does Library first, then Inbox by seen count
- [x] Speed: theme matching 23 s → 3 s at 4,400 videos (one regex per theme); match scores served stale-while-refreshing, warmed at start
- [x] Seen column in Library
- Measured on a copy: 3,762 new + 461 updated in 7 s; Inbox page 0.1–0.7 s
- [ ] Library itself paged/virtualised once it passes ~3,000 kept videos

## Phase 8: Reliability fixes + transcript editing ✅ (18 Dec 2026)
- [x] Edits no longer revert: components defined inside render (Detail Text/Chip, Settings Text/Program, StorageAnalyser Item) were remounted by the 2.5 s jobs poll → plain render functions; value-keyed inputs → `EditText` (never reset while focused)
- [x] Theme chips: instant result from `/api/taste/tag` (themes + "no" marks), cycle yes → no → clear, distinct "no" look
- [x] Screen preferences (appearance, columns, window position, modes) mirrored into the DB (`ui_prefs`), restored on start
- [x] index.html served no-cache so a rebuilt UI always shows after restart
- [x] Editable transcripts (PUT /api/speech/{id}), edited flag, search + subtitle file updated
- [x] Transcript → subtitles in VLC (`--sub-file`, Settings switch) + ".srt next to the video"
- [x] Opera import run: 3,762 in Inbox, 461 library videos got seen counts (snapshot before-opera-import-*.db)
- [x] Automated UI check (19 checks: focus/typing survival on every edit screen, chips, transcript, prefs, VLC subs) on a copy of the library
- [x] Installer 1.0.1

## Phase 9: Control & calm ✅ (18 Dec 2026, built; installer waits until he's used it)
- [x] Fix: every new transcript failed since the edit feature (positional INSERT vs new column) → named columns; 13 failed ones re-queued
- [x] Fix: `/api/speech/queue` was shadowed by `/api/speech/{vid}` → route order + check for other shadowed routes (none)
- [x] Review order picker (match, newest, oldest, shortest, longest, most opened, shuffled), remembered, frozen while rating
- [x] Review shows only `new`; Watch later (status `later`) is parked out of Review + Home
- [x] Watch later screen (nav), bulk bring-back/watchlist/not-for-me, Rate now, optional return date (`later_until`, ▾ menu, Settings default `later_return_days`, hourly + startup return)
- [x] Home: Rate it opens that exact video in Review (`app.go("review", {focus})`), Later + Another on the pick
- [x] Transcripts manager (Settings → Transcripts): real queue order, drag/⤒/⤓/never, picks vs auto vs last, rules (which, order, length limits), Not in queue, Never/Done/Failed tabs, redo/delete; video window + Library bulk hooks
- [x] Settings split into 8 sections with search; Restart Afterhours button + Ctrl Shift R
- [ ] Installer 1.0.2 — only after he has used this build and says it's right

## Phase 10: Categories + fixes ✅ (18 Dec 2026)
- [x] Fix: app reused a leftover engine with old code ("Couldn't read the queue") → on start it asks any running engine to stop (`/api/shutdown`), else stops whatever holds the port, then starts its own
- [x] Fix: Settings search overflowed the section menu; accent row collided with `.sw` (9px dot) → `.acc-sw`; Review action bar wraps instead of pushing stars out
- [x] Fix: error pages saved as titles ("503 Service Unavailable", "Not found"…) → refused in meta, 21 repaired and re-fetched
- [x] Fix: page reader's category guesses were saved as if chosen by him (cat_auto=0) → migrated (his = Excel catalog or edited)
- [x] `engine/categories.py`: 94 categories in 7 groups, several per video + main (★), sources tag/title/text/speech/visual, manual/no never touched; 4,402 videos in ~13 s, batched writes (app stays <0.6 s during a full re-sort)
- [x] Picture check (CLIP) measured per category vs word labels; on only at ≥80% over ≥20 videos (today: Asian / JAV only)
- [x] Video window + Review chips (confirm / × / ★ / + add / undo), Library Category filter = main or any, Library → Categories tiles, Inbox category filter + card line, Settings → Categories (words, custom categories, picture check, re-sort)
- [x] Bot context: categories by his average rating

## Phase 11: Clips + keep only the best ✅ (18 Dec 2026)
- [x] Fix: 27 videos had transcripts but no transcript record (old bug: the record insert failed after the lines were written, the error write committed the lines) → they sat in the queue / "Never" while the transcript showed. `speech.repair()` rebuilds records at start; `_store` rolls back on failure; `pending()` skips videos that have lines
- [x] `engine/clips.py`: exact clips (ffmpeg H.264/AAC re-encode, -progress), files in `<download_dir>\Clips`, thumbs `media/clips/{id}.jpg`, moved with storage moves, ignored by disk scanners
- [x] `/api/videos/{vid}/stream` (range) + Clip window (I/O/P, drag handles, replayed-part suggestions, inline rename, delete) + Clips screen with in-app player
- [x] "Link only" files no longer ask on rating: they wait in Storage analyser → To delete (first group) with ✂ per row and "Delete the file" in the clip window; stats `to_delete`
- [x] "Not for me" already recycled the file and kept the link; label now "Not for me" when a known link is pasted
- [ ] Installer 1.0.2 — after he has used Phases 9–11

## Phase 12: Simpler app (built 19 Dec 2026 · mockup `design/Simpler Mockup v4.html`)
His change during the build: no "To sort" button; the Decision row is the old four cards (♥ Forever, Keep file, Link only, Not for me); click an active one again to clear it.
Build order (tick as done):
- [x] 12.1 Engine: Watchlist / Watch later become lists (`wl_at`, `later_at`, migration `lists_v2`), status = new|kept|rejected; folders + folder_items tables and routes; "Find full version" built-in folder + short-link suggestions; keep set → leaves To sort
- [x] 12.2 UI shell: screens stay mounted (state kept: search, selection, scroll), sidebar = today's minus Review + Watchlist + Folders section (Finds icon unchanged), Downloads tray at the sidebar bottom
- [x] 12.3 One video panel (VideoPanel) used by Home Review and the floating window; Space play (file stream in-app; links try yt-dlp stream, else Browser tab), ← →, 1–5, K/L/X, F/W/T, G, /, D, O, E, Esc; key hint bar
- [x] 12.4 Home = Review (Everything / Downloaded / Links, "Just downloaded" first) + Watch shelves; Review screen removed
- [x] 12.5 Inbox: Grid / Categories switch, S select, Space play, K/W/T/X bulk, double-click opens the window (never the browser)
- [x] 12.6 Library: one fixed filter row, Grid / Table / Categories all open the panel with ← →, folder views, Find full version
- [x] 12.7 Categories: xHamster vocabulary (all groups incl. "Show all") in one type-to-add box everywhere
- [x] 12.8 Downloads: tray (downloading / waiting / done / failed + retry), background jobs folded, Windows Downloads folder watcher ("New video found → Add to library", asks each time)
- [x] 12.9 Guide, docs, QA on a copy (qa2–qa7 + new checks), then report
v4 changes from his feedback: Inbox stays its own bulk page (Grid / Categories switch), not part of Home; sidebar stays as today minus Review (Favourites, Watchlist, Watch later, Clips stay as sidebar items; his own folders + Find full version where Saved views were); one key set everywhere (Space play, ← → prev/next, 1–5, K/L/X, F/W/T, G folder, / category, S select, Enter open, Esc). Fixed now: Library Watchlist tab sorts newest-added first (Inbox adds were buried at row ~137 by id).
His answers (19 Dec): one field "Decision" · keep Watchlist and Watch later separate · app folders · merge Home + Review · "Find full version" folder.
- [ ] Menu: Home (Sort / Watch) · Library · Browser · Settings, plus Folders (♥ Favourites, Watchlist, Watch later, Clips, Find full version, his own)
- [ ] Decision = To sort · Keep file · Link only · Not for me (rating sets it: 4–5 keep, 3 link, 1–2 not for me); Watchlist / Watch later become built-in folders
- [ ] One video panel everywhere (Home card = floating window), ← → through the list it was opened from
- [ ] Home = Review (Everything / Downloaded / Links); Review screen goes, Inbox stays
- [ ] Library: one fixed filter row (Category · Rating · Decision · Sort · More filters), grid/table, bulk bar with Rate / Decision / Folder / Category
- [ ] Every screen keeps its search, selection and scroll; double click opens the video window, never the browser
- [ ] Categories: xHamster's own list (251 read from xhamster.com/categories; fetch the "Show all" groups too), one type-to-add box everywhere
- [ ] Find full version: folder kept out of Home/Library + list of short links (<4 min) to mark in bulk
- [ ] Finds, Taste, Guide move into Settings; Ask, Add links, Sync from Chrome, Columns, Fields into "More"

## Phase 13: Speed (28 Dec 2026)
- [x] Safety backup (`data/safety-backups/`), measured on a copy, flame graphs before/after (`perf/flamegraph.html`)
- [x] Instant edits with rollback, saves in click order, one shared reload
- [x] Match scores: remembered theme matches + lookup of shared tags (6.2 s to 1.2 s, identical scores), fresh % arrives by itself
- [x] Faster Library / Inbox / counts requests; hidden screens don't redraw
- [x] Inbox Next / Previous in the video window
- [x] CHANGELOG.md, ISSUES.md, AGENTS.md
- [ ] Draw fewer cards on first opening (ISSUES 8)
- [ ] Downloads at the same time: setting 1 to 10 (ISSUES 1)

## Next ideas (not promised)
- [ ] Learn theme weights from ratings once ~150 ratings exist
- [ ] Discovery for sites other than xHamster / xMegaDrive (check each site's page format)
- [ ] Per-moment taste: which transcript lines / frames are in your replayed parts

## Loose ends
- [ ] V082 "Slavegirl" has a file name from the Excel sheet but the file isn't on disk
- [ ] 2 loved pages refuse server reads (V344 406, V473 403); discovery skips them
- [ ] 50 files with no source link (manual or later search)
- [ ] Empty old folders on D:
- [ ] Accent colour to match the pink logo (user to decide)
- [ ] RedTube unreachable from India (use Open in Chrome)
