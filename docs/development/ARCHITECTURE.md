# Architecture

TurboViewer has three deliverables from one TypeScript codebase: a **browser extension** (desktop), an **Android app** (a Java shell around two WebViews, the phone's client) and a small **updater helper** (Python, desktop). Everything the person watches is stored locally; there is no server.

```
src/core/            pure TypeScript, no DOM, unit tested (vitest, test/*.test.ts)
  model.ts           Watch (one watch of one video; optional importId, account, avatar), completion(), safeAvatar(), formatting
  tracker.ts         PlayTracker: player events -> Watch records (fake clock in tests)
  stats.ts           computeStats(): tops, streaks, sessions, calendar... (unknown channels excluded from channel lists)
  filter.ts          Filter (range, min length, kind, source, time of day, weekdays, profile, text)
  insights.ts        computeInsights(): each insight guards its own data requirement
  takeout.ts         parseTakeout(), dropTakeoutTwins()
  backup.ts          makeBackup / parseBackup / mergeWatches (idempotent by id), seal / unseal (AES-GCM, also the sync payload)
  imports.ts         imported files as groups: recorded, each file, "earlier imports" (LEGACY_ID); hide / remove / profile
  accounts.ts        profiles ("account" in the data): user labels on Watch.account, never read from Google
  heal.ts            healChannels(): fills Unknown channel / missing channel ids / imported-Shorts kind from other watches
  parity.ts          sanitised "how is history tracked" report section (shapes + recorded-vs-imported twins)
  feed.ts            parseFeed(): YouTube's page data (home, subscriptions, search, channel) -> our own cards (id, kind, title, channel, length,
                     views, age, thumbnail on i.ytimg.com only); feedInfo() for the report's `feed` measure (counts and renderer names, no text)
  look.ts            Look = captions + page theme + video quality; pageCss() (YouTube recoloured with the engine theme)
  sync.ts            LAN sync codes, addresses and the turboviewer://sync pairing link
  update.ts, zip.ts  release checks and unzip for the extension's updater
src/plugins/         the turboengine `plugins` module (api, pluginsPure, github, registry, debug: copied, see docs/development/PLUGINS.md)
  host.ts            TurboViewer's own: name, look, shared UI (Section, Select), featured list, packaged plugins (loadPackaged)
src/extension/       the parts that touch the DOM or the browser
  content.ts         youtube.com recorder (extension): DOM + media events -> PlayTracker -> background
  content-android.ts the same recorder injected by the app (posts to TVBridge), plus look, Shorts, diagnostics hooks
  active-video.ts    THE video on screen (Shorts keep neighbours loaded as extra <video>s: never use querySelector('video'))
  feed-collect.ts    Android: keeps a list of cards per page from what meta.js sees (ytInitialData, fetch, continuations), sends it to TVBridge.feed
  shorts.ts          Android: Shorts autoplay/unmute/nudge fixes + events
  shorts-page.ts     Android: hides YouTube's Shorts UI, publishes the Short's state, runs the overlay's commands (likes, comments, next)
  shorts-ui.*        Android: the Shorts overlay page (TurboViewer's controls, comments sheet) in its own transparent WebView
  host.ts            extension (document_start, youtube.com top frame): hides YouTube's whole page, adds TurboViewer's own <body>, gives our
                     isolated world its own localStorage (chrome.storage.local `tvls`, ls.html copies the old keys once), loads app.js
  app.ts, app-prep.ts  built as app.js (esm, loaded by host.js into the same isolated world): our <body> filled with the stats page, the player
                     and Shorts screens as shadow roots (#tv-watch-host, #tv-shorts-host), the engine's look mirrored into them, and the
                     extension calls a content script lacks (helper port, reload, badge, permissions) passed to the background
  css-scope.ts       a page sheet moved into a shadow root (html/body -> .tv-root/.tv-body) or into youtube.com (-> html.tv-host/body#tv-body)
  ui-root.ts         where a screen's elements are: its shadow root on a computer, the document in the app
  desktop-own.ts     extension: which screen is up; moves YouTube's real <video> (and its captions) into that screen and back; corner player
  main-desk.ts       extension, youtube.com's MAIN world: Home/search/list data, signed calls, and YouTube's key handlers muted under our page
  plugins-tab.ts     Settings > Plugins as plain DOM (the engine `plugins` module's PluginsTab, same structure and words)
  plugins-boot.ts    built as plugins.js (the plugin system + React), loaded by stats.js after it draws
  page-look.ts       applies the Look to YouTube's page (colours, caption size by scaling inline px, video quality via the player API)
  background.ts      MV3 service worker: stores watches, opens the stats tab, update alarms, the safety-copy mirror
  db.ts              IndexedDB in the extension; switches to TVNative (SQLite) inside the Android app
  updater.ts         update checks, the helper (native messaging: update, safety copy, phone discovery, QR listener)
  stats.ts/html/css  the stats + settings page: plain DOM strings, one render(), tabs Overview..This App, plus the app's You screen and
                     TurboViewer's own Home (drawHome: patched in place, engine tile hooks .card.bt-tile/.bt-cover/.bt-cap-t)
  motion.css         the engine's motion classes (modules/motion: tk-arrive, tk-swap, tk-pop...), built in after base.css
  shell.ts           the five screens as the engine's navigation hooks (.bt-tabbar/.bt-tab, .bt-side/.bt-nav, .bt-ind): the extension's side bar and tab bar, and the app's dock
  dock.ts, dock.html, dock-page.css   Android: the dock as its own small page (engine look, TVDock bridge); built into dist/android-assets/web
  appearance.ts      starts the engine's themes (turbothemes), reads the theme tokens
  charts.ts, qr.ts   SVG charts; QR code SVG (qrcode-generator)
extension/           manifest.json, meta.js (MAIN world: sees the JSON YouTube receives), native.js (Android page script: dock, PiP,
                     recipe engine, flip detector), rules.json (turboviewer.com redirect), icons (generated), native/ (helper + install.sh)
android/             Java app (plain Views, minSdk 26): MainActivity (dock, two WebViews, PiP, bridges), SettingsScreen (native settings),
                     NativeStore (SQLite), LanSync/LanClient (LAN sync), AdBlock/FilterEngine (from TurboBox), AppUpdater, Policy (pure rules)
plugins/             store.json (featured list), packaged/ (plugins shipped inside the app, copied from turboengine-extras)
diagnostics/         recipe.json: what the Android app's YouTube-page probes measure (the report that sent them is gone, 2026-12-14; the feedback toolbar plugin's recordings and recipe replace it)
scripts/             build.mjs (esbuild -> dist/), gen-icons.mjs, sandbox-install.sh, android-check.sh
test/                vitest unit tests, e2e.mjs (built extension in real Chromium + the real helper), e2e-android.mjs (app web half, bridges faked),
                     helper_test.py, fixtures/synth.mjs (the only source of test data: synthetic)
docs/                this file, guides/ (user guides), native-plan.md (the client plan), twitch-plan.md
```

## The Android app: how the pieces talk
- **Two WebViews on purpose.** `yt` loads m.youtube.com with the page scripts injected at document start (adblock.js, meta.js, native.js, content-android.js) and gets `TVBridge` (it can add a watch, report its path, playback, probes, events; it cannot read history). `stats` loads the bundled page from assets (`https://appassets.androidplatform.net`) and gets `TVNative` (SQLite store, file chooser, save dialog, updater, sync, recipe, openYoutube). They share nothing.
- **Screens.** Dock: Home, Shorts (YouTube view), You, Stats (the web page on a tab), Settings (`SettingsScreen.java`, native; its two buttons open the web page on Data or This App). `appScreen` in MainActivity says which tab lights up; the page is steered with `window.__tvTab(...)`.
- **One look.** The stats page reads the engine's theme tokens, stores them in `look.theme` (meta), the app colours the dock and system bars from it and pushes it to YouTube's page (`pushLook`), where `page-look.ts` applies it.
- **Dock (round 11).** A third WebView, `dockWeb`, under the content loads `dock.html`: the engine's `.bt-tabbar` in the chosen UI style. Taps come back through `TVDock.tap(id)` and run the same handlers as the native buttons (`tabHome` etc.), which stay as the fallback (no `ready()` within 5 s, a load error, or the Settings switch `webDock` off). The dock sizes itself (`TVDock.height`) and wears the appearance the stats page saved (meta `appearance`, `__tvDockTheme`).
- **Extension page (round 11).** The same client as the app: the engine's app shell (side bar wide, tab bar narrow), screens Home / Shorts (a youtube.com tab) / You / Stats / Settings. Home fetches `https://www.youtube.com/` when opened and reads `ytInitialData` from it (`initialDataFromHtml`, JSON only).
- **Own Home (preview, Settings switch `ownHome`, off by default).** The Home tab shows the stats page's Home screen while `yt` loads YouTube's Home hidden behind it. `feed-collect.ts` in `yt` turns the data into cards and calls `TVBridge.feed(page, json)`; `MainActivity` keeps the latest list per page and pokes `window.__tvFeed` on the stats page, which pulls it with `TVNative.feed('home')`. Load more scrolls the hidden page to YouTube's continuation (`feedMore`); a tap opens the video in the YouTube view, and Back returns to our Home.
- **History** lives in `NativeStore` (SQLite). The page calls `window.__tvChanged()` / `__tvReload()` when it changes.

## The phone app on the same model (2026-12-15)
- The player and Shorts screens are inside YouTube's own document in `ytMain` / `ytShorts` (`src/extension/own-android.ts`, `own-android-prep.ts`, built to `web/own-android.js`, injected at document start after the recorder). They are shadow roots under `<html>` (`#tv-watch-host`, `#tv-shorts-host`) running the same `watch-ui.ts` / `shorts-ui.ts` as the desktop, themed by the engine (`ui-mirror.ts` copies its tokens and sheets in).
- YouTube's real `<video>` is moved into the screen and put back when the screen leaves, in PiP, or when YouTube asks for it.
- Screen to page: direct calls (`__tvWatchCmd`, `__tvShortsCmd`). Page to screen: `__tvLocalUi`. Screen to app: `TVBridge.uiReady/uiCmd/uiShare`.
- The overlay WebViews (`watchWeb`, `shortsWeb`) are only the fallback now.
- Home, You, Stats and Settings stay in the stats WebView: a WebView has no isolated world, so YouTube's scripts could reach anything in its document, and `TVNative` with the history must never be there.

## The extension on youtube.com (desktop rebuild, 2026-12-15)
One page, not a stack of frames. youtube.com loads as normal (it is the sign-in and the data source), but `host.ts` hides its `<body>` entirely
(fixed, `visibility:hidden`, no pointer events; YouTube's own regions such as the masthead, guide, browse pages, comments are `display:none`) and
appends a second `<body id="tv-body">` to `<html>` once YouTube's body exists, so YouTube's scripts still find their own `document.body`. In our
isolated world `document.body` and `getElementById` answer for our body first. TurboViewer's whole client (stats.ts and the two screens) runs there
from `app.js`. The engine's sheets are turned off for the document and copied, scoped, into our body and each screen's shadow root.

- **Video.** `desktop-own.ts` moves YouTube's real `<video>` element into the screen's `video` slot (and YouTube's caption container into a
  `.html5-video-player.tv-cc` box in the `cc` slot), and puts both back when the screen closes. YouTube's `#movie_player` stays laid out where our
  video region is (`--tvp-*`), so it picks the quality for the real size. If YouTube takes the element back or swaps it, the 250 ms check takes it
  again (`video-pulled-back`, `video-moved` events). Full screen is our watch host (`__tvFullEl`).
- **Corner player** = the watch host made small (`.tv-corner`, `--tvm-*`), video still in it, our Home under it; the address stays /watch.
- **Bridges.** The screens call `window.__tvDeskUi(kind, msg)` (desk-bridge.ts); the YouTube-side scripts (watch-page.ts, shorts-page.ts) call
  `window.TVBridge`, which calls the screens' `window.__tv…` functions directly. host.ts's `window.__tvHost` / `__tvFromHost` replace the
  old postMessage between the takeover frame and its page.
- **What a content script lacks** goes through the background, only for our own page (extension pages, or our script in a youtube.com top frame):
  the history (`db`), the updater helper (a `native:` port relayed to native messaging), `reload`, `badge`, `perm-has` (a permission *request*
  opens the extension's own Data page), `xfetch` (only Twitch's GQL and a LAN sync address). `changed` is also sent to youtube.com tabs.
- **Keys.** main-desk.ts wraps key listeners YouTube adds to window/document/html/body: real key presses skip them while `html.tv-host` is set.
- **Blocking.** While our page is up, session rules for that tab drop YouTube's web fonts, its logging (log_event, csi_204, generate_204,
  api/stats/qoe), seek-bar preview strips and play.google.com/log. Thumbnails are never blocked (our page uses them); YouTube's own hidden regions
  are `display:none`, so their lazy pictures never start.
- **Feedback toolbar** is an ordinary layer of our page (z-index above the screens and the corner).

## The extension and the helper
- IndexedDB `turboviewer` (watches, meta). The service worker writes watches; the stats page reads, imports and merges. `BroadcastChannel('turboviewer')` tells open pages.
- The helper (`extension/native/turboviewer-updater.py`, native messaging host `com.turbonzl.turboviewer`, stdlib only, versioned `HELPER_VERSION`) does what a browser cannot: update the unpacked extension, keep the **safety copy** of the history (`~/.local/share/turboviewer/history`), find phones by UDP and listen for a phone that scanned the QR. It never takes a URL or path from the browser. Tested in `test/helper_test.py` and, over real native messaging, in `test/e2e.mjs`.

## Decisions that keep paying off
- **Local-first, no server.** The history is an append-only log of watches with stable ids, so merging devices is a union; healing only fills empty fields.
- **Exact vs estimated watches.** The recorder measures (`exact: true`); Takeout has no durations (`exact: false`, `ms: 0`). Time stats use exact watches only; counts use both. Takeout cannot say which entries were Shorts.
- **Ads are not watching.** The tracker stops its clock while `.ad-showing`.
- **Reconcile, do not trust events.** The recorder re-reads the active `<video>` every second.
- **Titles and channels come from YouTube's player data** (`meta.js` hooks `JSON.parse` / `Response.json`), not from the DOM.
- **Diagnostics never carry page text.** Counts, tag/attribute names, host names, layout numbers and key names only; strings in a data shape pass only if they are YouTube enum words (`ENUM_OK`).
- **No third-party requests by default.** Opt-ins: thumbnails and channel pictures (images from YouTube's hosts), diagnostics upload and the recipe fetch (GitHub). The update check (GitHub) can be switched off.
- **`instanceof` does not work across a content script's isolated world.** Use `tagName`.

## Not built yet
The rest of the own-UI YouTube client (docs/native-plan.md: own Subscriptions/search/channel pages, player view), Twitch (docs/twitch-plan.md), Shorts that stay loaded between tabs, a store listing. Firefox is not supported (dropped 2026-12-14).
