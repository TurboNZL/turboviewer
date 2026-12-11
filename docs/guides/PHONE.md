# TurboViewer on your phone (Firefox for Android)

Chrome on Android cannot run extensions. **Firefox for Android can**, so that is the phone route: the same extension, the same stats page, the same backup file.
(A native Android wrapper is on the roadmap in `PROJECT_BRIEF.md`; it is only needed if this route is not good enough.)

## What you need
- **Firefox for Android** (the normal release works with extensions; Mozilla supports Manifest V3 extensions on Android from version 128).
- A **signed** TurboViewer file. Firefox only installs signed extensions. The release has `turboviewer-<version>-firefox.xpi` once the project's signing keys are set up (see "Setting up signing" below). Unsigned `-firefox.zip` files are for desktop testing only (Firefox desktop: `about:debugging` → Load Temporary Add-on).

## Install
1. In Firefox on the phone, open the [latest release](https://github.com/TurboNZL/turboviewer/releases/latest) and download `turboviewer-<version>-firefox.xpi` (or download it any way and save it on the phone).
2. Firefox menu → **Settings** → scroll to **About Firefox** → tap the Firefox logo five times (this unlocks the hidden developer options).
3. Back in Settings choose **Install extension from file**, pick the `.xpi`, and **Add**.
4. If recording does not start, open the extension's page in **Add-ons** → TurboViewer → **Permissions** and allow access to youtube.com (Firefox may ask for site access separately).

Open the stats page from the Firefox menu → **Extensions** → TurboViewer. Typing `turboviewer.com` also opens it.

## Updates
The signed file includes an update feed, so Firefox checks for new releases by itself about once a day. To update right now: Add-ons → TurboViewer → ⋯ → Check for updates.

## Using the same history on phone and computer
Each device keeps its own history. Move history between them with **Data → Export backup** on one and **Restore** on the other: restoring merges and never duplicates, so you can do it as often as you like. (Direct device-to-device sync is on the roadmap.)

## Setting up signing (once, by the repository owner)
1. Sign in at addons.mozilla.org, open the Developer Hub → **Manage API Keys**, and create credentials.
2. In the GitHub repository → Settings → Secrets and variables → Actions, add `AMO_JWT_ISSUER` (the JWT issuer) and `AMO_JWT_SECRET`.
3. Push to `main` as usual. The release job signs the build on the **unlisted** channel (no public listing, automated checks only) and attaches `turboviewer-<version>-firefox.xpi` and `updates.json`.

## Not verified yet
Nothing in this file has been run on a real phone: the Firefox build passes Mozilla's linter and the same code runs in Chromium tests, but the install steps, the update feed, how the mobile YouTube site (m.youtube.com) exposes the title and channel, and the background script on Android are untested. If the title or channel is missing in History on the phone, that is the first place to look (`readMeta` in `src/extension/content.ts`).
