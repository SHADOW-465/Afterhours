# Building and installing Afterhours

## Make the installer
1. `python build/make_runtime.py` (only when Python packages change): puts Python 3.12 embeddable + `engine/requirements.txt` into `build/python`, and ffmpeg into `build/ffmpeg`.
2. `cd ui && npm run build`
3. `cd shell && npm run dist` (~6 min) → `dist-installer/Afterhours Setup <version>.exe` (~300 MB). Bump `version` in `shell/package.json` for a new release.

## What the installer does
- Per-user install (no admin) to `%LOCALAPPDATA%\Programs\Afterhours`, folder can be changed.
- Start menu + Desktop shortcut "Afterhours" with the logo; listed in Settings → Apps with Uninstall.
- Uninstall removes the program only. The library (data folder) and browser profile stay.
- Not code-signed: a new laptop shows "Windows protected your PC" → More info → Run anyway.

## How the installed app finds things (`shell/loader.js`)
| What | Default | Override in `%APPDATA%\Afterhours\config.json` |
|---|---|---|
| Code (engine, UI, main.js) | bundled copy in `resources/` | `code_dir` (this laptop: the project folder, so edits apply without reinstalling) |
| Python | bundled `resources/python/python.exe` | `python` (used only with `code_dir`) |
| Library data | `%LOCALAPPDATA%\Afterhours\data` | `data_dir` (this laptop: `private-library\data`) |
| Browser profile | `%APPDATA%\afterhours-shell` | — |
Test-only env vars: `AH_BUNDLED=1` (ignore code_dir), `AH_DATA`, `AH_USERDATA`, `AH_PORT`, `AH_DEBUG`.

## Moving to a new laptop
1. Old laptop: Settings → Move to another laptop → Make a backup (≈70 MB: database, thumbnails, bot context).
2. Copy the backup + the `Videos\Afterhours` folder to a USB drive.
3. New laptop: run the installer → Afterhours opens → Restore a backup → it restarts.
4. Settings → Find my video files → choose the copied videos folder.
5. Install VLC (and set its path in Settings if not standard). Whisper and the image model download themselves on first use.
6. Not moved: browser logins (Windows encrypts them per machine), the Hermes `afterhours` bot profile (copy `%LOCALAPPDATA%\hermes\profiles\afterhours` if Hermes is installed there).

## Verified (18 Dec 2026)
Fresh install with empty data: engine up in 3 s, "Restore a backup" prompt shown. Backup 70 MB / 915 files; restored copy showed 648 videos, 202 files, 62 ratings, 11 themes, Ask working.
