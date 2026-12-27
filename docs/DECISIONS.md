# Decisions log

Newest at the bottom. Each one is a choice with its reason, so it isn't re-argued later.

| Date | Decision | Why |
|---|---|---|
| 17 Dec | Electron + Python FastAPI + React + SQLite, local only | Needs a real browser inside, ffmpeg/yt-dlp in Python, rich UI; nothing leaves the laptop |
| 17 Dec | Suggestion pool keeps only strong candidates (2+ sources rated 4★+, score ≥4); weak ones pruned after 7 days | User wants quality over quantity, not hoarding |
| 17 Dec | Strength computed live from current ratings | Re-rating changes suggestions immediately |
| 17 Dec | Thumbnails cached locally (`media/<id>/site.jpg`) | Survive dead links |
| 17 Dec | App zoom and page zoom are separate | Ctrl +/- did the wrong thing on non-browser screens |
| 17 Dec | Local-only AI; skip AI summaries; transcripts speech-heavy first | 8 GB RAM, privacy |
| 17 Dec | Themes as data, editable | Excel categories don't predict taste; taste is broad and growing |
| 17 Dec | Floating window instead of side drawer; table read-only | User preference |
| 17 Dec | Keep: tag manager, find & replace, column resize, CSV. Drop: board view, charts, light theme, .exe installer | Usefulness vs cost (user agreed) |
| 17 Dec | Bot = Hermes profile `afterhours`, Claude Haiku 5.5, compaction 0.40; memory in `data/bot-context.md`; default memory/work skills removed from the clone | Cheap, focused, isolated |
| 18 Dec | Favourites (♥) separate from stars | 29 videos at 5★, so stars alone aren't selective |
| 18 Dec | Duplicate = length within 0.2 s and size within 1% (or same title + length within 3 s) | Looser rules flagged different clips |
| 18 Dec | Afterhours folder on C: for now, layout Category › Series; D: folder groupings kept as tags | User's choice; revisit after trimming |
| 18 Dec | Selected rows use `row-picked` | `.sel` clashed with the Select component and collapsed rows |
| 18 Dec | Keep levels: Forever / File / Link only / Not for me, all customisable; ask before deleting files | User wants storage for best-of-best only |
| 18 Dec | Shrink = re-download smaller first, re-encode only if the link is dead | Re-encode is slow on the i7-7600U |
| 18 Dec | Docs in `docs/` are the source of truth for the plan | The assistant loses context between sessions |
| 18 Dec | Taste match = themes (diminishing returns, avoid −3) + weighted similarity to rated videos (rare tags count more); no ML model | Explainable "why", works with 60 ratings, instant on 8 GB RAM |
| 18 Dec | "?" instead of a number when no theme matches and nothing similar is rated (~40% of videos today) | Honest-UI principle |
| 18 Dec | Seeded 11 themes from the bot-context draft; user edits from here | Start useful, stay editable |
| 18 Dec | PIN hides the app only (PBKDF2 hash in settings), not disk encryption | Encrypting 49 GB of video would be slow; stated in the UI |
| 18 Dec | Smart rules only touch unrated, status "new" videos | Never overrides the user's own decisions |
| 18 Dec | Whisper base.en by default (already on the laptop, ~9× real time); small.en optional | Speed on i7-7600U; accuracy good enough for search |
| 18 Dec | Transcribe in a separate below-normal-priority process | Frees the model's RAM after each video; the app stays responsive |
| 18 Dec | CLIP ViT-B/32 quantized ONNX for looks (no PyTorch) | ~90 MB model, 0.7 s/video on CPU; enables search by description |
| 18 Dec | Duplicates by aligned CLIP frames (≥9/12 at ≥0.90, length ±3 %), not dHash | dHash flagged static POV videos as copies; a 240p re-encode scores 12/12, closest different videos 3/12 |
| 18 Dec | Looks weight in match is small (±8 pts) and only for neighbours ≥0.86 cosine | Looks predict ratings at r≈0.44; useful but secondary to themes |
| 18 Dec | Ask is a rule parser, not an LLM | Local, instant, explainable ("Understood:" chips); the private bot covers open-ended questions |
| 18 Dec | Discovery reads only loved pages, ≤40/day, 3 s apart, approve-only | Polite to sites, quality over quantity, nothing auto-added |
| 18 Dec | Watch tracking through VLC's HTTP interface on 127.0.0.1 with a random password per play | No VLC plugin needed; nothing exposed |
| 18 Dec | Taste adapts by suggestion, not silently: shifts are proposed, the user clicks | Themes stay his; a silent model would drift on 62 ratings |
| 18 Dec | Shift detection ignores transcripts and words in >12 % of the library, performer/studio/series names | Speech made "like/want/how" look like tastes |
| 18 Dec | Bot context = user's words + app-written Live section between markers | Bot always current without the user re-typing; his own text never overwritten |
| 18 Dec | electron-builder NSIS, per-user, with bundled Python embeddable + ffmpeg (~300 MB installer) | Works on a new laptop with nothing preinstalled except VLC; no admin |
| 18 Dec | Installed app on this laptop runs the project folder (`code_dir`) | Code changes apply without reinstalling; the bundled copy is for other laptops |
| 18 Dec | Data never inside the program folder; backups exclude videos and AI models | Uninstall/upgrade can't touch the library; backup stays ~70 MB |
| 18 Dec | Kept the old browser profile folder name (afterhours-shell) | Logins and saved tabs survive the switch to the installed app |
| 18 Dec | Big imports go to an Inbox in the same database, not a second library | Same features, no merge step; one-click promotion; whole import undoable from the snapshot |
| 18 Dec | Repeat opens = "seen ×N" badge + sort, not an automatic rating | Reloads and re-saves also repeat; ratings stay his |
| 18 Dec | Bookmark dates equal to the sync day are treated as unknown | Opera sync stamped 5,553 bookmarks with the download day |
| 18 Dec | "Not for me" from the Inbox keeps the row as rejected | So a later re-import never brings it back |
| 18 Dec | No component definitions inside render; editable inputs use EditText | The app re-renders every 2.5 s; remounts were losing focus and typing |
| 18 Dec | UI preferences live in the DB, localStorage is only a cache | Force-closes lost localStorage writes; prefs now move with backups |
| 18 Dec | Subtitles generated per play into data/subs, not written next to videos by default | Keeps the video folder clean; .srt export is one click when wanted |
| 18 Dec | Watch later ≠ Watchlist: later = parked out of Review/Home; watchlist = want to watch soon | He wanted a "not now" dump that stops repeats |
| 18 Dec | Review order is his choice and frozen per session | Re-sorting on every score refresh made the same videos jump back |
| 18 Dec | Transcript queue = his picks (qpos) → rules → "last" | Full control without giving up the automatic part |
| 18 Dec | No installer rebuild until he has used the build | On this laptop the app runs the project folder; restart is enough |
| 18 Dec | Several categories per video + one main; filled locally; his choices and removals are permanent | He chose these options; privacy rule keeps AI local |
| 18 Dec | Picture check only where measured ≥80% on ≥20 videos | Honest UI: no category from a guess we haven't checked |
| 18 Dec | Page descriptions count only together with another source | Site descriptions list many categories (SEO) |
| 18 Dec | The app always replaces an engine it didn't start | A leftover engine silently served old code after restarts |
| 18 Dec | Clips are exact re-encoded cuts, separate files in <download folder>\Clips | He wants just the parts; a stream copy starts at the previous keyframe (seconds early) |
| 18 Dec | Link-only files wait in "To delete" instead of a popup per rating | He asked for files to go to a trash list he empties, with room to clip first |
| 18 Dec | Not for me keeps deleting the file at once (Recycle Bin + 5 s undo) | His explicit request; the link stays so a re-paste is recognised |
| 19 Dec | Simplify: 4 places + folders; Keep & Status → one "Decision"; Home + Review merged; app folders; Find full version folder | He felt overwhelmed and went back to browser + manual downloads |
| 19 Dec | Watchlist / Watch later = marks (wl_at, later_at), not statuses; status = new / kept / rejected (migration lists_v2) | A video can be Keep file AND on the watchlist; Keep vs Status confused him |
| 19 Dec | Decision row = the keep levels only (no "To sort" button); click again to clear | He found "To sort" unnecessary; liked the old four cards |
| 19 Dec | One VideoPanel for Home Review and the floating window; old Review screen and Detail window removed | Two different editors with no flow |
| 19 Dec | Visited screens stay mounted (hidden) | Selections/search were lost when he switched pages |
| 19 Dec | Links play in-app through an engine proxy (yt-dlp → HLS rewrite, hls.js); nothing saved | Space should play everywhere; sites block direct requests (CORS/referer) |
| 19 Dec | Downloads folder watcher asks each time ("New video found → Add") | He still downloads by hand in browsers |
| 19 Dec | xHamster's category names offered for picking (186 not already in the app); the sorter doesn't use them | He wanted the site's full list; adding them to the sorter would add noise |
| 19 Dec | ♥ Forever removed from the Decision row (the heart already means best quality); the 3 videos marked Forever were already favourites, so only the mark was cleared | He said Forever is just the favourite |
| 19 Dec | Space opens a file in VLC; the play button plays inside the app. The key bar is a solid strip with a Show/Hide switch in Settings | His choice, after the first build played everything inside the app |
| 28 Dec | Keep Electron + FastAPI + React + SQLite; no Rust or Astro rewrite | Measured: saves took about 10 ms. The lag was waiting for the engine before showing a change, and re-scoring everything |
| 28 Dec | Edits show first and save behind, with rollback | Watchlist took 470 ms to show, the heart (already instant) 63 ms |
| 28 Dec | No new database index | It only helped after ANALYZE, which itself made the query slower |
