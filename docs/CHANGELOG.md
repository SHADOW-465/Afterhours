# Changelog

Newest first. What changed for the user, in plain words. Why it was done: DECISIONS.md. Still open: ISSUES.md.

## 28 Dec 2026: Speed (Phase 13)

Measured on a copy of the library, old and new engine run alternately (median of 3). Flame graphs: `perf/flamegraph.html`.

| | Before | After |
|---|---|---|
| Watchlist click until it shows | 470 ms | 15 ms |
| Keep in the Inbox until it leaves the list | 330 ms | 6 ms |
| Heart click until it shows | 63 ms | 38 ms |
| New match % after a rating (engine) | 6.2 s | 1.2 s |
| First match scores after opening the app | 8.3 s | 2.6 s |
| Loading the Library list | 669 ms | 215 ms |
| Inbox page | 180 ms | 48 ms |
| Other requests while scores are worked out | 82 ms | 10 ms |

### Fixed
- Inbox: Next / Previous (buttons and arrow keys) in the video window work, and so does moving on after a rating. The window only accepted Library videos.
- The new match % after a rating shows by itself. The screen used to ask once, get the old scores, and never ask again.
- Two quick edits within the same second no longer count as one for the match scores.

### Changed
- Stars, decisions, Watchlist, Watch later, favourites, folders, categories and field edits show at once and save behind. A failed save puts the old value back and says so.
- Saves for one video run in the order you clicked.
- Screens you are not looking at stop redrawing. They catch up when you open them.
- Several full reloads in a row become one, and an answer older than your last edit is dropped.
- Match scoring remembers each video's theme matches and only compares videos that share something. Same scores as before: checked on all 4,424.
- The bot's taste notes are rewritten once, 20 s after the last change.

## 20 to 21 Dec 2026: Downloads and link details

### Fixed
- Downloads stuck on "running": the workers crashed while taking a job.
- Slow downloads: progress is saved once a second and no longer holds the download up.
- Match % missing after a restart.
- xHamster tags, performers and channel are read from the page.

### Added
- "Get details again" for one video, a "needs VPN" group with Try again, and real counts for the link reader.
- 4 links are read at once from different sites. A site that says "slow down" rests for 5 minutes.
- Ctrl K also finds videos that are still in the Inbox.

## 19 Dec 2026: Simpler app (Phase 12)
- Home and Review merged, one video window everywhere, folders, Downloads tray, one set of keys. Details in ROADMAP.md.

Older phases: ROADMAP.md.
