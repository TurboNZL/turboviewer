# TurboViewer: project handoff

**Older history** (24 December 2026 and earlier, rounds 7 to 13, session log) is in `docs/HANDOFF-HISTORY.md`. Do not read it whole: search it. Add new notes here briefly, and move old ones there.

**1 Jan 2027:** the owner asked for the native computer version to replace the old desktop one ("push it over the old desktop viewer i dont really mind testing early"). That supersedes the 28 December "browser pages stay web code" note below.
It is `desktop/` (see its README). Traps: history is only written once a baseline from the store is in; `desk` in extension storage picks the viewer (`classic` is the old one), mirrored to `localStorage['tv-classic']`; if the program cannot start the old viewer shows. Any button in stats.ts's click handler must be named in its `closest()` list. Nothing that reads the whole history may run for each picture or at every load (`Try::screen`, `Try::baseline`).


Read this first, then `PROJECT_BRIEF.md`. This file is the running state and decision log: update it whenever a decision or the state changes.

## START HERE (state at 2026-12-12, round 15 note first)
**1 Jan 2027, computer video page (released; medians of 3, idle video page and load):** now at or under plain youtube.com for processor time (task 3.29 s / 3.58 s); first picture still slightly later (1.86 / 1.65 s). Causes, worth not repeating: a `:has()` rule over YouTube's document (`:has(#movie_player)`, now `[data-tv-up]` set by `markParents`) restyles half the page on every change; writing the same value into a button or attribute on every state message does too (`put()` in watch-ui.ts); the side bar's light ran under the video screen.

**30 Dec, computer speed (owner: ours must be faster than plain youtube.com; Shorts keep loading at startup). Measured in Chromium on real youtube.com, signed out, 1440x900:**
- The per-tab blocking had been off for most tabs: `coverTab` refused tab ids over 500,000,000, and browsers hand out bigger ones.
- Under a video our page no longer reads Home (it read it twice); it reads it when it shows. The update check waits 20 s.
- The watch screen takes the comments token from the page's own data (`data-tv-ctoken`, main-desk.ts) instead of a second `next` call, and a resize no longer reloads comments.
- quality-menu.ts looks at most every 300 ms and not at all while our controls are up.
- Result (medians of 3): Home usable 1.38 s plain / 0.79 s ours; video usable 2.28 / 1.72 s, first picture 1.73 / 1.82 s; less data both ways. Ours still uses more processor (Home 1.4 / 0.9 s, video 3.4 / 3.0 s).

**25 Dec, phone fixes, checked on an Android 16 emulator in Actions (`android-emulator.yml` runs `android/ci/drive.mjs` on `claude/**` branches; a commit saying `[released]` checks the newest release; YouTube refuses to play for GitHub's computers, so a clip made in the page plays in YouTube's player):**
- **Whole screen**: `wholeScreen()` draws under the bars and the camera cutout (landscape was 867x364 of 915x412).
- **YouTube's page never shows round its player**: class `tv-bare` from the first moment (content-android.ts `deskPage`); its refusals are read out ("YouTube says: ...", `refusal()` in watch-page.ts). A page that did not load is asked for again.
- **Shorts black on the owner's phone (works in picture in picture): NOT reproduced.** Fixed what could cause it: the Short's layout was lost when YouTube replaced its page's head (seen, now put back), a hardware video layer (a guess: `filter:brightness(1.0001)`), left-over state of the view. The diagnostics report has `shorts-seen` with what the view was doing.
- **The native app is the phone app** (owner, 25 Dec: "i do think its time to make this the main app"), see below.

**The native app (25 Dec; `native/android`; `build.yml` releases it, `native-app.yml` builds `claude/**` branches and drives them on an emulator, starting from the last web app with a made-up history, and publishes nothing):**
- It has the web app's id (`turbonzl.turboviewer.android`), key and version formula, so it installs over it and keeps `turboviewer.db`, the settings and the look (`Model.oldLook`). Android 10+ (the web app was 8+). `android/` holds what both use (`android/shared/java`, resources, `adblock.js`) and the web app itself, which is no longer released; remove it once the owner is happy.
- `-Ptryout` builds `turbonzl.turboviewer.next`, which installs beside it; try-outs go on `TurboNZL/turboui` releases, never this repo's.
- `native/core` (tv-core: history, stats, sealing, linked devices), `native/plugins` (JS plugins in QuickJS; goes to turboengine later), `native/jni` (one `Rust.core(name, json)`), `native/screens` (**a screen as data**, knows no app; README there), `native/android` (Compose; three hidden WebViews for YouTube in `Tube.kt`). `native/android/kit` is turboengine's module `compose-kit`, UNEDITED: ask for changes there, never edit it here. It has no seek bar; ours is `ui/Seek.kt` (one per look; Expressive is a port of the engine's `m3eSeek.ts`).
- **Owner's rule: build it once.** What is on a screen, its words, formatted numbers, menus and choices, and what they do are decided in `native/core` (`settings.rs`, `stats_screen.rs`, `you.rs`); `ui/Painter.kt` only draws the parts and `Described.kt` does the deeds. A new setting, label or menu entry goes in the core, never in Kotlin. `Kinds.kt` is written by `WRITE=1 cargo test -p tv-core --test screens`; a part no painter branch draws does not compile.
- Still in Kotlin: the player, Shorts, picture in picture, YouTube's lists (platform code), and the notifications, Twitch, search and comments screens (to move or to stay, one at a time).
- **Second feedback pass (25 Dec, "feels very stiff"):**
  - *Folding*: `Tube.fold` is one number (0 the page, 1 the corner, below 0 pulled up to full screen). The finger sets it (`hold/drag/let`), `Springy` finishes it, and `Model.fold` moves the Compose page with it. YouTube's host view stays full size and is only transformed, so nothing is laid out again on the way. `VideoTouch` in Compose takes the touches; the host takes none but at sign-in.
  - *Shorts*: `ui/Shorts.kt` `Reel` moves the real Short (`moveShort`) and stills of its neighbours; the page sends their ids (`next`, `prev`). The rest of the screen is filled with a blurred small copy of the picture (`shortsGlow`), so the video is never cut without saying so.
  - *Show replies did nothing*: the app sent the comment's token as `rk` but the page took only `r1`-like keys, and the Shorts script ignored it. `replyKey()` in `core/comments.ts` is now used by both.
  - *Twitch* is not a page of the YouTube side any more: `TwitchSide` with its own dock, reached by its app entry (`Model.twitching`, core screen `twitch`).
  - *Upright everywhere* but full screen, which a video enters when the phone is turned.
  - Button rows whose neighbours change shape and icons that fill in belong to the kit (asked for).
- Learned: page scripts run in YouTube's hidden frames too (`/RotateCookiesPage`, blank ones), and their `nav` moved the app: scripts are top frame only and `nav` takes only paths starting with `/`. Over a video glass looks through the app's own page (`rememberPageBehind`); a web view cannot be looked through. YouTube's desktop page is wider than a phone unless its body is clipped (`tv-bare`), which cut the video's right edge.
- NOT tested: signed in, a brand account, real notifications, a phone. Not proven: why Shorts did not preload and why counts were missing on the owner's phone (both got a second way). Missing: the feedback toolbar (needs its plugin).
- The Rust helper for the computer (`native/helper`, `helper.yml`) is unfinished on branch `claude/native`; its source is here but nothing uses or releases it.
- `native/core/tests/vectors.json` is written by `test/vectors.test.ts` from the extension's code: both must give the same answers.

## TurboSuite rules (owner, 2026-12-14; for all turbosuite apps, follow in new work)
- Dates: "1 Mar 2026" for people, "2026/03/01" in the backend.
- App versions: 2026.M.Patch, month without a leading zero (time-based on purpose). Plugin versions are semantic.
- Android app ids: `turbonzl.{appname}.android`, signed with an engine signing key from turboengine where possible.
- Edit and commit locally, push at handoff.
- Visual parity is a main engine goal: use the engine's styling hooks.
- A feature that could be app-agnostic: ask the owner whether to promote it to an engine module. Modules list the apps that depend on them.
- App-specific docs (like taking a module in) flow INTO the engine via workflows.
- P2P pairing follows TurboViewer's model; server-linked pairing follows TurboMusic's.
- A fix to an engine-flagged feature is made app-agnostically while staying cohesive with the app.
Where TurboViewer stands (2026-12-14, after the rename): dates follow the rule (`src/core/dates.ts`); versions are `2026.M.N` with an unpadded month, as the owner wants; the Android id is `turbonzl.turboviewer.android`; the engine signing key is wired in CI but waits for the owner to make it and set `TURBOSUITE_SIGNING_PASS`.

**What it is:** a private YouTube stats tracker. A desktop browser extension records what you watch; an Android app (YouTube in a WebView with ad blocking, plus the same recorder) is the phone client; both show the same stats page, import Google Takeout, back up, and sync over the LAN. No server, no account. Read `docs/development/ARCHITECTURE.md` for the map of the code, `PROJECT_BRIEF.md` for goals and rules, `docs/native-plan.md` for where the app is going.

**Where the owner wants it to go (round 8, 2026-12-12):** not native Android code, but **our own client UI written as local web code styled by the turboengine themes**, with youtube.com loaded only behind the scenes for sign-in, playback and the server's data (see `docs/native-plan.md` "Round 8 direction"). Dock today: Home, Shorts, You, Stats, Settings, drawn by the engine (round 11: `dock.html` in its own small WebView, native buttons as fallback). The extension's page is the same client (engine side bar / tab bar, Home read from youtube.com). Subscriptions live under You.

**Round 12 (owner, 2026-12-12): Shorts come first.** Everything outside the Short's video is TurboViewer's own (Android: `shorts-ui.html` overlay WebView over YouTube's, `src/extension/shorts-page.ts` hides YouTube's Shorts UI and drives it). The extension has no page of its own: **youtube.com/ and /feed/you ARE TurboViewer** (`takeover.ts` puts the extension page full-window over them; stats.html opened directly moves there; `?tv=off` keeps YouTube's Home; `&direct=1` is for tests). Settings are to move from native (`SettingsScreen.java`) to the web client. See "Round 12" in the log.

**How the owner works with you:** they test on their own phone and computer (Brave on Linux, Android), then either describe what they see or send an opt-in diagnostics report to `TurboNZL/turbofeedback` (`turboviewer/<date-time>/diagnostics.md`). To read one: `add_repo` `TurboNZL/turbofeedback`, clone it (see the tool's instructions) and read the newest folder. **Do not decide on their feedback for them; stop and ask them to test where a device is needed.** Push straight to `main` (no branches, no PRs; a Stop hook may nag about an unpushed `claude/...` branch: the owner said main only, so explain instead of pushing there).

**The diagnostic loop (use it):** `diagnostics/recipe.json` says what the report measures. To learn something new from the phone, edit the recipe (new probes: count, tags, attrNames, srcHost, rect, style, videos, shape, feed), push, and ask the owner to tap *This App → Diagnostics → Update what the report measures*, browse for a minute, and send a report. No APK needed. Rule: nothing in a report may carry page text (a string in a data shape passes only as a known enum word, `ENUM_OK`); keep `test/recipe.test.ts` and the e2e-android check green.

### Run and verify (cloud sandbox)
```
scripts/sandbox-install.sh                 # pnpm install (works around the blocked engine tarball; restores package.json/lockfile)
pnpm build                                 # dist/extension, dist/android-assets, dist/firefox*
npx tsc --noEmit && npx tsc --noEmit -p test
npx vitest run                             # ~67 unit tests
python3 -I test/helper_test.py             # the updater helper (no network)
node --experimental-strip-types --disable-warning=ExperimentalWarning test/e2e.mjs          # extension in real Chromium + the real helper (SHOTS=dir for screenshots; ~90 s, run alone)
node --experimental-strip-types --disable-warning=ExperimentalWarning test/e2e-android.mjs  # the app's web half, bridges faked
scripts/android-check.sh                   # javac against Android 14 + JVM tests (no SDK); the Gradle build only runs on CI
```
Look at the screenshots (`SHOTS=/some/dir`) after UI changes: they have caught real layout bugs. The e2e `turboviewer.com` redirect checks are slightly timing-sensitive: rerun once before suspecting code. Run the e2e runs one at a time (they time out the tool at 120 s if chained). The sandbox cannot reach youtube.com, so every page is faked; **anything about real YouTube or a real phone is unverified until the owner tests it.**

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
| Imports | Grouped by file (`importId`, `src/core/imports.ts`): every file is listed by name with its own profile, hide from stats, remove; no default profile for imports (owner, 2026-12-12). Same file = same id; overlapping files: the first import owns a duplicate watch. Earlier imports with no file id form one group. Backup format 2 carries them. |
| Sync | LAN sync (round 5): the phone app runs a tiny HTTP server (LanSync.java, port 8765, path /turboviewer-sync) for 10 minutes; the extension types the phone's address and a 12-character code, asks optional host permission for that address, GETs the phone's sealed backup, merges, then POSTs its own sealed backup back. Payloads use backup.ts seal/unseal with the code as the key. **Round 7 added (needs the helper on the desktop):** UDP discovery of the phone ("Find my phone") and a QR code shown on the computer (`turboviewer://sync?h=&p=&c=`; the phone's camera opens the app, which fetches and posts through `LanClient`). The desktop cannot scan a QR itself (no barcode scanner in desktop Chrome on Linux), so phone-to-computer is the QR shown on the computer. Not yet tested on real devices. Encrypted backup file is the fallback. |
| Storage | The extension's IndexedDB (`src/extension/db.ts`); the app's SQLite (`NativeStore`). **Safety copy** (round 7): the helper also keeps the history in `~/.local/share/turboviewer/history` (default on, switchable). |
| Diagnostics | Opt-in report to `TurboNZL/turbofeedback`; what it measures is `diagnostics/recipe.json` (data, fetched on demand, never code; see START HERE). Report contents are counts, names, shapes only. |
| Settings | Android: native `SettingsScreen` (ads, PiP, quality, caption size, thumbnails, channel pictures) plus the web page for appearance, updates, diagnostics, data. The own-UI client direction is local web code, not more native views. |
| Stats source | Adapted from TurboMusic `lib/listenStats.ts`/`statsFilter.ts` (pure, tested), for videos/channels. |
| Thumbnails and channel pictures | Thumbnails ON by default since round 10 (owner); channel pictures still a separate opt-in switch (it also shows avatars on our Home). |

## Repo layout
See `docs/development/ARCHITECTURE.md`.

## What exists and is tested
- **core + update** (28+ tests, `test/core.test.ts`, `test/update.test.ts`): tracker (pauses, ads, switching videos, replay after the end, late titles, never-played), Takeout parser (videos/shorts/live, ads and removed videos dropped, twin de-dup, idempotent), stats (exact vs estimated, streaks, series), insights (guarded, no NaN), filters, backup (round trip, newer-format refusal, idempotent merge, AES-GCM seal/unseal).
- **e2e** (`pnpm e2e`, `test/e2e.mjs`): the BUILT extension in real Chromium (persistent context, `--load-extension`), a faked youtube.com page with a real playing video (routed with `ctx.route`), SPA navigation by `history.pushState`, a pause that must not count, flush on `pagehide`; then the stats page: History shows both watches with plausible times, Takeout + backup import of the synthetic history, importing twice adds nothing, every tab renders without NaN, no horizontal overflow at 390 px. Screenshots go to `$SHOTS`.
- Run in the cloud sandbox: see START HERE (`scripts/sandbox-install.sh`, `pnpm build`, the e2e commands, `scripts/android-check.sh`). Playwright is at `/opt/node-tools/node_modules/playwright`, found by `createRequire`.
- Also tested now: `test/e2e-android.mjs` (the app's web half with faked bridges: stats on a native-style store, recorder, recipe, You screen, dock link), `test/helper_test.py` and the real helper over native messaging inside `test/e2e.mjs` (update, safety copy, discovery, QR listener).

## Hard-won gotchas (don't relearn)
- **`instanceof HTMLVideoElement` fails in a content script's isolated world.** The tracker never saw any event until this became a `tagName === 'VIDEO'` check.
- **Events alone are not enough.** A script that attaches after playback started never sees `playing`; `content.ts` `sync()` reconciles with `video.paused/ended/readyState` every second and on every event.
- **The default 30 s minimum hides short watches**: tests that play for 6 s must select "Any length" first.
- **A leftover success notice matches `.notice.ok`**: wait for the specific text of the operation just started. Two imports at once overwrote each other's state; imports, restores and deletes now run through `serial()` in `stats.ts`.
- **SVG charts in a `viewBox` scale their text**: a chart drawn 640 wide and shown 330 wide has 5 px labels. Half-width charts use a 320 viewBox; the phone view still has small labels (known).
- `erasableSyntaxOnly` is on (Node strips types): no constructor parameter properties, no enums.
- Chromium for Playwright here is `chromium-1243`; `channel: 'chromium'` with `headless: true` is the new headless, which can load extensions. `gen-icons.mjs --png` needs `CHROMIUM=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome`.
- The sandbox blocks youtube.com (proxy 403); do not try to reach it, fake the page.

## Hard-won gotchas, desktop rebuild (2026-12-15)
- **No custom elements in a content script's world** (`customElements` is null in Chrome's isolated worlds; happy-dom has them, so the smoke test only catches it with `customElements` faked to null). Anything hosted on youtube.com that defines an element needs app-prep.ts's registry.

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
- **Compile check without the SDK** (now `scripts/android-check.sh`): javac against `org.robolectric:android-all:14-robolectric-10818077` from Maven Central with androidx stubbed (WebViewAssetLoader, WebViewCompat, WebViewFeature, FileProvider, BuildConfig), then JUnit 4.13.2 + the real `org.json:json` for the pure tests. The Gradle build only runs on CI.
- `pnpm` GitHub dependencies must be rewritten to the codeload tarball in the lockfile (done, and CI installed it).

## Hard-won gotchas, round 4 (2026-12-11, native feel)
- **Titles and channels come from the page's player data, not the DOM.** `extension/meta.js` (MAIN world, inserted first) hooks `JSON.parse` and `Response.prototype.json`, reads `ytInitialPlayerResponse` and publishes `videoDetails` on `<html data-tv-videos>`; `readMeta` uses that before the DOM. The mobile DOM selectors were wrong ("Unknown channel", a Short's id as title); the e2e pages now carry NO metadata in markup.
- **A document-start script may run before `<head>` exists.** `native.js` appends its style through a MutationObserver fallback; the first version threw there and silently killed everything after it (found by e2e).
- **One dock:** `extension/native.js` hides `ytm-pivot-bar-renderer`, `__tvGo(path)` clicks YouTube's own (hidden) pivot link so navigation stays SPA, and the page tells the app its path through `TVBridge.nav`. Report is retried until the bridge exists.
- **Sign-in:** popups are followed in the app (`onCreateWindow` with a transient WebView, `Policy` routes), `intent://…#Intent;scheme=https` links are converted (`Policy.fromIntentUrl`), the decisions are logged by shape (`Policy.shape`: host and masked path, no query) for diagnostics. The cause of the stray browser window is unproven.
- **Accounts** are user labels on `Watch.account` (never read from Google); a file's label is on `ImportInfo.account`; filter value `NO_ACCOUNT` means unassigned. The recorder stamps the "Recording as" label (`__TV_ACCOUNT`, background `device` reply).
- **The This App tab** (round 4; on Android the dock's Settings is now native and links here; called "This extension" in the browser) holds updates, app-only settings (`TVNative.adsBlocked/pipAuto/diagnostics`), diagnostics, appearance, device name and thumbnails. The Data tab is history only.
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

## Hard-won gotchas, round 6 (2026-12-11, updater helper)
- **The manifest pins a `key`** (ID `njlcamlchogdhkehnllagdepbkphbnff`) so the unpacked ID no longer depends on the folder path and native messaging's `allowed_origins` is fixed. Adding it changed the ID once: IndexedDB is per ID, so moving needs a backup and restore. The private key was never kept (unpacked installs don't need it). The Firefox builds drop `key` and `nativeMessaging`.
- **Chromium looks for user-level native hosts in `<user-data-dir>/NativeMessagingHosts`**, which is how `test/e2e.mjs` runs the real helper (a wrapper swaps its `get` and folder). Playwright's Chromium could not be downloaded in the round-6 sandbox, so that e2e part was written but not run; the helper itself was run over a real pipe and against the real GitHub release.
- The helper never takes a URL or path from the browser; `XDG_DATA_HOME` moves its folder.
- 2026-12-11 round 5c: picture in picture shows only the video (everything else hidden) and the diagnostics probe waits while a video plays (it read styles across the page, a likely cause of PiP stutter). Plan for the native rebuild in docs/native-plan.md. Untested on a phone.
