# TurboViewer

<img src="extension/icons/icon-128.png" alt="TurboViewer logo" align="right" width="96">

Your YouTube history and stats, kept on your own device. TurboViewer records what you really watch, shows stats and insights about it,
imports your Google Takeout history, and backs everything up to a file you control. No account, no server, no analytics.

It is a browser extension on a computer and an Android app on a phone (the app also blocks ads). Both wear the same themes from the
[TurboNZL engine](https://github.com/TurboNZL/turboengine) and can sync over your local network.

## Install

**Computer, one command** (asks which browser and profile; run it again to update):

```sh
# Linux (Arch, Debian/Ubuntu, Fedora…)
curl -fsSL https://raw.githubusercontent.com/TurboNZL/turboviewer/main/install.sh | bash
```
```powershell
# Windows (PowerShell)
irm https://raw.githubusercontent.com/TurboNZL/turboviewer/main/install.ps1 | iex
```

Brave, Chromium, Helium, Vivaldi, Edge and Opera get a launcher that starts your chosen profile with TurboViewer loaded. Google Chrome (137+)
ignores that flag, so it needs one *Load unpacked*.

**By hand:** download `turboviewer-<version>-extension.zip` from the [latest release](https://github.com/turbonzl/turboviewer/releases/latest),
unzip it, open `chrome://extensions` (or `brave://extensions`), turn on Developer mode, *Load unpacked*, pick the folder.
Firefox: the signed `.xpi` from the same page.

**Android:** download `turboviewer-<version>-android.apk` from the latest release and open it ([`docs/guides/PHONE.md`](docs/guides/PHONE.md)).

## What it does
- **Real watch time**: time actually playing (not paused, not an ad), how far you got, Short or live, which device.
- **Stats and insights**: top channels and videos, calendar, heatmaps, streaks, sessions, what you finish or drop. An insight appears only when there is enough history to say something honest.
- **Takeout import and backups**: your past (counted in watches, since Google's file has no durations), de-duplicated; encrypted backups that merge without duplicating. Each imported file can be given a profile, hidden or removed.
- **Your own client**: Home, Shorts, You, Stats and Settings are TurboViewer's own screens in your theme; the Android app also has its own video and Shorts screens and a corner player.
- **Update now**: the one-time install keeps a small helper outside the browser; *Update now* in the extension's settings downloads, checks and installs the latest release. A check is one anonymous request to GitHub every 12 hours (switchable off).
- **Safety copy and sync**: a copy of your history outside the browser, and phone-to-computer sync over the local network.
- **Private**: it contacts GitHub only for update checks and YouTube only for what you open there.

## Build and test
```sh
scripts/sandbox-install.sh   # in the cloud sandbox (plain `pnpm install` elsewhere)
pnpm typecheck && pnpm test
pnpm build                   # dist/extension (add --zip for the release zip)
pnpm e2e                     # needs Playwright's Chromium; loads the built extension
scripts/android-check.sh     # Android Java compile and JVM tests, no SDK needed
```
Every push to `main` is checked and released as `vYYYY.M.N` (`.github/workflows/build.yml`).

Read [`CLAUDE.md`](CLAUDE.md) first if you are continuing the work, then [`docs/development/ARCHITECTURE.md`](docs/development/ARCHITECTURE.md).

## License
PolyForm Noncommercial 1.0.0, see [`LICENSE`](LICENSE).
