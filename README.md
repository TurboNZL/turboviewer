# TurboViewer

<img src="extension/icons/icon-128.png" alt="TurboViewer logo" align="right" width="96">

Your YouTube history and stats, kept on your own device. A browser extension that records what you watch, shows you stats and
insights about it, imports your old Google Takeout history, and backs it all up to a file you control.

On a computer it is a browser extension; on Android it is a small app (Chrome and Brave on Android cannot run extensions). The extension does not block ads (use uBlock Origin or Brave Shields); the Android app does, with the same filter lists. It does not need an account, a server, or a network:
nothing it records ever leaves your browser. The point is that your watch history becomes yours, so Google's copy of it matters less,
and if you ever leave, your history comes with you.

## Features
- **Records real watch time**, not just "opened": the time the video was really playing (not paused, not an ad), how far you got, whether it was a Short or live, and which device.
- **Stats** in the style of TurboMusic's: top channels and videos, a year-calendar, hour and weekday heatmaps, streaks, sessions, "on this day", range and filter controls.
- **Insights**: how much of a video you usually finish, which channels you always finish and which you drop, quick exits, rewatches, Shorts share, longest binge, discovery month, channels you drifted from, peak hour, and more. An insight only appears when there is enough history to say something honest.
- **Takeout import** (`watch-history.json`): your past, with no durations (so it counts in watches, not in time), de-duplicated against what the extension recorded.
- **Backup and restore**: one file, optionally encrypted (AES-GCM, key from a passphrase). Restoring merges and never duplicates, so the same file, or one from another device, can be imported any number of times.
- **Accounts and files**: every imported file stays its own group (hide, remove) and can be assigned to an account label you choose; the stats can be filtered by account.
- **This App** tab: updates, ad blocking, picture in picture, caption styling, an optional page theme and opt-in diagnostics (Android app).
- **Updates itself (Brave and other browsers without the folder picker)**: load the extension once from `Downloads/TurboViewer`, switch on *Install updates automatically* in This extension, and every release replaces its own files and reloads.
- **Updates itself**: checks this project's GitHub releases (one anonymous request every 12 hours, switchable off) and, in Chrome-family browsers, installs the update into the folder you loaded it from; Firefox updates a signed install on its own.
- **`turboviewer.com`** typed in the address bar opens the stats page (the browser redirects it; the site is never contacted).
- **Themes** from the TurboNZL engine (Liquid Glass and friends), built in; nothing downloaded.
- **Private by construction**: it only contacts GitHub for update checks (off switch), has no analytics, and thumbnails are off by default (they would be fetched from YouTube).

## Install
**Android:** download `turboviewer-<version>-android.apk` from the [latest release](https://github.com/turbonzl/turboviewer/releases/latest) and open it (see [`docs/guides/PHONE.md`](docs/guides/PHONE.md)).

**Computer:**
Download `turboviewer-<version>-extension.zip` from the [latest release](https://github.com/turbonzl/turboviewer/releases/latest), unzip it, then:
- **Chrome / Brave / Edge:** open `chrome://extensions` (or `brave://extensions`), turn on Developer mode, **Load unpacked**, pick the unzipped folder.
- **Firefox desktop and Android:** install the signed `turboviewer-<version>-firefox.xpi` from the release (see [`docs/guides/PHONE.md`](docs/guides/PHONE.md)); for testing, `about:debugging#/runtime/this-firefox` → Load Temporary Add-on.

Click the toolbar button to open the stats page. See [`docs/guides/GETTING_STARTED.md`](docs/guides/GETTING_STARTED.md).

## Status
Written and tested in a sandbox without access to real YouTube. The recording logic, the Takeout and backup code and the stats are unit
tested, and the built extension is run end to end in a real Chromium against a faked YouTube page (a real video plays, the watch is
recorded, the stats page shows it). **Not yet verified:** the page-reading selectors against the real YouTube site (title, channel,
ad detection; `mediaSession` is the fallback), Firefox and Firefox for Android, Brave. The Android app (`android/`) is built, unit-tested and signed by CI, but has never run on a phone. Firefox for Android is possible too (signed .xpi) but untested. Not built yet: device-to-device sync.

## Build and test
```
pnpm install
pnpm test          # unit tests (core: tracker, Takeout, stats, insights, backup)
pnpm typecheck
pnpm build         # dist/extension  (add --zip for the release zip)
pnpm e2e           # needs Playwright's Chromium and ffmpeg; loads the built extension (see test/e2e.mjs)
node --experimental-strip-types test/e2e-android.mjs   # the Android app's web half with its two bridges faked
# Android: node scripts/build.mjs, then ./gradlew -p android :app:testDebugUnitTest :app:assembleRelease (JDK 17, Android SDK)
```

## Releases
Every push to `main` is checked and released as `vYYYY.M.N` (`.github/workflows/build.yml`).

## Engine
Built on [TurboNZL/turboengine](https://github.com/TurboNZL/turboengine) (`.turboengine.json` says which commit and modules, and why most do not apply).

## License
PolyForm Noncommercial 1.0.0, see `LICENSE`.
