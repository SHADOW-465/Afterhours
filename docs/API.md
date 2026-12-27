# Engine API (generated)

Base: `http://127.0.0.1:47321` (local only). Regenerate with `python docs/gen_api.py`.


## videos

| Method | Path | Notes |
|---|---|---|
| GET | `/api/health` |  |
| POST | `/api/shutdown` | The app calls this on start when it finds an engine it didn't start itself (a leftover with old code). |
| GET | `/api/videos` |  |
| GET | `/api/videos/{vid}` |  |
| PATCH | `/api/videos/{vid}` |  |
| GET | `/api/videos/{vid}/events` |  |
| POST | `/api/videos/{vid}/decision` | The one Decision field: 'sort' (To sort) or a keep level key. 'reject' goes through /decide (Recycle Bin + undo). |
| POST | `/api/videos/{vid}/decide` |  |
| POST | `/api/bulk` |  |
| POST | `/api/undo` |  |
| POST | `/api/videos/{vid}/play` |  |
| GET | `/api/videos/{vid}/stream` | The file for the in-app player (clipping). Range requests let it seek. |

## play a link inside the app (nothing is saved)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/videos/{vid}/remote` |  |
| GET | `/api/remote/{vid}/play.m3u8` |  |
| GET | `/api/remote/{vid}/pl` |  |
| GET | `/api/remote/{vid}/seg` |  |
| GET | `/api/remote/{vid}/file` |  |

## clips

| Method | Path | Notes |
|---|---|---|
| GET | `/api/clips` |  |
| POST | `/api/clips` |  |
| PATCH | `/api/clips/{cid}` |  |
| DELETE | `/api/clips/{cid}` |  |
| POST | `/api/clips/{cid}/retry` |  |
| GET | `/api/clips/{cid}/stream` |  |
| POST | `/api/clips/{cid}/play` |  |
| POST | `/api/clips/{cid}/reveal` |  |
| POST | `/api/videos/{vid}/reveal` |  |
| POST | `/api/open-chrome` |  |

## fields, views, categories

| Method | Path | Notes |
|---|---|---|
| GET | `/api/fields` |  |
| POST | `/api/fields` |  |
| PATCH | `/api/fields/{key}` |  |
| DELETE | `/api/fields/{key}` |  |
| GET | `/api/views` |  |
| POST | `/api/views` |  |
| DELETE | `/api/views/{view_id}` |  |
| POST | `/api/categories/rename` |  |

## stats, jobs, settings

| Method | Path | Notes |
|---|---|---|
| GET | `/api/stats` |  |
| GET | `/api/jobs` |  |
| POST | `/api/downloads` |  |
| POST | `/api/downloads/formats` |  |
| GET | `/api/storage/analyse` |  |
| POST | `/api/storage/delete-files` |  |
| GET | `/api/dlwatch` |  |
| POST | `/api/dlwatch/add` |  |
| POST | `/api/dlwatch/dismiss` |  |
| POST | `/api/dlwatch/settings` |  |
| POST | `/api/downloads/{did}/retry` |  |
| POST | `/api/downloads/{did}/cancel` |  |
| DELETE | `/api/downloads/{did}` |  |
| POST | `/api/downloads/clear` |  |
| POST | `/api/ytdlp/update` | Sites change often; the newest yt-dlp build usually fixes broken downloads. |
| GET | `/api/settings` |  |
| POST | `/api/settings/beacon` | navigator.sendBeacon on window close (plain-text JSON body). |
| PUT | `/api/settings` |  |
| POST | `/api/rescan` |  |
| POST | `/api/import` |  |
| GET | `/api/export.xlsx` |  |

## built-in browser

| Method | Path | Notes |
|---|---|---|
| POST | `/api/browser/page` | Called by the app's browser on every page load. Returns what we know about the page and its links. |

## finds: basket + suggestion pool

| Method | Path | Notes |
|---|---|---|
| GET | `/api/finds` |  |
| GET | `/api/finds/stats` |  |
| POST | `/api/finds/basket` |  |
| POST | `/api/finds/status` |  |
| POST | `/api/finds/promote` | Move a basket/suggested item into the library: save, watchlist, download or reject. |
| POST | `/api/finds/prune` |  |
| POST | `/api/browser/save` |  |

## add links from anywhere

| Method | Path | Notes |
|---|---|---|
| POST | `/api/links/parse` |  |
| POST | `/api/links/add` |  |
| POST | `/api/meta/retry` |  |
| POST | `/api/meta/retry-vpn` | After turning a VPN on: try every link set aside as 'needs VPN' again. |
| POST | `/api/videos/{vid}/refetch` | Get this video's picture and details again, now. |

## storage: where the Afterhours folder lives

| Method | Path | Notes |
|---|---|---|
| GET | `/api/storage` |  |
| POST | `/api/storage/plan` |  |
| POST | `/api/storage/move` |  |
| POST | `/api/storage/open` |  |

## trail + Chrome sync

| Method | Path | Notes |
|---|---|---|
| POST | `/api/chrome/sync` |  |
| POST | `/api/trail` |  |
| GET | `/api/trail/starts` |  |
| GET | `/api/trail/{vid}` |  |

## library tools: tags, find & replace, CSV

| Method | Path | Notes |
|---|---|---|
| GET | `/api/tags` |  |
| POST | `/api/tags/rename` | Rename a tag everywhere. If the new name already exists, the two are merged. Empty new name deletes it. |
| POST | `/api/replace` |  |
| GET | `/api/export.csv` |  |

## Chrome inbox, orphan files, folder organising

| Method | Path | Notes |
|---|---|---|
| GET | `/api/chrome/inbox` |  |
| POST | `/api/chrome/dismiss` |  |
| GET | `/api/orphans` |  |
| POST | `/api/orphans/import` |  |
| GET | `/api/series/suggest` |  |
| POST | `/api/series/set` |  |
| POST | `/api/organize/plan` |  |
| POST | `/api/organize/run` |  |

## keep levels

| Method | Path | Notes |
|---|---|---|
| GET | `/api/keep` |  |
| PUT | `/api/keep` |  |
| POST | `/api/storage/shrink` |  |
| POST | `/api/keep/health` |  |

## taste engine (Phase 2)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/taste` |  |
| POST | `/api/taste/drift/dismiss` |  |
| POST | `/api/taste/half-life` |  |
| GET | `/api/taste/scores` | fresh=1: wait for up-to-date scores (after an edit); else the last ones at once. |
| POST | `/api/taste/themes` |  |
| DELETE | `/api/taste/themes/{tid}` |  |
| POST | `/api/taste/tag` |  |
| PUT | `/api/taste/rules` |  |
| POST | `/api/taste/rules/run` |  |
| GET | `/api/categories` |  |
| POST | `/api/videos/{vid}/cats` | on: true = yes · false = no (never add it automatically) · null = back to automatic |
| POST | `/api/categories/sort` |  |
| POST | `/api/categories/calibrate` |  |
| PUT | `/api/categories/visual` |  |
| PUT | `/api/categories/words` | Change the words a category is found by. Empty = back to the built-in words. |
| POST | `/api/categories/custom` |  |
| DELETE | `/api/categories/custom/{name}` |  |
| GET | `/api/categories/suggest` |  |

## Phase 3: transcripts, visual, watching

| Method | Path | Notes |
|---|---|---|
| GET | `/api/speech` |  |
| PUT | `/api/speech` |  |
| GET | `/api/speech/search` |  |
| GET | `/api/speech/queue` |  |
| POST | `/api/speech/queue/act` | action: top | order | bottom | auto | skip | unskip | retry | redo | forget · ids: [video ids] |
| GET | `/api/speech/{vid}` |  |
| PUT | `/api/speech/{vid}` | Save an edited transcript (lines with start/end/text; empty lines are dropped). |
| POST | `/api/speech/{vid}/srt-next-to-video` |  |
| POST | `/api/speech/{vid}/queue` |  |
| GET | `/api/visual/similar/{vid}` |  |
| GET | `/api/visual/search` |  |
| GET | `/api/visual/duplicates` |  |
| GET | `/api/watch/{vid}` |  |

## Phase 4: discovery + Ask

| Method | Path | Notes |
|---|---|---|
| GET | `/api/discover` |  |
| PUT | `/api/discover` |  |
| POST | `/api/discover/run` |  |
| GET | `/api/ask` |  |

## move to another laptop

| Method | Path | Notes |
|---|---|---|
| GET | `/api/backup` |  |
| POST | `/api/backup/export` |  |
| POST | `/api/backup/inspect` |  |
| POST | `/api/backup/restore` | Stages the backup; the shell restarts the app and it's swapped in before the database opens. |
| POST | `/api/backup/relink` |  |
| POST | `/api/backup/restored-seen` |  |

## Inbox (big imports)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/inbox` |  |
| GET | `/api/inbox/cats` | Inbox Categories view: each category with its count and 4 pictures. |
| GET | `/api/inbox/stats` |  |
| GET | `/api/inbox/opera/preview` |  |
| POST | `/api/inbox/opera/import` |  |
| POST | `/api/inbox/act` |  |

## folders

| Method | Path | Notes |
|---|---|---|
| GET | `/api/folders/short-links` |  |
| GET | `/api/folders` |  |
| POST | `/api/folders` |  |
| PATCH | `/api/folders/{fid}` |  |
| DELETE | `/api/folders/{fid}` |  |
| POST | `/api/folders/{fid}/items` |  |

## PIN lock

| Method | Path | Notes |
|---|---|---|
| GET | `/api/pin` |  |
| POST | `/api/pin/check` |  |
| POST | `/api/pin/set` |  |

## review history (Previous / Next in Review)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/review/history` | Videos you've already decided on, most recent decision last (oldest first). |

## private bot (Hermes "afterhours" profile)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/bot/context` |  |
| PUT | `/api/bot/context` |  |
| GET | `/api/bot/search` |  |
| GET | `/api/bot/summary` |  |
