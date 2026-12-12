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
- **Your history**: what was recorded and every imported file, listed by name; each can be assigned to a profile (a label you choose), hidden or removed; the stats can be filtered by profile. A ★ marks stats only TurboViewer can show.
- **Android app**: ad blocking, picture in picture, video quality, caption and page theming, native Settings, and a You screen; opt-in diagnostics with an updatable list of measurements.
- **Safety copy and sync**: with the helper installed, a copy of the history is kept outside the browser; the phone and computer sync over the local network (found automatically, or by QR code).
- **Update now, no save boxes (Linux: Brave, Chrome, Chromium, Edge)**: run the one-time install command (below) and the extension lives in `~/.local/share/turboviewer/extension` like a normal program; the *Update now* button asks a small helper outside the browser to download, check and install the release, then the extension reloads.
- **Update checks**: one anonymous request to this project's GitHub releases every 12 hours (switchable off) puts an arrow on the toolbar button. Installing is always your press of *Update now*; Firefox updates a signed install on its own.
- **`turboviewer.com`** typed in the address bar opens the stats page (the browser redirects it; the site is never contacted).
- **Themes** from the TurboNZL engine (Liquid Glass and friends), built in; nothing downloaded.
- **Private by construction**: it contacts GitHub only for update checks (off switch) and YouTube only for what you open there (thumbnails, which can be switched off, and youtube.com's Home when you open TurboViewer's Home), and has no analytics.

## Install
**Android:** download `turboviewer-<version>-android.apk` from the [latest release](https://github.com/turbonzl/turboviewer/releases/latest) and open it (see [`docs/guides/PHONE.md`](docs/guides/PHONE.md)).

**Computer, one command** (asks which browser and profile):
- Linux (Arch, Debian/Ubuntu, Fedora...): `curl -fsSL https://raw.githubusercontent.com/TurboNZL/turboviewer/main/install.sh | bash`
- Windows (PowerShell): `irm https://raw.githubusercontent.com/TurboNZL/turboviewer/main/install.ps1 | iex`

Brave, Chromium, Vivaldi, Edge and Opera get a "with TurboViewer" launcher that starts the chosen profile with the extension loaded. Google Chrome needs one "Load unpacked" (Chrome 137+ ignores `--load-extension`, and only Chrome Web Store extensions can be installed silently). Run the command again to update or add a profile.

**Computer, by hand:**
Download `turboviewer-<version>-extension.zip` from the [latest release](https://github.com/turbonzl/turboviewer/releases/latest), unzip it, then:
- **Chrome / Brave / Edge:** open `chrome://extensions` (or `brave://extensions`), turn on Developer mode, **Load unpacked**, pick the unzipped folder.
- **Firefox desktop and Android:** install the signed `turboviewer-<version>-firefox.xpi` from the release (see [`docs/guides/PHONE.md`](docs/guides/PHONE.md)); for testing, `about:debugging#/runtime/this-firefox` → Load Temporary Add-on.

Click the toolbar button to open the stats page. See [`docs/guides/GETTING_STARTED.md`](docs/guides/GETTING_STARTED.md).

## Status
Written and tested in a sandbox without access to real YouTube. The recording logic, the Takeout and backup code and the stats are unit
tested, and the built extension is run end to end in a real Chromium against a faked YouTube page (a real video plays, the watch is
recorded, the stats page shows it). **Not yet verified:** the page-reading selectors against the real YouTube site (title, channel,
ad detection; `mediaSession` is the fallback), Firefox and Firefox for Android, Brave. The Android app (`android/`) is built, unit-tested and signed by CI, but has never run on a phone. Firefox for Android is possible too (signed .xpi) but untested. LAN sync and the safety copy are built but untested on real networks and devices.

## Build and test
```
scripts/sandbox-install.sh   # in the cloud sandbox (plain `pnpm install` elsewhere)
pnpm test          # unit tests (core: tracker, Takeout, stats, insights, backup)
pnpm typecheck
pnpm build         # dist/extension  (add --zip for the release zip)
pnpm e2e           # needs Playwright's Chromium and ffmpeg; loads the built extension (see test/e2e.mjs)
node --experimental-strip-types test/e2e-android.mjs   # the Android app's web half with its two bridges faked
scripts/android-check.sh      # Android Java compile + JVM tests, no SDK needed
# Android (CI): node scripts/build.mjs, then ./gradlew -p android :app:testDebugUnitTest :app:assembleRelease (JDK 17, Android SDK)
```

## Releases
Every push to `main` is checked and released as `vYYYY.M.N` (`.github/workflows/build.yml`).

## Engine
Built on [TurboNZL/turboengine](https://github.com/TurboNZL/turboengine) (`.turboengine.json` says which commit and modules, and why most do not apply).

## License
PolyForm Noncommercial 1.0.0, see `LICENSE`.

## Install on Linux (Brave, Chrome, Chromium, Edge)

```sh
cd "$(mktemp -d)" && curl -fsSLO https://github.com/TurboNZL/turboviewer/releases/download/vVERSION/turboviewer-VERSION-extension.zip && unzip -q turboviewer-*-extension.zip && bash native/install.sh
```

Replace VERSION with the latest release (the extension's *This extension* tab shows the exact command). Then in `brave://extensions` turn on Developer mode, *Load unpacked*, and pick `~/.local/share/turboviewer/extension` (Ctrl+H shows hidden folders). The manifest pins a key, so the extension ID is the same on every computer and in every folder. Moving from an older copy (for example `Downloads/TurboViewer`): export a backup in its Data tab first, load the new folder, restore the backup there, remove the old copy. `bash ~/.local/share/turboviewer/extension/native/uninstall.sh` removes the helper (`--all` also removes the folder). Python 3 is needed (Kubuntu has it). Flatpak or Snap browsers cannot start the helper.

## For the next developer (or the next chat)
Read `CLAUDE.md` first ("START HERE": state, how to run and verify, unresolved feedback, next steps), then `docs/development/ARCHITECTURE.md`.
