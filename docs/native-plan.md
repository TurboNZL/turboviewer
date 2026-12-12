# Plan: a more native app, with YouTube's page inside it

**Status (2026-12-12): superseded in part.** Round 5 asked for the app to feel native. In round 8 the owner clarified the goal: not native Android code, but our own client UI as local web code styled by the engine, with YouTube behind it (see "Round 8 direction" at the end, which is the live plan). Done from the list below: a native Settings screen (`SettingsScreen.java`, the owner likes it), the dock split (Home, Shorts, You, Stats, Settings) and a You screen. Everything else below is still open. Keeping Shorts loaded between tabs still depends on the client work.

## What is native today
- `MainActivity` owns the dock (bottom bar), the system bar colours (`applyDockTheme`) and picture in picture.
- Two WebViews fill the rest: `yt` (m.youtube.com, with our injected scripts) and `stats` (the bundled stats/settings page, `TVNative` bridge).

## Screens that go native (in this order)
1. **Settings (today the "This App" part of the stats page).** Switches, choice rows, colour swatches and the caption slider map straight onto Material 3 views (`MaterialSwitch`, `MaterialButtonToggleGroup`, `Slider`, chips). Values already live in `NativeStore` meta (`look`, `diag`, `thumbs`, `device`, `autoUpdate`), so the native screen reads and writes the same keys and the web page keeps working in the extension. Theme colours come from `look.theme` (already read for the dock).
2. **Dock and a native top bar.** Replace YouTube's own top bar (`ytm-mobile-topbar-renderer`, hidden by CSS) with a native toolbar: back, search (opens `/results?search_query=` in `yt`), and the account picture. Dock tabs stay native and drive `__tvNav`.
3. **Data screen (import, backup, restore, LAN sync).** File pickers and the sync screen are already native-backed (`saveText`, `LanSync`); a native screen removes the web page from this path.
4. **Stats (Overview, Top, Activity, Insights, History).** Last, because the charts are the most work. Either native lists plus a small chart view, or keep the web page here only.

## How YouTube's page sits inside
- `yt` stays one long-lived WebView, never reloaded by tab switches. Native screens are Views layered over it (or Fragments in a container above it), so YouTube keeps playing underneath and comes back instantly.
- The injected scripts keep doing what only the page can do: ad blocking, the theme on YouTube's own elements, captions, watch recording, Shorts autoplay.
- Picture in picture keeps using `__tvPip` to show only the video.

## Shorts kept loaded between tabs
Once tabs are native screens over a WebView that is never reloaded, Shorts can stay where they were: either a second WebView kept alive just for `/shorts` (simplest, costs memory) or one WebView whose history position is saved and restored with `__tvNav`. Decide after step 2, measuring memory on a real phone.

## Round 7 note: PiP and Shorts
After leaving PiP on a Short the page showed YouTube's own top bar over the captions and a half-height player (owner's screenshot), and Shorts stuttered in and out of PiP. Probable causes, not yet confirmed on a device: the PiP style hid every element with `body *` (a restyle of the whole reel), and YouTube kept the player size from the small window. `native.js` `__tvPip` now hides through `body` only (inherited visibility, the video overrides it) and fires `resize` events on entry and exit. A cleaner fix needs this plan's step 2: with a native top bar and a WebView that is never resized by the page, only the video's window changes.

## Round 8 direction (owner, 2026-12-12): our own client, YouTube behind it
Not native Android code: **local web code styled by the engine** (the stats page's stack: `turbothemes`, own components) as the app's face, with youtube.com loaded only behind the scenes for sign-in, playback and the server's data. The dock is now Home, Shorts, You, Stats, Settings; Subscriptions moved under You (its link, and History, Playlists, Watch later, Liked, with recent watches from the local history, in `youView`).
Steps, in order (each needs the owner's test before the next):
1. **Diagnostics first (done this round):** `diagnostics/recipe.json` says what the report measures, fetched by the settings page and handed to the app, so a new diagnostic needs no new APK. It includes the SHAPE (key names only) of the data YouTube sends for home, search, subscriptions, library, channel, watch and Shorts pages. That is what the client is built from; it cannot be guessed from the sandbox (youtube.com is blocked here).
2. **Feeds as our own lists:** `meta.js` already sees the JSON YouTube's page receives (`JSON.parse`, `Response.json`); a parser per page (home, search, subscriptions, channel) turns it into plain cards (id, title, channel, length, thumbnail address, kind) shown by a local page; a tap opens the video in the YouTube view (or, later, a player-only view). Continuations (scrolling) use the page's own requests.
3. **Player view:** the YouTube WebView reduced to the player (PiP and Shorts already do this), our own title/channel/actions above it.
4. **Search, channel pages, comments** after that.
**Round 10 (2026-12-12): step 2 started, Home only, behind a Settings switch ("TurboViewer's own Home (preview)", off by default).** `src/core/feed.ts` parses the renderers we expect (videoWithContextRenderer, lockupViewModel, shortsLockupViewModel/reelItemRenderer, playlists, continuations), `feed-collect.ts` collects lists for home, subscriptions, search and channel, and the stats page draws Home with the engine's tile hooks. Built from synthetic shapes only; nothing has run against real YouTube. The recipe (v2) adds `feed` probes (`feedHome`, `feedSubs`, `feedSearch`, `feedChannel`) that answer the unknowns below: card counts, kinds, which renderers the cards came from, whether data came from `initial` (ytInitialData) or `fetch`/`parse`, and continuations. Next: read that report, fix the parser to what the phone really gets, then own Subscriptions and search pages the same way.

**Round 11 (2026-12-12):** the dock is the engine's tab bar in its own small WebView (`dock.html`, native buttons as fallback), and the extension's page is the same client (engine side bar / tab bar; its Home reads youtube.com's Home page). PiP on a Short has previous/next buttons. See CLAUDE.md, Round 11.
Unknowns to settle with the shape reports: whether the mobile page's data is present on first load (`ytInitialData`) or arrives by fetch; how continuations are requested; what identifies a Short in a feed.

## Round 13 note (2026-12-12)
- Own Home is now the default and the cold start opens it (the switch in Settings turns it off).
- A search field sits at the top of Home and You; results still open YouTube's results page in the YouTube view. Next: search results as our own list (the same feed collector reads `/results` data).
- Later (owner): TurboViewer opens to settings, with separate switchable YouTube and Twitch launcher entries; see docs/twitch-plan.md.
