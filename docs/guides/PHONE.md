# TurboViewer on your phone

**Chrome and Brave on Android cannot run extensions** (Brave is working on it, but today it is an experimental flag in Nightly builds with no way to manage them). So on Android TurboViewer is its own app. Every screen in it is TurboViewer's own; YouTube's pages load out of sight for playback, sign-in and the lists. It needs **Android 10 or newer**.

## Install
1. On the phone, open the [latest release](https://github.com/TurboNZL/turboviewer/releases/latest) and download `turboviewer-<version>-android.apk`.
2. Open the file. Android asks to allow installs from your browser or file manager: allow it, then install.
3. Open **TurboViewer**. The bar has **Home**, **Shorts**, **You**, **Stats** and **Settings**.

**Coming from a version before 2026.12.127** (the web app): it installs over the old one and takes your history, profiles, linked devices and look along. Make a backup first (Data, Export backup). Going back to an older version means uninstalling, which deletes the history on the phone, so keep that backup.

## Using it
- **Home** is your YouTube recommendations. **Shorts** keeps its place when you go elsewhere and come back.
- **Watching:** pull the video down and the whole page folds into the corner player under your finger; let go early and it goes back. Drag the corner player to any corner, tap it to come back. Pull up, or turn the phone, for full screen. Everything else stays upright.
- **Shorts:** the next and the previous Short come along under your finger. Tap to pause, double tap to like; speed, quality and captions are under the gear.
- **Twitch** has its own app entry (Settings, Icons on the home screen) with its own bar: Live, Twitch and Settings.
- Every video you watch is recorded on the phone: real watch time, not counting pauses.
- **You** has your YouTube lists, notifications and accounts. **Stats** has Overview, Top, When, Insights and History.
- **Settings** has Appearance, YouTube (pictures, captions, player, ad blocking), Data (Takeout import, your files, backup), Devices and updates.
- **Profiles** are labels you choose. Nothing is read from your Google account.
- **Picture in picture:** leave the app while a video plays and it keeps going in a small window.

## Updates
The app looks at this project's GitHub releases (one anonymous request every 12 hours, switchable off). **Download and install** hands the new version to Android's installer, which asks you to confirm. Every version is signed with the same key, which is what lets it install over the old one.

## Moving history between phone and computer
**Pairing (same Wi-Fi, nothing goes through the internet).** On the phone: Settings, Devices, *Pair a device*. *Scan the code on a computer* reads the code the computer shows under Data; *Show a code here* does it the other way round; *Look for devices* and typing an address work too. Once paired they keep each other up to date. Showing a code on the computer needs the TurboViewer helper there (see the README; not on Windows yet). Guest or "client isolation" Wi-Fi networks block this.

**Backup file.** **Data → Export backup** on one device and **Restore** on the other merges them without duplicates, as often as you like. The app's Export asks where to save the file.

## Things to know
- **Google may refuse to sign in inside an app.** If it does you can still use YouTube signed out; recording and stats do not need an account.
- Ad blocking is only as good as the filter lists and YouTube's cooperation. Ads that slip through are not counted as watch time.
- The feedback toolbar and its recordings are not in this app yet.
