# TurboViewer on your phone

**Chrome and Brave on Android cannot run extensions** (Brave is working on it, but today it is an experimental flag in Nightly builds with no way to manage them). So on Android TurboViewer is its own app: YouTube in a WebView with ad blocking, the same recorder the extension uses, and the same stats page one tap away. It keeps your Google account: you sign in to YouTube as usual.

## Install
1. On the phone, open the [latest release](https://github.com/TurboNZL/turboviewer/releases/latest) and download `turboviewer-<version>-android.apk`.
2. Open the file. Android asks to allow installs from your browser or file manager: allow it, then install.
3. Open **TurboViewer**. The one bottom bar has **Home**, **Shorts** (YouTube's own pages, with YouTube's own bar hidden), **You**, **Stats** and **Settings** (the app's own screens).

## Using it
- **Home / Shorts** drive the mobile YouTube site without a second bar. Tapping the current one again scrolls to the top. Sign in the way you normally would. Links to YouTube videos from other apps open here (choose TurboViewer when Android asks).
- **You** is the app's own page: Subscriptions, History, Playlists, Watch later, Liked videos and YouTube's Library (each opens that YouTube page), today's numbers and the videos you watched recently (tap one to open it again).
- Every video you watch is recorded on the phone: real watch time, not counting pauses. It shows up in **Stats** within seconds.
- **Stats** is the extension's page: Overview, Top, Activity, Insights, History, Data. A ★ in a filter marks what only TurboViewer can show (measured watch time, profiles). Tap a video in History to open it.
- **Settings** is native: ad blocking, picture in picture, video quality (YouTube hides its own quality menu on the mobile site, so this asks the player for the quality you pick), caption size, and the opt-in thumbnails and channel pictures. Two buttons at the top open the web page for **Data** and for **Appearance, updates, diagnostics**.
- **Data** has the Takeout import (pick `watch-history.json`), **Your history** (what was recorded and every imported file by name, each with its own *profile*, Hide and Remove), backup and restore, the safety note, and sync.
- **Profiles** are labels you choose ("Main", "Work"). Pick one in the dropdown on each file; new watches on the phone get the profile set under *Profiles and defaults*; the Profile filter on the stats tabs shows one at a time. Nothing is read from your Google account.
- **Picture in picture:** leave the app while a video plays and it keeps going in a small window with a play/pause button. Switchable in Settings.
- **Captions:** size in Settings; font, colours, background and edge under Appearance → YouTube → Captions (turn captions on with CC in the player).
- **Diagnostics (opt in):** *Settings → Appearance, updates, diagnostics → Diagnostics* can send one report to a private repository so the app can be fixed from real-device data. You enter a repository and a fine-grained token (Contents: read and write on that one repository) that stays on the phone, and you can look at the exact report first: counts, versions, timings and the shapes of YouTube's pages and data, never a video, channel, search or account. **Update what the report measures** fetches the current list of measurements (a public file in this project's repository), so new measurements need no new app.
- **Ad blocking** uses the uBlock Origin and EasyList filter lists, downloaded by the app and refreshed every few days, plus removing the ad data from YouTube's player. Switch it off in Settings (the page reloads).

## Updates
The app checks this project's GitHub releases (This App → Updates; one anonymous request every 12 hours, switchable off). When a newer version exists, **Download and install** downloads the APK and hands it to Android's installer, which asks you to confirm. The APK is always signed with the same key, which is what lets it install over the old one.

## Moving history between phone and computer
**Sync (same Wi-Fi, nothing goes through the internet).** Phone to computer: on the computer open Data → *Sync with your phone* → *Show a code for my phone* and point the phone's camera at the QR code; the phone offers to open TurboViewer, which syncs with nothing to type. Computer to phone: on the phone open Data → *Let a computer sync with this phone*; on the computer press *Find my phone* and type the code the phone shows (or type the address). Finding the phone and showing the QR need the TurboViewer helper installed on the computer (see the README); without it, type the address. Both devices end up with every watch from both. Guest or "client isolation" Wi-Fi networks block this.

**Backup file.** **Data → Export backup** on one device and **Restore** on the other merges them without duplicates, as often as you like. The app's Export asks where to save the file.

## Things to know
- **Google may refuse to sign in inside an app.** The app presents itself as the browser it is (it removes the markers Google looks for), which usually works, but Google can change that. If sign-in is refused you can still use YouTube signed out; recording and stats do not need an account.
- **No background playback.** The video stops when you leave the app (that is YouTube's rule for the site without Premium).
- Ad blocking is only as good as the lists and YouTube's cooperation. Ads that slip through are not counted as watch time (the recorder ignores them).

## Not verified yet
The owner has run the app, so recording, the stats and the update path work. GitHub's build compiles it with Gradle, runs its unit tests and produces the signed APK, and the web half runs in Chromium against faked app bridges. Still unproven on a real device, or known to misbehave (see `CLAUDE.md` "Unresolved owner feedback"): Shorts in picture in picture, channel pictures, the settings page's style picker, LAN pairing, video quality, and also: Google sign-in (popups and `intent://` links are now handled in the app, which is what the report of a stray browser window was about), the single dock and hiding YouTube's bar, picture in picture, caption styling and the page theme (YouTube's colour variables change), startup speed, the diagnostics upload, the mobile-site selectors for title and channel (the recorder falls back to the player's media info), full-screen video, the file chooser and save dialog, and the installer hand-off.

## Firefox for Android (the browser route)
If you use Firefox, the extension itself works there: install the signed `turboviewer-<version>-firefox.xpi` from the release (Firefox menu → Settings → About Firefox → tap the logo five times → Install extension from file). It needs one-time signing keys, see below. This is optional; the app does not need Firefox.

### Setting up signing (once, by the repository owner)
1. Sign in at addons.mozilla.org, open the Developer Hub → **Manage API Keys**, and create credentials.
2. In the GitHub repository → Settings → Secrets and variables → Actions, add `AMO_JWT_ISSUER` and `AMO_JWT_SECRET`.
3. Push to `main` as usual. The release job signs the build on the unlisted channel and attaches `turboviewer-<version>-firefox.xpi` and `updates.json` (Firefox updates itself from it).
