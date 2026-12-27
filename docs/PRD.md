# Afterhours: Product Requirements (PRD)

Owner: Showmik · Builder: Hermes (Claude) · Started: 17 Dec 2026 · Living document. Update it whenever scope changes.

## 1. What it is
A private, local-only desktop app for managing, customising and exploring a personal adult video library: links and downloaded files, ratings, notes, taste, discovery, and a private chat bot. It replaces an Excel sheet plus HTML pages and endless Chrome tabs.

## 2. Who it's for
One user, on one Windows 10 laptop (i7-7600U, 8 GB RAM, no GPU). Tech-savvy, wants everything customisable, values **quality over quantity**, and has a broad taste that keeps growing.

## 3. Principles (non-negotiable)
1. **Private by default.** Engine listens on 127.0.0.1 only. No cloud AI for app features; all AI (transcripts, fingerprints, taste) runs on the laptop. Nothing is uploaded. The one exception is the opt-in Hermes bot, which uses the chosen model provider.
2. **Honest UI.** No fake scores. If the app doesn't know, it says "not enough info". Matches always show *why*.
3. **Never lose data.** Links are never deleted. Deleting a file keeps the entry, rating, note and link. Files go to the Recycle Bin, never hard-deleted. Daily DB backups (14 kept).
4. **Customisable.** Fields, columns, views, themes, keep levels, qualities and folders are all editable in the UI, not in code.
5. **Every control is styled.** No native selects, prompts, confirms, checkboxes or title tooltips.
6. **Quality over quantity.** Suggestions are pruned. Only strong signals survive. Storage goes to the best videos.
7. **Safety filter.** Anything involving minors, non-consent presented as real, or hidden cameras is blocked everywhere (save, download, suggest).
8. **Usable in phases.** Each phase ships working on its own.

## 4. Feature areas & requirements
Status: ✅ built · 🟡 partly / in progress · ⬜ planned. Details and order are in [ROADMAP.md](ROADMAP.md).

### 4.1 Library ✅
- Table and grid of every video. Click a row to open a floating, draggable editor window (Prev/Next through the list).
- Resizable and reorderable columns; custom fields (8 types); saved views; filters (category, site, status, rating, length, added-via); Everything / Files / Links switch; Recently added tab with NEW badges; bulk actions; undo; tag manager; find & replace; Excel/CSV export.
- Series + part, with suggestions from titles.

### 4.2 Adding videos ✅
- Paste links anywhere (Ctrl V) or Add links; shows new / already have / blocked.
- Details fetched automatically: title, thumbnail, length, tags, views, description, performers, studio, category guess, dead-link check.
- Chrome Profile 5 inbox: new video pages checked hourly.
- Files on disk that aren't in the library are imported and their source page found (history, Desktop exports, xHamster search with title + length match).

### 4.3 Review ✅
- One video at a time, in Downloaded or Links-only mode. Keys 1–5 / D / L / F / Space.
- Previous / Next through past reviews, with the old rating shown and editable.
- Theme chips while reviewing.

### 4.4 Browser ✅
- Embedded tabs (own profile, ad and cookie-banner blocking), saved tabs, zoom, full screen, collapsible panels.
- + to Basket on thumbnails, "Seen" badges, right-click menu, tab tidy-up, side panel to save, rate or download.
- Downloads ask for quality with real sizes.

### 4.5 Finds & Trail ✅
- Basket, plus a suggestion pool. A video is strong when suggested under 2+ videos rated 4★+. Weak ones are pruned after N days.
- Trail: which video led to which (rebuilt from Chrome, recorded live), and best starting points.
- Suggestions ranked by theme match.

### 4.6 Favourites ✅
- ♥ separate from stars, with its own screen. Protected from deletion. Download-all for unsaved ones.

### 4.7 Storage ✅
- One Afterhours folder (on C: for now). Move it anywhere with a preview and free-space check. Organised as Category › Series; auto-placed on change and download.
- Storage analyser: drives, breakdown, could-free (1–2★, true duplicates, >1080p), delete files but keep entries.
- Cancel downloads (deletes partial files); clear the download list.
- **Keep levels** (Forever / File / Link only / Not for me, fully customisable), quality by level, Shrink (re-download smaller, re-encode fallback), weekly link-health check. See §5.

### 4.8 Taste engine ✅ (Phase 2)
- Themes as data (Love / Like / Curious / Avoid, keywords, notes, examples), editable on a Taste screen with a free-text add box.
- Match % per video and link, with "why"; "not enough info" when signals are weak.
- Home rows: Top picks, Because you loved X, Something new, Unwatched downloads.
- Rules and a smart watchlist; Finds ranked by taste; PIN lock; category suggestions for "Other".
- Match is explainable by design: theme words + similar rated videos, no black-box model. Accuracy is shown on the Taste screen.

### 4.8b Taste that adapts ✅ (Phase 5)
- Older ratings fade (half-life setting); shift suggestions (new theme, new word, level up/down) from recent ratings, notes and tags; the bot's context gets a Live taste section written by the app.

### 4.9 AI viewer ✅ (Phase 3, local only)
- Whisper transcripts (speech-heavy first), search inside speech, jump to that moment in VLC.
- Visual fingerprint (CLIP, on-device): looks-like, search by description, true duplicates.
- VLC watch tracking (coverage, replayed parts).
- AI summaries are skipped (8 GB RAM; cloud breaks privacy).

### 4.10 Discovery & Ask ✅ (Phase 4)
- "New finds" shelf filled from the related videos under loved pages, ranked by themes, approve-only.
- Ask: plain-language search over the library (local parser, shows what it understood, never ignores a filter).

### 4.11 Private bot ✅
- Hermes profile `afterhours` (Claude Haiku 5.5, compaction at 40%). Controls the app via its local API.
- Taste memory in `data/bot-context.md`, editable in Settings. Isolated from work context.

### 4.12 App shell ✅
- Full-bleed dark window with its own title bar, the user's heart logo on the taskbar and shortcut, a Guide page with screenshots.

## 5. Keep levels (agreed 18 Dec 2026)
| Level | Meaning | File | Default quality |
|---|---|---|---|
| ♥ Forever | Best of the best | kept, protected | best |
| File | Liked a lot | kept | 720p |
| Link only | Watched, "just in case" | none (link + thumb + details kept) | — |
| Not for me | Disliked | none, hidden | — |

- Rating and ♥ suggest a level; the user confirms. Names, qualities, the rating mapping and "ask vs auto" are all editable in Settings.
- Moving a level down offers to delete or shrink the file; moving up to Forever offers a better re-download.
- Shrink = re-download at lower quality; re-encode only if the link is dead. The old file is removed only after the new one checks out.

## 6. Out of scope (decided)
Board view, dashboard charts, light theme, .exe installer (revisit on PC change), cloud AI summaries.

## 7. Success measures
- Can find any video (file or link) in under 10 s.
- Storage holds mainly ♥/File videos at sensible quality.
- Suggestions shown are ones he actually rates 4★+ (tracked once Phase 2 ships).
