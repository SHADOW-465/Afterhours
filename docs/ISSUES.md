# Issues

Open problems first. Add new ones at the top of the right list. When fixed, move the line to Fixed with the date and add it to CHANGELOG.md.

## Open

| # | Issue | What is known | Next step |
|---|---|---|---|
| 12 | Default settings are mixed into the source | Makes the code harder to share | Load defaults from `data/`, ship neutral examples |
| 11 | Rating an Inbox video once did not move on to the next one | 1 miss in test, then 5 clean runs. Cause not found | Watch for it. If seen again, note what else was running |
| 10 | The window froze and Windows closed it (21 Dec, 22:21) | Windows logged "Application Hang". Cause not proven | If it happens again: time, screen, running jobs |
| 9 | After a freeze the old engine can keep running | The next start then talks to old code | Make the shell check the engine's version at start |
| 8 | First opening of Library / Watchlist takes about 0.2 to 0.3 s | 150 cards are drawn at once. Coming back takes about 50 ms | Draw fewer first, add the rest while scrolling |
| 7 | Inbox categories view takes about 0.2 s | One heavy query | Remember the result until the Inbox changes |
| 6 | One database connection and lock for everything | Was not the main cause of the lag, so left alone | Separate read connections, only if measurement shows waiting |
| 5 | Links on sites blocked on this network | Shown as "needs VPN" | Turn the VPN on, press Try again |
| 4 | Some sites never give tags | No tags on the page, or the page refuses readers | None: the category is guessed from the title |
| 3 | The PIN hides the app, not the video folder | Files open from File Explorer | User's decision |
| 2 | `scratch` test `qa2` checks the old Review screen | Outdated | Rewrite for Home |
| 1 | Downloads at once is fixed at 3 | Asked for: a setting from 1 to 10 | Add to Settings |

## Fixed
- 28 Dec: Inbox Next / Previous, late match %, slow edits.
- 21 Dec: xHamster tags missing, match % missing after a restart.
- 20 Dec: downloads stuck, downloads slow.
