# TurboViewer: project brief

The long-lived "why and what": goals, who it is for, rules the app must keep, architecture, roadmap with done-criteria. `CLAUDE.md` is the running log; this file changes rarely.

## Privacy
TurboViewer has no server, no account, no analytics and no tracking. Everything stays on the device: watches, backups and settings. The only network traffic is the web page the user is already on, plus: the update check (one anonymous GET of this project's GitHub releases, switchable off); thumbnails from YouTube's image servers (on by default since round 10b, at the owner's request; switchable off); in the extension, one request for youtube.com's Home page when the user opens TurboViewer's Home (the app's Home is the YouTube view the user already uses); and, only if the user turns each on, channel pictures from YouTube's image servers, the diagnostics report (sent to the owner's own private repository with their token) and the fetch of the diagnostics recipe (a public file in this repository). LAN sync talks only to the user's other device on the same network. A copy of the history may also be kept in a file outside the browser by the helper (`~/.local/share/turboviewer/history`, readable only by the user). This repository is public and must never contain details of any person who uses the app, including the owner's account details, watch history or Takeout files (see `CLAUDE.md`).

## Goal and user
One person who wants their YouTube history and stats **on their own device**, seen clearly (stats.fm / TurboMusic style, with interesting insights), preserved and backed up, so that Google's copy matters less and leaving the platform one day means only wiping the Google account. They keep a Google account and keep watching on youtube.com; the app does not replace the site and does not block ads (uBlock Origin or Brave Shields do that).

## Feature inventory
Recording of real watch time by a content script; stats (top channels and videos, calendar, heatmaps, streaks, sessions, on this day, ranges and filters); insights; Takeout JSON import with every file listed and assignable to a profile; encrypted or plain backup, merge-on-restore, a safety copy outside the browser; LAN sync (typed, discovered, or by QR); per-device names; Android app with ad blocking, PiP, caption/quality/theme control for YouTube; opt-in diagnostics.

## Rules that must not be broken
1. **Nothing leaves the device unasked.** No analytics, no remote fonts, no CDN scripts. The only requests are the ones listed under Privacy above, each opt-in or switchable off. Thumbnails and channel pictures (loaded from YouTube) are opt-in settings, off by default. A diagnostics report never contains a title, channel, id, search, account or date.
2. **The history is an append-only log of watches with stable ids**, merged by union. Never store derived numbers as truth; everything on the stats page is computed from the log.
3. **Never present an estimate as a measurement.** Takeout watches have no duration (`exact: false`); time-based stats and insights use only exact watches and say so.
4. **Ads and paused time are not watch time.**
5. **The extension never changes the YouTube page** and never reads anything but what is needed (video id, title, channel, player state).
6. **Backups must round-trip and merge idempotently**; a backup from a newer format is refused, not guessed at.
7. Engine rules: versions `vYYYY.M.N`, lowercase asset names, one logo family (regenerate, never hand-edit), `docs/guides` vs `docs/development`.

## Architecture
See `docs/development/ARCHITECTURE.md`.

## Roadmap (with done-criteria)
Status at 2026-12-12 (see CLAUDE.md "START HERE" for the live list). Done = built and tested in the sandbox; **nothing marked done has been confirmed on real YouTube or a real phone except what the owner reported working.**
1. **First real run on youtube.com.** Done when a watched video appears in History with the right title, channel, watched time and Shorts are tagged. The recorder reads YouTube's player data (`meta.js`); the owner has run the Android app and sent reports (the recorder works; selectors for channel pictures do not).
2. ~~Firefox and Firefox for Android~~ Dropped (owner, 2026-12-14: Chromium browsers and the Android app only).
3. **Device sync.** Built (typed address + code, UDP discovery and a QR shown on the computer, all sealed with the code); not tested on a real network. Encrypted backup file is the fallback.
4. **Android app.** Built and in use by the owner: WebView + ad blocking + recorder + stats. Dock: Home, Shorts, You, Stats, Settings. In progress: PiP and Shorts behaviour, native settings.
5. **Own client UI** (round 8 direction): our local web UI in the engine style, YouTube behind it for auth, playback and data; see `docs/native-plan.md`. Round 10: own Home started behind a Settings switch, built from synthetic shapes; waiting for a recipe v2 report and the owner's test.
6. **More Takeout**: subscriptions.csv, search history, comments and likes as extra insights. Not started.
7. **A store listing** (Chrome Web Store) so updates are automatic. Not started.
8. **Twitch** as a second platform: `docs/twitch-plan.md`, decisions pending.
9. **Notifications** (owner, 2026-12-13): an in-app notifications menu for YouTube (our own list of what YouTube's bell shows, read from the signed-in page like Home), and ideally a mobile notification daemon for YouTube and Twitch (the Android app checks in the background and posts Android notifications for new uploads and channels going live). Done when the menu lists YouTube's notifications in the engine style and, on Android, a new upload or a live channel the person follows shows as a system notification without the app open. Not started; after the Twitch first phase. Open questions: how often the phone may check (battery, Android's background limits), and whether Twitch live alerts need the person's login (followed channels) or a list kept in the app.
10. **YouTube's own page filtered down to a data source** (owner, 2026-12-13): like Pi-hole filtering, but for youtube.com and m.youtube.com. The YouTube page behind our screens should load as little as possible: its styles, pictures and any script it does not need for sign-in, playback and the data we read are blocked, so the page loads faster, and if it ever shows through it is plain, unstyled and as unusable as possible. Everything the person sees comes from TurboViewer's own screens. Done when the page behind our screens loads without YouTube's styles and its unneeded requests are blocked (measured: request count and load time before and after, in a diagnostics report), with playback, sign-in, Home data, comments and likes still working. Not started. Open questions: which of YouTube's scripts playback and the signed calls need (to be found by blocking one group at a time and reading the report), and whether the Android app's filter-list ad blocker and the extension's declarativeNetRequest rules can carry the same list.
11. **Every main YouTube page as our own, plus YouTube's newer buttons** (owner, 2026-12-13): channel pages, search results, playlists, Subscriptions, History and the rest of You drawn by TurboViewer instead of YouTube's page; the "Ask" (Gemini) button and the Hype button on the watch screen, calling YouTube's own endpoints for the signed-in person. Done when no main page shows YouTube's own layout and both buttons work where YouTube offers them. Not started.

## Glossary
- **Watch**: one continuous stay on one video, from start to leaving, ending, or switching video.
- **Exact / estimated watch**: measured by the extension / imported from Takeout (time unknown).
- **Completion**: how much of the video was reached (exact watches with a known length only).
- **Session**: watches with less than 30 minutes of nothing playing between them.
- **Profile** (stored as `Watch.account`): a label the user chooses for the Google account a watch or imported file belongs to; never read from Google.
- **Safety copy**: the history also written to a file outside the browser by the helper.
- **Recipe**: the data file that says what the diagnostics report measures (`diagnostics/recipe.json`).
- **Insight**: a sentence-sized finding with a headline number, shown only when there is enough data.
