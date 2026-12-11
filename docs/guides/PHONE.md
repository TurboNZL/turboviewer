# TurboViewer on your phone

**Chrome and Brave on Android cannot run extensions** (Brave is working on it, but today it is an experimental flag in Nightly builds with no way to manage them). So on Android TurboViewer is its own app: YouTube in a WebView with ad blocking, the same recorder the extension uses, and the same stats page one tap away. It keeps your Google account: you sign in to YouTube as usual.

## Install
1. On the phone, open the [latest release](https://github.com/TurboNZL/turboviewer/releases/latest) and download `turboviewer-<version>-android.apk`.
2. Open the file. Android asks to allow installs from your browser or file manager: allow it, then install.
3. Open **TurboViewer**. The one bottom bar has **Home**, **Shorts**, **Subs**, **You** (YouTube's own pages, with YouTube's own bar hidden), **PiP** (only while a video plays) and **Stats**.

## Using it
- **Home / Shorts / Subs / You** drive the mobile YouTube site without a second bar. Tapping the current one again scrolls to the top. Sign in the way you normally would. Links to YouTube videos from other apps open here (choose TurboViewer when Android asks).
- Every video you watch is recorded on the phone: real watch time, not counting pauses. It shows up in **Stats** within seconds.
- **Stats** is the extension's page: Overview, Top, Activity, Insights, History, Data, This App. Tap a video in History to open it in the Videos tab.
- **Data** has the Takeout import (pick `watch-history.json`), the imported files (each one can be hidden, removed or assigned to an account), accounts, backup and restore.
- **This App** has updates, ad blocking, picture in picture, caption styling, an optional YouTube page theme, the look picker, the device name and the diagnostics switch.
- **Accounts** are labels you choose ("Main", "Work"): new watches get the *Recording as* label, imported files get the *Files you import are assigned to* label, and the Accounts filter on the stats tabs shows one at a time. Nothing is read from your Google account.
- **Picture in picture:** leave the app while a video plays and it keeps going in a small window with a play/pause button (or tap PiP). Switchable in This App.
- **Captions:** size, font, colours, background and edge for YouTube's own captions (turn them on with CC in the player).
- **Diagnostics (opt in):** *This App → Diagnostics* can send one report to a private repository so the app can be fixed from real-device data. You enter a repository and a fine-grained token (Contents: read and write on that one repository) that stays on the phone, and you can look at the exact report first: counts, versions, timings and the shape of links and page parts, never a video, channel or search.
- **Ad blocking** (This App) uses the uBlock Origin and EasyList filter lists, downloaded by the app and refreshed every few days, plus removing the ad data from YouTube's player. Switch it off there (the page reloads).

## Updates
The app checks this project's GitHub releases (This App → Updates; one anonymous request every 12 hours, switchable off). When a newer version exists, **Download and install** downloads the APK and hands it to Android's installer, which asks you to confirm. The APK is always signed with the same key, which is what lets it install over the old one.

## Moving history between phone and computer
Each device keeps its own history. **Data → Export backup** on one and **Restore** on the other merges them without duplicates, as often as you like. The app's Export asks where to save the file. (Direct device-to-device sync is on the roadmap.)

## Things to know
- **Google may refuse to sign in inside an app.** The app presents itself as the browser it is (it removes the markers Google looks for), which usually works, but Google can change that. If sign-in is refused you can still use YouTube signed out; recording and stats do not need an account.
- **No background playback.** The video stops when you leave the app (that is YouTube's rule for the site without Premium).
- Ad blocking is only as good as the lists and YouTube's cooperation. Ads that slip through are not counted as watch time (the recorder ignores them).

## Not verified yet
The Android app has **not been run on a phone yet**. GitHub's build compiles it with Gradle, runs its unit tests and produces the signed APK, and the web half runs in Chromium against faked app bridges, but nothing has been tried on a real device. In particular unproven: Google sign-in (popups and `intent://` links are now handled in the app, which is what the report of a stray browser window was about), the single dock and hiding YouTube's bar, picture in picture, caption styling and the page theme (YouTube's colour variables change), startup speed, the diagnostics upload, the mobile-site selectors for title and channel (the recorder falls back to the player's media info), full-screen video, the file chooser and save dialog, and the installer hand-off.

## Firefox for Android (the browser route)
If you use Firefox, the extension itself works there: install the signed `turboviewer-<version>-firefox.xpi` from the release (Firefox menu → Settings → About Firefox → tap the logo five times → Install extension from file). It needs one-time signing keys, see below. This is optional; the app does not need Firefox.

### Setting up signing (once, by the repository owner)
1. Sign in at addons.mozilla.org, open the Developer Hub → **Manage API Keys**, and create credentials.
2. In the GitHub repository → Settings → Secrets and variables → Actions, add `AMO_JWT_ISSUER` and `AMO_JWT_SECRET`.
3. Push to `main` as usual. The release job signs the build on the unlisted channel and attaches `turboviewer-<version>-firefox.xpi` and `updates.json` (Firefox updates itself from it).
