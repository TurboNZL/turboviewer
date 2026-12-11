# TurboViewer: project handoff

Read this first, then `PROJECT_BRIEF.md`. This file is the running state and decision log: update it whenever a decision or the state changes.

## Engine
This app is pinned to TurboNZL/turboengine (see `.turboengine.json`; the `notes` there say which modules apply and why most do not). The engine is a **reference, not a dependency**: its modules are working code copied into apps. Before building something that every app would want (release naming, logos, docs layout), look in the engine's `modules/` first and copy from it. If you improve a module here, say so in the session log so it can be ported back.

**Check for engine changes** at the start of a session: attach the engine read-only (`add_repo` `TurboNZL/turboengine`), run `node scripts/engine-diff.mjs <this app> --show`, and tell the user what is new or missing. Never overwrite a file the app changed on purpose.

## PRIVACY RULE
This repository is public. Never commit anything about the person who uses the app: no account names, e-mail addresses, watch history, Takeout files, backups or screenshots of real data. Tests and screenshots use only the synthetic generator `test/fixtures/synth.mjs`.

## User preferences (how to work with them)
- Don't waste their usage. Fact-check and double-check yourself; use web search for anything factual (store rules, browser API support, YouTube behaviour).
- They write casually; reply in normal capitalised prose.
- Put effort into verifying against real runs, not only unit tests: build the extension, load it in Chromium, drive it, look at screenshots. Say plainly what was not verified (real YouTube, Firefox, Brave are not reachable from the cloud sandbox).
- Ask for permission up front for what the session needs (push to `main`, no separate branch). **Granted for this repository (2026-12-10): push straight to `main`, no branches, no PRs.** Commit trailers as the harness gives them.
- They want interesting insights, as many stats as reasonable, and privacy over convenience (local-first, no server in v1; P2P over LAN preferred to any relay).

## Decisions made (don't re-ask)
| Topic | Decision |
|---|---|
| Shape | A WebExtension (Manifest V3) that records on youtube.com and shows stats on an extension page. No server in v1. |
| Why not DNS / "magic DNS" | DNS sees hostnames only; YouTube serves ads from the same hosts as video and DNS cannot read playback, so it can neither block ads nor feed stats. |
| Ads | Not our job: uBlock Origin / Brave Shields. The tracker only refuses to count ad time as watch time. |
| Phone | **The standalone Android app in `android/`** (owner uses Brave/Chrome on Android, which cannot run extensions; Brave's Android extension support is only an experimental Nightly flag as of 2026-12). WebView on m.youtube.com + TurboBox's filter-list ad blocking + the extension's recorder (`content-android.ts`, injected at document start, posts to `TVBridge`) + the stats page from assets (gets `TVNative`: SQLite store, file chooser, save dialog, JS dialogs, APK updater). Firefox for Android is the secondary route (extensions supported; MV3 from 128; install a signed .xpi from file, [Extension Workshop](https://extensionworkshop.com/documentation/publish/install-self-distributed/)). Needs AMO unlisted signing: secrets `AMO_JWT_ISSUER`/`AMO_JWT_SECRET`, then the release job signs `dist/firefox-selfhosted` and publishes the .xpi + `updates.json`. A TurboBox-style Android WebView wrapper only if this is not good enough. See docs/guides/PHONE.md. |
| Updates | Check: one anonymous GET of the latest GitHub release every 12 h and when the stats page opens (switchable off); badge arrow. **Install is manual only** (owner, 2026-12-11): the *Update now* button asks the updater helper (`extension/native/turboviewer-updater.py`, Python stdlib, native messaging host `com.turbonzl.turboviewer`), which fetches the release from GitHub itself, verifies it like `planUpdate`, writes it into `~/.local/share/turboviewer/extension` (manifest last) and updates its own copy; the extension then reloads. `native/install.sh` (in the release zip) copies the extension there and registers the host for Brave/Chrome/Chromium/Edge. The downloads-API route is gone (Brave's *Ask where to save each file* turned it into save boxes, and the owner keeps that setting). Folder picker stays as a Chrome fallback. Firefox updates itself from the signed feed. |
| turboviewer.com | `extension/rules.json` (declarativeNetRequest) redirects turboviewer.com and /top /activity /insights /history /data to the stats page. The domain is not ours; with the extension installed the browser never asks it. |
| Themes | Engine themes (`turbothemes`) bundled, no online updates (see `.turboengine.json` notes). **No app has its own palette** (owner, 2026-12-11): palettes are generic and unnamed. The app's theme is also YouTube's: the stats page reads the engine tokens (`readThemeTokens`), stores them in `look.theme`, and the page scripts recolour YouTube (`src/core/look.ts` `pageCss`) and the Android dock (`applyDockTheme`). |
| Imports | Grouped by file (`importId`, `src/core/imports.ts`): list, hide from stats, remove; same file = same id; overlapping files: the first import owns a duplicate watch. Backup format 2 carries them. |
| Sync | LAN sync (round 5): the phone app runs a tiny HTTP server (LanSync.java, port 8765, path /turboviewer-sync) for 10 minutes; the extension types the phone's address and a 12-character code, asks optional host permission for that address, GETs the phone's sealed backup, merges, then POSTs its own sealed backup back. Payloads use backup.ts seal/unseal with the code as the key. No QR: desktop Chrome on Linux has no barcode scanner and the phone would need a decoder library. Not yet tested on real devices. Encrypted backup file is the fallback. |
| Storage | The extension's IndexedDB (`src/extension/db.ts`). |
| Stats source | Adapted from TurboMusic `lib/listenStats.ts`/`statsFilter.ts` (pure, tested), for videos/channels. |
| Thumbnails | Off by default (loading them tells Google what you look at); opt-in under Data > Settings. |

## Repo layout
See `docs/development/ARCHITECTURE.md`.

## What exists and is tested
- **core + update** (28+ tests, `test/core.test.ts`, `test/update.test.ts`): tracker (pauses, ads, switching videos, replay after the end, late titles, never-played), Takeout parser (videos/shorts/live, ads and removed videos dropped, twin de-dup, idempotent), stats (exact vs estimated, streaks, series), insights (guarded, no NaN), filters, backup (round trip, newer-format refusal, idempotent merge, AES-GCM seal/unseal).
- **e2e** (`pnpm e2e`, `test/e2e.mjs`): the BUILT extension in real Chromium (persistent context, `--load-extension`), a faked youtube.com page with a real playing video (routed with `ctx.route`), SPA navigation by `history.pushState`, a pause that must not count, flush on `pagehide`; then the stats page: History shows both watches with plausible times, Takeout + backup import of the synthetic history, importing twice adds nothing, every tab renders without NaN, no horizontal overflow at 390 px. Screenshots go to `$SHOTS`.
- Run in the cloud sandbox: `pnpm install`, `pnpm build`, `node --experimental-strip-types --disable-warning=ExperimentalWarning test/e2e.mjs` (Playwright is at `/opt/node-tools/node_modules/playwright`, found by `createRequire`).

## Hard-won gotchas (don't relearn)
- **`instanceof HTMLVideoElement` fails in a content script's isolated world.** The tracker never saw any event until this became a `tagName === 'VIDEO'` check.
- **Events alone are not enough.** A script that attaches after playback started never sees `playing`; `content.ts` `sync()` reconciles with `video.paused/ended/readyState` every second and on every event.
- **The default 30 s minimum hides short watches**: tests that play for 6 s must select "Any length" first.
- **A leftover success notice matches `.notice.ok`**: wait for the specific text of the operation just started. Two imports at once overwrote each other's state; imports, restores and deletes now run through `serial()` in `stats.ts`.
- **SVG charts in a `viewBox` scale their text**: a chart drawn 640 wide and shown 330 wide has 5 px labels. Half-width charts use a 320 viewBox; the phone view still has small labels (known).
- `erasableSyntaxOnly` is on (Node strips types): no constructor parameter properties, no enums.
- Chromium for Playwright here is `chromium-1243`; `channel: 'chromium'` with `headless: true` is the new headless, which can load extensions. `gen-icons.mjs --png` needs `CHROMIUM=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome`.
- The sandbox blocks youtube.com (proxy 403); do not try to reach it, fake the page.

## Hard-won gotchas, round 2 (2026-12-11)
- **Watches used to appear only when they ended** (the page was closed or the video changed): the watch id now comes from the START, the content script sends a snapshot every 3 s, the background broadcasts on a BroadcastChannel, the stats page refreshes (and shows "Watching now").
- **The stock picker's selects are blank when the saved look is `auto`** (no such option): use explicit `system` + `liquid`.
- **enhanceSelects hides the real `<select>`**: tests must set `.value` and dispatch `change`, Playwright's selectOption waits for it to be visible.
- **OPFS stands in for the folder picker in tests** (`showDirectoryPicker` overridden with `navigator.storage.getDirectory()`); the real picker and a real unpacked-folder update are not tested.
- **pnpm records a GitHub dependency as an SSH address that CI cannot clone**: the lockfile entry was rewritten by hand to the codeload tarball form. CI is the first real install.
- **Chrome cannot update an unpacked extension by itself**; the in-place updater writes the new files and calls `runtime.reload()`. Firefox needs a signed build (`update_url` is only allowed in the self-hosted variant; AMO's validator rejects it in the normal one).
- web-ext lint on `dist/firefox`: 0 errors, 5 innerHTML warnings (all values escaped through `esc()`).

## Hard-won gotchas, round 3 (2026-12-11, Android app)
- **The Android half is two WebViews on purpose**: YouTube's gets `TVBridge.post` only (it can add a watch, not read history), the stats page (own assets, `https://appassets.androidplatform.net`) gets `TVNative`. They share nothing, so history is in native SQLite (`NativeStore`) and `db.ts` switches backend when `TVNative` exists. The app calls `window.__tvChanged()` on the stats page after a watch is stored.
- **A WebView draws no JS dialogs and has no file chooser or blob download unless the app does it**: `onJsConfirm/onJsPrompt/onJsAlert`, `onShowFileChooser` and `TVNative.saveText` exist for that. Without them every `confirm()` answers no.
- **Google refuses sign-in in embedded WebViews** by looking for `; wv)` in the user agent: `Policy.browserUserAgent` strips it (and `Version/x.y`). May still be refused; unverified.
- **Compile check without the SDK**: javac against `org.robolectric:android-all:14-robolectric-10818077` from Maven Central with androidx stubbed (WebViewAssetLoader, WebViewCompat, WebViewFeature, FileProvider, BuildConfig), then JUnit 4.13.2 + the real `org.json:json` for the pure tests. The Gradle build only runs on CI.
- `pnpm` GitHub dependencies must be rewritten to the codeload tarball in the lockfile (done, and CI installed it).

## Hard-won gotchas, round 4 (2026-12-11, native feel)
- **Titles and channels come from the page's player data, not the DOM.** `extension/meta.js` (MAIN world, inserted first) hooks `JSON.parse` and `Response.prototype.json`, reads `ytInitialPlayerResponse` and publishes `videoDetails` on `<html data-tv-videos>`; `readMeta` uses that before the DOM. The mobile DOM selectors were wrong ("Unknown channel", a Short's id as title); the e2e pages now carry NO metadata in markup.
- **A document-start script may run before `<head>` exists.** `native.js` appends its style through a MutationObserver fallback; the first version threw there and silently killed everything after it (found by e2e).
- **One dock:** `extension/native.js` hides `ytm-pivot-bar-renderer`, `__tvGo(path)` clicks YouTube's own (hidden) pivot link so navigation stays SPA, and the page tells the app its path through `TVBridge.nav`. Report is retried until the bridge exists.
- **Sign-in:** popups are followed in the app (`onCreateWindow` with a transient WebView, `Policy` routes), `intent://…#Intent;scheme=https` links are converted (`Policy.fromIntentUrl`), the decisions are logged by shape (`Policy.shape`: host and masked path, no query) for diagnostics. The cause of the stray browser window is unproven.
- **Accounts** are user labels on `Watch.account` (never read from Google); a file's label is on `ImportInfo.account`; filter value `NO_ACCOUNT` means unassigned. The recorder stamps the "Recording as" label (`__TV_ACCOUNT`, background `device` reply).
- **The This App tab** (called "This extension" in the browser) holds updates, app-only settings (`TVNative.adsBlocked/pipAuto/diagnostics`), diagnostics, appearance, device name and thumbnails. The Data tab is history only.
- **Diagnostics** (`src/core/diagnostics.ts`, copied helpers from the engine's feedback-toolbar module): opt in, token on the device, `turboviewer/<date-time>/diagnostics.md` in `TurboNZL/turbofeedback`; counts, versions, startup timings, link shapes and a DOM probe by tag name only; a "show exactly what would be sent" preview. Not run against real GitHub.
- **Startup:** the stats WebView loads lazily (when opened or 6 s after the YouTube view starts); the filter engine builds on a background thread and re-runs hiding when ready (`AdBlock.ready`). No real timing measured: the report's `timings` is how to measure it on a device.
- **PiP:** manifest `supportsPictureInPicture`, auto-enter on API 31+, `onUserLeaveHint` before, ratio clamped by `Policy.pipRatio`, play/pause RemoteAction by broadcast, `html.tv-pip` CSS makes the video fill the window. **Looks:** `native.js` `__tvLook` applies caption CSS (`.ytp-caption-segment`) and, optionally, overrides `--yt-spec-*` variables. None of these has run on a device.

- **Updates without a folder picker (Brave switches `showDirectoryPicker` off):** the `downloads` permission (Chromium build only) lets the extension overwrite files in `Downloads/TurboViewer` (`conflictAction: 'overwrite'`, manifest last, data: URLs so the service worker can do it), then `runtime.reload()`. It only works when the extension was loaded unpacked FROM that folder; `checkInstalled()` compares the version after reload and shows `updateProblem` if the files went elsewhere. "Install updates automatically" runs it from the 12-hourly alarm. Real browsers not tested (e2e fakes `chrome.downloads`). A Chrome Web Store listing would be the only truly zero-step route for Chromium.

## Hard-won gotchas, round 5 (2026-12-11)
- **One look for everything:** `look` = `{ captions, page: 'app'|'off', theme }`. `theme` is the engine's tokens as #rrggbb (+ radii) read from the stats page's computed style whenever the look changes; the Android app colours the dock, system bars and page backgrounds from it, and `page-look.ts` lays it over YouTube's `--yt-spec-*` variables on both sites. Old round-4 looks are read by `normalizeLook` (the page theme becomes on).
- **Caption size is scaled in JS:** YouTube writes each caption's size inline in px, so a CSS percentage is relative to the wrong box. `page-look.ts` keeps the original px in `data-tv-px` and writes px × size; when YouTube rewrites the size (player resize) that becomes the new original.
- **Shorts:** `shorts.ts` answers `navigator.getAutoplayPolicy` with "allowed" (the WebView needs no gesture), unmutes a Short the person did not mute, starts one that sits still for 1.5 s with nobody touching it, and reports each case plus refused `play()` calls as events (`TVBridge.event`, shown in the diagnostics report). Tapping Shorts while a Short shows does nothing (it used to load a different first Short). None of this has run on a device.
- **Settings have no OS controls:** switches (`role=switch` buttons, `toggled()`), choice buttons and colour swatches (`data-choice`, `setCaption()`), a `.bt-range` slider, file inputs inside `.btn` labels. Filters on the stats tabs keep `<select>` drawn by `enhanceSelects`.
- **Extension:** the toolbar button and the new button in youtube.com's top bar switch to an open TurboViewer tab (`runtime.getContexts`, then `tabs.query`) and open one only when there is none; the content script puts the look on youtube.com and reads it again whenever the tab comes back. Firefox stays in the build: it needs its own manifest (background scripts, gecko id) and a signed .xpi.
- **Diagnostics** now keep the latest probe per kind of page (home, watch, shorts, search, subscriptions, library, channel), with every custom element counted, the `--yt-spec-*` variables present, and which elements still paint a colour outside the theme.

## Session log
### 2026-12-10, first build
Scaffolded from the engine templates (LICENSE PolyForm Noncommercial, README, CLAUDE, PROJECT_BRIEF, pin, logo `eye` in `#ff4fb8`). Wrote core, extension, stats page, workflow, docs, tests. Everything in "What exists and is tested" was run in the sandbox. **Not verified:** real YouTube DOM (title/channel selectors, `.ad-showing`), Firefox, Firefox for Android, Brave, the release workflow on GitHub, the store-ready manifest (the gecko id is a placeholder).
Next: see the roadmap in `PROJECT_BRIEF.md`. The first thing worth doing with the owner is loading the built extension on real YouTube and reading History.

### 2026-12-11, round 2
Owner asked for: updater, turboviewer.com, slow detection, imports grouped by file, engine theming, and the phone ASAP. All built and run in the sandbox (e2e covers live detection, redirect, grouped imports, delete confirmation, updater against a fake release); the release workflow was seen to succeed on GitHub for the first push (a release v2026.12.0 exists). **Not verified:** real YouTube, a real unpacked-folder update, Firefox/Android (lint only), AMO signing, the lockfile in CI.

### 2026-12-11, Android app
Owner uses Brave on Android or a standalone app: Brave has no extensions there, so the standalone app was built (`android/`). Web half tested in Chromium with faked bridges (`test/e2e-android.mjs`: stats on a native-style store, export through `saveText`, updater via the app, recorder snapshots with the app's device name, ad data pruned). Java compiles against Android 14 and 18 JVM tests pass. The Gradle build is proven on CI (v2026.12.4: compiled, unit tests passed, APK attached; it took three tries: wrong gradlew path, then `tv_bg` lost because gen-icons rewrites `colors.xml`). **Not verified:** anything on a device (sign-in, mobile selectors, full screen, file/save dialogs, installer), real ad blocking on YouTube.

### 2026-12-11, round 4
Owner asked for a more native client: one dock, PiP, caption theming, page theming, faster startup, the unknown-channel fix, opt-in diagnostics, accounts/files kept separable, an updater in both builds and a "This App" section. All built; the pure parts have unit tests, the web parts run in Chromium with faked bridges (e2e and e2e-android), the Java compiles against Android 14 and the JVM tests pass. **Not verified on a device:** sign-in behaviour, the dock and hidden YouTube bar, PiP, caption/page theme, startup speed, diagnostics against real GitHub, and every selector. Owner has still not answered whether TurboViewer palettes should go into the engine (`themes/turboviewer/`, needs a push to the engine repo).

### 2026-12-11, round 5 (in Claude Duet)
Owner's feedback: PiP button out of the dock; dock and YouTube in the engine theme; Shorts slow, silent, stuck, reloading; more diagnostics; QR/LAN sync; themed settings controls; the full TurboMusic picker as the engine's minimum with no palette categories and no app palettes; adjustable caption size; extension: switch to the open tab, more of TurboViewer on youtube.com. Done here: the engine (2146dbe: picker rewritten, categories and app palettes removed; turboengine-extras cf46e92 renamed the four app-named pack palettes to lime, amber, teal, turquoise), the dock (PiP button gone, "Stats" renamed "Settings", engine colours), the look on YouTube, caption size, Shorts fixes and diagnostics, themed controls, the extension's tab switching, top-bar button and look. Unit tests pass (44). **Not verified:** anything on a device or in a real browser (no Chromium or Android SDK download in this sandbox; e2e not run; the Java is compiled by CI only). **Not done:** a Shorts view that stays loaded when you switch tabs (keeps your place), QR/LAN sync, native replacements for YouTube's page.
- 2026-12-11 round 5b: LAN sync between the phone app and the extension (src/core/sync.ts, LanSync.java, Data tab card). Untested on devices. Left: keeping Shorts loaded between tabs.

## Hard-won gotchas, round 6 (2026-12-11, updater helper)
- **The manifest pins a `key`** (ID `njlcamlchogdhkehnllagdepbkphbnff`) so the unpacked ID no longer depends on the folder path and native messaging's `allowed_origins` is fixed. Adding it changed the ID once: IndexedDB is per ID, so moving needs a backup and restore. The private key was never kept (unpacked installs don't need it). The Firefox builds drop `key` and `nativeMessaging`.
- **Chromium looks for user-level native hosts in `<user-data-dir>/NativeMessagingHosts`**, which is how `test/e2e.mjs` runs the real helper (a wrapper swaps its `get` and folder). Playwright's Chromium could not be downloaded in the round-6 sandbox, so that e2e part was written but not run; the helper itself was run over a real pipe and against the real GitHub release.
- The helper never takes a URL or path from the browser; `XDG_DATA_HOME` moves its folder.
- 2026-12-11 round 5c: picture in picture shows only the video (everything else hidden) and the diagnostics probe waits while a video plays (it read styles across the page, a likely cause of PiP stutter). Plan for the native rebuild in docs/native-plan.md. Untested on a phone.
