# TurboViewer: project brief

The long-lived "why and what": goals, who it is for, rules the app must keep, architecture, roadmap with done-criteria. `CLAUDE.md` is the running log; this file changes rarely.

## Privacy
TurboViewer has no server, no account, no analytics and no tracking. Everything stays in the browser: watches, backups and settings. The only network traffic is the web page the user is already on, plus (only if the user turns it on) thumbnails from YouTube's image server. This repository is public and must never contain details of any person who uses the app, including the owner's account details, watch history or Takeout files (see `CLAUDE.md`).

## Goal and user
One person who wants their YouTube history and stats **on their own device**, seen clearly (stats.fm / TurboMusic style, with interesting insights), preserved and backed up, so that Google's copy matters less and leaving the platform one day means only wiping the Google account. They keep a Google account and keep watching on youtube.com; the app does not replace the site and does not block ads (uBlock Origin or Brave Shields do that).

## Feature inventory
Recording of real watch time by a content script; stats (top channels and videos, calendar, heatmaps, streaks, sessions, on this day, ranges and filters); insights; Takeout JSON import; encrypted or plain backup, merge-on-restore; per-device names.

## Rules that must not be broken
1. **Nothing leaves the browser.** No analytics, no remote fonts, no CDN scripts, no network permissions in the manifest. Thumbnails (loaded from YouTube) are an opt-in setting, off by default.
2. **The history is an append-only log of watches with stable ids**, merged by union. Never store derived numbers as truth; everything on the stats page is computed from the log.
3. **Never present an estimate as a measurement.** Takeout watches have no duration (`exact: false`); time-based stats and insights use only exact watches and say so.
4. **Ads and paused time are not watch time.**
5. **The extension never changes the YouTube page** and never reads anything but what is needed (video id, title, channel, player state).
6. **Backups must round-trip and merge idempotently**; a backup from a newer format is refused, not guessed at.
7. Engine rules: versions `vYYYY.M.N`, lowercase asset names, one logo family (regenerate, never hand-edit), `docs/guides` vs `docs/development`.

## Architecture
See `docs/development/ARCHITECTURE.md`.

## Roadmap (with done-criteria)
1. **First real run on youtube.com.** Done when, on real YouTube in Chrome/Brave, a watched video appears in History with the right title, channel, watched time (excluding an ad and a pause), and Shorts are tagged. Likely fixes: selectors in `content.ts` `readMeta`, ad detection.
2. **Firefox and Firefox for Android.** Done when the same build loads and records in Firefox (desktop and Android), including the background script (`scripts` vs `service_worker`).
3. **Device sync.** Done when two devices on one network, paired by a code or QR with no server, converge to the same history (WebRTC data channel, union merge), and the encrypted backup stays the fallback. Test on a real LAN: browsers hide local addresses behind mDNS names, which some networks block.
4. **Android wrapper** (only if Firefox Android is not good enough): TurboBox's WebView and `AdBlock`/`FilterEngine`, the same content script, the stats page inside the app.
5. **More Takeout**: subscriptions.csv (subscribed but never watched), search history, comments and likes as extra insights; video metadata (length, category) fetched only on request.
6. **A store listing** (Chrome Web Store, Firefox Add-ons) so updates are automatic.

## Glossary
- **Watch**: one continuous stay on one video, from start to leaving, ending, or switching video.
- **Exact / estimated watch**: measured by the extension / imported from Takeout (time unknown).
- **Completion**: how much of the video was reached (exact watches with a known length only).
- **Session**: watches with less than 30 minutes of nothing playing between them.
- **Insight**: a sentence-sized finding with a headline number, shown only when there is enough data.
