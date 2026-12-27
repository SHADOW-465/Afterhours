import { useState } from "react";
import { Icon } from "../components/Icons";

// Each section: title, picture (screenshot in /guide, thumbnails blurred), steps, tips.
const S = [
  { id: "start", t: "Getting started", img: "home", steps: [
    "Open Afterhours from the Desktop shortcut. The engine starts with it and stops when you close it. Nothing leaves this laptop.",
    "The app keeps two piles. The Library is what you've kept (about a thousand). The Inbox holds everything imported from Opera that you haven't decided on yet (about 3,400). A video can have a V-number and still only be in the Inbox, which is why searching the Library misses it. Search there anyway: it says how many matches are waiting in the Inbox, and Ctrl K finds them too.",
    "Home → Review is one video at a time. Home → Watch is your watchlist, favourites and best matches.",
    "Updating: on this laptop Afterhours runs straight from the project folder. After an update, press Restart Afterhours in Settings (or Ctrl Shift R). No reinstall needed.",
    "The rail on the left switches screens. Collapse it with the arrow at its top; F11 gives the whole screen to the app.",
  ], tips: ["Ctrl K opens the command palette: jump to any video by ID or title.", "Ctrl + / − / 0 zooms the app (or the website, on the Browser screen)."] },
  { id: "add", t: "Adding videos", img: "addlinks", steps: [
    "Copy links from anywhere (WhatsApp, notes, Excel, another browser), come back to Afterhours and press Ctrl V on any screen. Or Library → Add links.",
    "The window sorts them: New, Already in library (with its V-number), or Blocked by the safety filter. Click a row to skip it.",
    "Category on Auto picks one from the page's tags. Add as Unrated, Watchlist or Later.",
    "Within a minute each link gets its title, thumbnail, length, tags, views, performers, studio and description from its page.",
  ], tips: ["Videos you opened in Chrome Profile 5 are checked every hour. Home shows a card when there are new ones.", "In the Browser, the + on any thumbnail sends it to your Basket."] },
  { id: "library", t: "Library", img: "library", steps: [
    "Every video in one table (or grid). The switch at the top shows Everything, only Files (downloaded) or Links only. Each row has a green File or blue Link badge.",
    "Recently added lists everything that came in after your Excel import, newest first, with a NEW badge for 3 days. “Added via” filters by where it came from: pasted links, found on disk, browser, or files with no source link.",
    "Grid, Table or Categories (top right). Click any video, or press Enter, to open the video window; ← → walk through the list you opened it from. Space opens a file in VLC; the ▶ on a card plays it inside the app.",
    "Filters wrap onto more lines instead of scrolling: Category, Rating, Decision, Sort and More filters. Your search, filters and selection stay when you go to another page and come back.",
    "Drag a column edge to resize it (double-click resets), drag a header to move it, click a header to sort. Columns → Reset layout.",
    "Select with Shift-click, Ctrl-click or S (the table also has tick boxes). Then act on all of them: 1–5 rate, K L X decision, W watchlist, T watch later, G folder, / category. Esc clears the selection.",
    "More → Series suggestions, Manage tags (rename, merge, delete), Find & replace, Export to Excel/CSV.",
  ], tips: ["Ctrl Z undoes the last change.", "+ Add field makes your own columns: text, number, stars, yes/no, date, dropdown, tags, link."] },
  { id: "window", t: "The video window", img: "window", steps: [
    "The top bar shows the ID, ♥, title, ‹ position › and ×. Drag the bar to move the window; double-click it to centre it. ← → walk through the list you opened it from.",
    "Left: the ▶ plays it inside the app (Space opens a downloaded file in VLC instead), the contact sheet, VLC / Clip / Download / Open page.",
    "Right: rating, decision, lists (♥, watchlist, watch later), folders, categories. More details (E) has title, performers, series, tags, your fields, link, note, themes, transcript, looks-like and history. Esc closes.",
  ], tips: ["A yellow “Source uncertain” means the page found for a file has a different length. Check it."] },
  { id: "taste", t: "Taste & matches", img: null, steps: [
    "Taste (left rail) holds your themes in four columns: Love, Like, Curious, Avoid. Each theme has words that mean it, optional “unless” words, example videos and your note.",
    "Add one fast: type “Feet worship: feet, toes, foot worship” and press Add. Click any card to edit it fully.",
    "Every video gets a match %: themes it matches plus how you rated similar videos. Hover a % (or open the video) to see why. “?” means not enough info; no number is made up.",
    "In Review, the theme chips under the match let you say yes (click) or no (click again) per video. That overrides the words.",
    "The top card shows how well matches track your real ratings. It gets sharper with every rating.",
    "Home now has Top picks, Because you loved…, Something new and Unwatched downloads. Smart watchlist rules (Taste screen) move high matches to your watchlist by themselves.",
    "Tidy categories suggests real categories for videos stuck in “Other”; you approve each.",
  ], tips: ["Library: Match column, sort by it, and a Match filter."] },
  { id: "keep", t: "Keep levels", img: null, steps: [
    "Each video can have a keep level: ♥ Forever, Keep file, Link only, Not for me. Set it in the video window, in Review after rating, or for many at once from the Library bulk bar.",
    "Your rating suggests a level (dashed outline). Click OK to confirm, or pick another.",
    "Choosing a no-file level on a downloaded video asks before deleting the file. The link, thumbnail, rating and notes always stay.",
    "Downloads pre-select the level's quality: Forever = best, Keep file = 720p (change it).",
    "Settings → Keep levels: rename levels, change colours and qualities, add your own, change which rating suggests what, ask vs automatic, and the weekly link-health check.",
    "Storage analyser → Shrink makes a smaller copy of files bigger than their level needs (re-download; re-encode if the link is dead).",
  ], tips: ["Library has a Keep column and a Keep filter, including “suggested, not confirmed”."] },
  { id: "ask", t: "Ask & find inside videos", img: null, steps: [
    "Type a question in plain words in the Ask bar on Home, or press Ctrl Shift F anywhere. E.g. “downloaded chastity 4 stars and up under 20 min”, “unrated links that match my taste”, “favourites not watched”, “added this week”.",
    "It shows what it understood as chips, so you can see exactly how it read you. “Show in Library” turns the answer into a Library list (Clear to go back).",
    "What's said: searches the transcripts. Click a result and VLC starts a few seconds before that line.",
    "What it looks like: describe a scene (“office”, “red lingerie on a bed”, “outdoors”). It compares your words with 12 frames from every download and the thumbnail of every link, and jumps to the best frame. Good at scenes, clothes and colours; rough at fine detail.",
    "All of this runs on this laptop. Nothing is sent anywhere.",
  ], tips: ["If no title, tag or transcript has your words, Ask falls back to searching by look, and says so."] },
  { id: "ai", t: "AI viewer (transcripts, looks, watching)", img: null, steps: [
    "Transcripts: Whisper runs in the background, speech-heavy videos first (JOI, encouragement, story…). See it on Home → Jobs and in Settings → AI viewer: pause, choose which videos, model, CPU threads.",
    "In Review and the video window, the transcript is under the frames. Click any line to play from there. “Transcribe next” moves a video to the front of the line.",
    "Looks like: the video window lists the videos that look most alike. Looks also feed the match % a little (“Looks like V114 (5★)”).",
    "Transcripts are editable: press Edit above the transcript, fix words, empty a line to delete it, + adds a line, then Save. Search and subtitles update at once.",
    "Subtitles: Play in VLC shows the transcript as subtitles (press V in VLC to hide them). The .srt button also saves a subtitle file next to the video for other players. Switch it off in Settings → AI viewer.",
    "Watching: every Play in VLC is tracked (how much you saw, and which parts you replayed). The video window shows a bar with replayed parts in pink; click one to jump straight there. Library has a Watched column.",
    "Duplicates: the storage analyser now finds the same footage even at different quality (12-frame comparison).",
  ], tips: ["Tracking needs VLC's normal mode. If you set VLC to “one instance only”, videos still play but aren't tracked."] },
  { id: "discover", t: "New finds (discovery)", img: null, steps: [
    "Every 3 hours the app quietly reads the pages of the videos you love (4★+ and ♥ by default, 40 pages a day at most) and notes the related videos on them.",
    "Finds → New finds shows the ones that 2+ of your loved videos point to, or that one ♥/5★ video points to and match 2+ of your themes. Each card says why.",
    "Nothing is added on its own. Use + (save as link), the clock (watchlist), download, + Basket, or × (never show again).",
    "Change the source (5★ only, 4★+, 3★+), turn auto off, or press Look now in the bar at the top.",
  ], tips: [] },
  { id: "move", t: "Installing & moving to a new laptop", img: null, steps: [
    "Afterhours is a normal Windows app: open it from the Start menu (type “after”) or the Desktop. Right-click it in the taskbar → Pin to taskbar.",
    "To remove it: Windows Settings → Apps → Afterhours → Uninstall. Your library is not deleted.",
    "Moving: Settings → Move to another laptop → Make a backup (about 70 MB). Copy it and your C:\\Afterhours folder to a USB drive.",
    "On the new laptop: run “Afterhours Setup”, open the app, Restore the backup (it restarts), then Find my video files and pick the copied folder.",
    "Install VLC there too. The transcript and image models download by themselves the first time.",
  ], tips: ["Windows may say “Windows protected your PC” for the installer because it isn't signed by a company: More info → Run anyway.", "Browser logins don't move (Windows locks them to the laptop); just log in again."] },
  { id: "inbox", t: "Inbox (big imports)", img: null, steps: [
    "Big imports, like your Opera bookmarks and history, land in the Inbox, not the Library, so your curated library stays clean.",
    "Inbox → Import from Opera shows what will come in, then imports. Only video pages from adult sites; searches, Google, movies and model pages stay out. Videos on sites it doesn't know come in marked “unsure”.",
    "“seen ×N” = how many times you opened or saved it. Sort by Opened most to find the ones you kept going back to.",
    "Grid or Categories (top). Click to select (Shift-click a range, S with the keyboard). Double-click or Enter opens the video window (the globe button opens the page in the Browser). Space plays it.",
    "With some selected: K to the Library, W watchlist, T watch later, G a folder, / a category, X not for me. Selections stay when you switch pages.",
    "Pick a site in the Site filter to keep or reject everything from that site at once.",
    "Titles, thumbnails and lengths fill in by themselves in the background (about 2 pages a second, the most-opened first). Dead links are hidden.",
  ], tips: ["Running the import again only adds new links and updates counts; nothing is duplicated.", "“Not for me” is remembered, so those never come back in a later import."] },
  { id: "pin", t: "PIN lock", img: null, steps: [
    "Settings → PIN lock: set a 4–8 digit PIN. Afterhours then asks for it when it opens, after you've been away (5–60 min, or never), and whenever you press Ctrl L.",
    "It hides everything on screen, including the browser. It does not lock or encrypt the video folders on the laptop: anyone at this computer can still open them in File Explorer.",
  ], tips: [] },
  { id: "fav", t: "Favourites", img: "favourites", steps: [
    "The heart marks the videos you love most. It's separate from stars: a 5★ can be good without being a favourite.",
    "Heart a video from any card, the video window, the Library's ♥ column, or press F in Review and in the video window.",
    "Favourites (left rail) is their own shelf: search, filter by category, sort by when you added them, rating, length or plays.",
    "“Download N not saved yet” keeps them safe if a site deletes the page. The storage analyser never suggests deleting a favourite.",
  ], tips: ["Library → Favourites tab, and the bulk bar's Favourite button, work too."] },
  { id: "review", t: "Home: Review one at a time", img: null, steps: [
    "Home → Review shows one video at a time, in the same panel the video window uses everywhere. Pick Everything, Downloaded or Links at the top; the order menu is on the right.",
    "The play button plays it right there: downloaded files from disk, links straight from the site (nothing is saved). If a site refuses, it offers the Browser tab. Space opens a downloaded file in VLC.",
    "1–5 rates it and the next one comes up. The rating also picks the decision (Keep file, Link only, Not for me, as set in Settings). K Keep file · L Link only · X Not for me. Click a decision again to clear it.",
    "F ♥ favourite · W watchlist · T watch later · G add to a folder · / add a category · D download · O open the page · E more details · Shift ← → skip 10 s.",
    "← → walk back through what you already decided (a yellow note shows your old choice) and forward again. Just-downloaded videos come first.",
    "Home → Watch shows your watchlist, favourites, just downloaded and best matches.",
  ], tips: ["The keys for whatever is on screen are always listed at the bottom."] },
  { id: "folders", t: "Folders, Watchlist & Find full version", img: null, steps: [
    "Folders are your own groups. Make one with + next to Folders in the menu, or type a new name in a video's Folders box (G). A video can be in several folders; files never move.",
    "Watchlist (want to watch soon) and Watch later (not now) are marks, separate from the decision: a video can be Keep file and on the watchlist.",
    "Find full version holds short links you kept only to find the longer video. They stay out of Home and the Library. Open it and press “Look through them” to pick more short links (under 4 minutes) in one go.",
  ], tips: ["In the Library and Inbox, select several and press G to put them all in a folder."] },
  { id: "downloads", t: "Downloads tray", img: null, steps: [
    "The line at the bottom of the menu shows what's downloading. Click it for the list: downloading, failed (with Retry and the reason), finished (Watch & rate).",
    "Videos you save by hand in any browser's Downloads folder show up as “New video found”. The app guesses which link it came from (title and length). Add moves the file into your Afterhours folder; × leaves it alone. Nothing is added without you.",
    "Background work (pictures for links, transcripts, sorting) is folded at the bottom of the same list.",
  ], tips: [] },
  { id: "clips", t: "Clips & keeping only your best", img: null, steps: [
    "Open any downloaded video and press ✂ Clip. It plays inside the app.",
    "Mark where the part starts (I) and ends (O), or drag on the bar; drag the two handles to adjust. P watches just that part. Yellow marks on the bar are parts you replayed in VLC; click one below the bar to use it.",
    "Give it a name and Save clip. It's an exact cut, saved in your Afterhours folder → Clips. Clips stay when the full video's file is deleted.",
    "Clips (left menu) shows every clip: click to play it here, N / B for next / previous, ↗ plays it in VLC.",
    "Keeping only your best: videos whose keep level says Link only (by default 3★ and below) go to Storage analyser → To delete. Nothing is asked when you rate. Open To delete, press ✂ on a video to clip what you want, then Delete the file. The link, rating and notes stay.",
    "Not for me deletes the file at once (Recycle Bin, 5 s undo) and keeps the link, so pasting it again shows “Not for me” instead of adding it twice. You can still open or download it.",
  ], tips: ["Settings → Storage & keep levels decides which ratings keep a file.", "Keys in the clip window: Space, ← → 5 s, Shift ← → 1 s, , . tiny steps, I, O, P, Enter."] },
  { id: "cats", t: "Categories", img: null, steps: [
    "Every video gets all the categories that fit (about 90 to choose from), plus one main one marked ★.",
    "The app fills them in by itself on this laptop: the site's tags, the title, the page text and your note, what's said (talk categories like JOI, CEI, chastity) and what's seen in the frames (only checks measured to be right 80%+ of the time).",
    "In a video's window or in Review: dashed = found automatically (hover says where). Click it to confirm, × to remove (it won't come back), ★ to make it the main one, + Add for any other.",
    "Library → Categories shows every category as a tile with its videos. The Category filter in Library and Inbox finds videos by any of their categories.",
    "Settings → Categories: change the words a category is found by, add your own categories, turn the picture check on or off, re-sort everything.",
  ], tips: ["Anything you set or remove yourself is never changed by the sorter."] },
  { id: "later", t: "Watch later", img: null, steps: [
    "Your “not now” shelf. Videos here never show in Review or Home until you bring them back.",
    "Rate now opens it in Review. Back to Review puts it in the queue. Select several with the round selector, or bring them all back at once.",
    "Watchlist is different: that's what you want to watch soon, and Home shows it.",
    "Settings → Review & Watch later sets what L does by default (keep until you bring it back, or return after a day / week / month).",
  ], tips: ["Library has Watch later in the bulk bar for many at once."] },
  { id: "transcripts", t: "Transcripts queue", img: null, steps: [
    "Settings → Transcripts shows what's being transcribed now, the queue in its real order, and what's done, failed or set to never.",
    "Drag ⋮⋮ to reorder, ⤒ to do one first, ⤓ to do it last, ✕ to never transcribe it. Select several for bulk actions.",
    "Your picks always go first, in your order. The rules (which videos, order, length limits) fill the rest. “Only the ones I pick” turns the automatic part off.",
    "“Not in queue” lists downloads the rules leave out, so you can add any by hand. Done → Redo makes a fresh transcript; Delete removes it.",
    "In a video's window: Transcribe next / Never. In Library: select videos → Transcribe next / No transcript.",
  ], tips: ["While one is running: Skip this one (never) or Do it last."] },
  { id: "browser", t: "Browser", img: "browser", steps: [
    "A private browser inside the app with ad and cookie-banner blocking. Tabs come back after a restart.",
    "Thumbnails on sites get a + (send to Basket) and a “Seen” badge if you already have that video.",
    "The side panel shows the page you're on: save, download, rate, or what the library knows about it.",
    "Right-click a link for new tab / background tab. Ctrl-click and middle-click open background tabs.",
    "Tidy (in the tab bar) sends the other video tabs to the Basket and closes them, or closes duplicates.",
  ], tips: ["Move the mouse to the top edge in full screen to bring the toolbar back."] },
  { id: "finds", t: "Finds & Trail", img: "finds", steps: [
    "Basket: things you chose to look at later. Suggested: videos sites showed under the ones you opened, kept only if they're strong.",
    "Strong = suggested under 2+ videos you rated 4★ or more. Weak ones are cleared after the days you set in Settings.",
    "Trail: which video led to which, rebuilt from Chrome and recorded by the app. Best starting points are the videos whose trails reached the most keepers.",
  ], tips: ["Start here opens a starting point in the Browser."] },
  { id: "download", t: "Downloading & sizes", img: "download", steps: [
    "Press Download on any video. The app reads the page and lists every quality with its real file size and your free space.",
    "Pick one (720p is usually a third of 1080p). Tick “use this for bulk downloads too” to make it your default.",
    "Bulk downloads from the Library use the default in Settings → Folders & programs → Download quality.",
  ], tips: ["If a site won't tell its sizes, you can still download at your default quality."] },
  { id: "space", t: "Storage analyser", img: "analyser", steps: [
    "Settings → Storage → Analyse space (or Library → More). Shows each drive, how much is your videos, and splits them by category, rating or quality.",
    "“Could free” lists files rated 1–2★, true duplicates (same length to 0.2 s and same size) and files bigger than 1080p.",
    "Tick files and press “Delete files, keep entries”: the files go to the Recycle Bin, but each video keeps its rating, note and link, so you can re-download it.",
  ], tips: ["Favourites can't be deleted from here."] },
  { id: "files", t: "Storage & folders", img: "settings", steps: [
    "Settings → Storage: Change location… picks where the Afterhours folder lives. It shows what will move and the free space, then moves everything and updates the library.",
    "Organise folders: every file goes into Afterhours › Category › Series. After that, changing a category or series moves the file, and new downloads land in place.",
    "Videos on disk that aren't in the library are listed there; Import adds them and looks for the page each came from.",
  ], tips: ["Close VLC before moving. A file that's playing is skipped and listed."] },
  { id: "bot", t: "The Afterhours bot", img: null, steps: [
    "In Hermes, open Bots → Afterhours. Chat about your taste, or ask it to do things: “find my unrated chastity videos”, “rate V488 5★ and add a note”, “what should I watch tonight?”.",
    "It works through this app, so the app has to be open.",
    "It keeps what it learns about your taste in Settings → Bot context. Read and edit it any time.",
  ], tips: ["It asks before rejecting videos or changing more than 10 at once."] },
];

export default function Guide({ app }) {
  const [on, setOn] = useState(S[0].id);
  const sec = S.find((x) => x.id === on);
  return (
    <section className="screen on">
      <div className="top"><div><h1>Guide</h1><div className="sub">How every part of Afterhours works. Pictures have thumbnails blurred.</div></div></div>
      <div className="guide">
        <nav className="g-nav">
          {S.map((x, i) => <button key={x.id} className={on === x.id ? "on" : ""} onClick={() => setOn(x.id)}><span className="mono">{String(i + 1).padStart(2, "0")}</span>{x.t}</button>)}
        </nav>
        <article className="g-body" key={sec.id}>
          <h2>{sec.t}</h2>
          {sec.img && <img className="g-img" src={`./guide/${sec.img}.png`} alt="" onError={(e) => (e.currentTarget.style.display = "none")} />}
          <ol className="g-steps">{sec.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          {sec.tips?.length > 0 && <div className="g-tips"><b>Tips</b>{sec.tips.map((t, i) => <p key={i}>{t}</p>)}</div>}
          <div className="g-next">
            {S.indexOf(sec) < S.length - 1 && <button className="btn" onClick={() => setOn(S[S.indexOf(sec) + 1].id)}>Next: {S[S.indexOf(sec) + 1].t}<Icon n="fwd" /></button>}
          </div>
        </article>
      </div>
    </section>
  );
}
