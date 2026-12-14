# Plan: Twitch as a second platform

Asked for in round 7. **Phase 1 built (2026-12-14):** the extension records twitch.tv (`src/extension/twitch-content.ts`, same tracker as YouTube): live channels, past streams and clips, with title, channel and category read from the page (selector guesses, unverified on the real site), no time counted while an ad label shows, and the stream kept when Twitch moves it to its corner player. Watches carry `platform: 'twitch'` and `tw:` ids (`src/core/twitch.ts`); the backup format is unchanged (the field is optional, old builds read a Twitch watch as a YouTube one with a Twitch address). The stats page has a platform filter (shown once a Twitch watch exists), Twitch badges in History, Twitch links, no thumbnails for Twitch. Decision taken for the owner's question 1: a platform field, not a separate store. **Phase 2, first slice (2026-12-15):** the Android Twitch entry records too (`src/extension/twitch-android.ts`, the same `startTwitch`, put into the app's Twitch view at document start and stored through `TVBridge.post`), and Top has a "Twitch categories" list (`Stats.topCategories`, shown once a watch carries a category). **Next phases:** read-only chat with 7TV emotes, channel pictures (static-cdn.jtvnw.net would need adding to the page's image hosts).

## What is different from YouTube
- **No history to import.** Twitch has no Takeout watch history, so the history starts the day the app starts recording (no backfill). The data request tool (GDPR export) has little watch data; check before promising anything.
- **Live, not videos.** A watch is a channel + a stream (or VOD) with real watch time; the existing `Watch` model fits (`kind: 'live'`, `channel`, `videoId` = stream/VOD id), with a new `platform: 'youtube' | 'twitch'` field (absent = youtube, so old backups load).
- **Stats that are better than Twitch Recap:** time per channel and per category/game, live vs VOD, chat-open time, sessions, raids/hosts followed, first/last seen channel, "channels you watched before they were big" is not possible without outside data (skip).

## Pieces, cheapest first
1. **Recorder** (extension and app): same content-script idea on `twitch.tv`/`m.twitch.tv`: player `<video>` events, channel from the URL (`/<login>`), title/category from the page's data (to be checked on the real site: Twitch is a React app with no stable player JSON like YouTube's `ytInitialPlayerResponse`; the GraphQL responses (`gql.twitch.tv`) carry stream title and game and can be read the way `meta.js` reads YouTube's JSON). Ads: do not count ad time (Twitch marks it in the player; needs a real look).
2. **Stats**: a platform filter (all / YouTube / Twitch) beside Profile; Top channels and categories.
3. **Android app, a second entry**: a second launcher activity (`activity-alias`, own label and icon, same APK) that opens `m.twitch.tv` in its own WebView with TurboBox's filter lists. Ad blocking on Twitch is the weak spot: video ads are stitched into the stream (server-side), so filter lists cannot remove them; known workarounds (alternate playback tokens/proxies) break often and send your viewing to third parties. Proposal: block trackers and page ads, do not promise video-ad removal, and show ad time honestly in stats.
4. **Half-native chat**: read the chat over Twitch's public IRC-over-WebSocket (anonymous `justinfan` login, read-only, no account needed) into a native list view (badges, emotes via the public CDN, scroll lock, filters), shown under or beside the player; sending messages needs the person's login, so it stays in Twitch's own chat for now. Network: the app already may only reach what the WebView reaches; a native WebSocket to `irc-ws.chat.twitch.tv` is a new host and must be listed in the privacy text.
5. **PiP** reuses the existing PiP code (`__tvPip` etc.).

## Decisions for the owner
- Platform field on `Watch` and a backup format bump (2 → 3), or keep Twitch in a separate store?
- Is chat read-only enough for the first version?
- OK to be honest that Twitch video ads cannot be blocked cleanly?

## Owner's direction (round 13, 2026-12-12): later, not built yet
- Twitch **with 7TV** emotes (7TV's public API gives a channel's emote set by Twitch user id; draw them in our own chat view, never inject 7TV's extension).
- App shape: **TurboViewer itself opens to settings**. Two launcher entries that can each be switched on or off: a YouTube entry and a Twitch entry. They carry the services' real names and normal-looking icons, with a small TurboViewer badge in the corner. On Android that is one APK with two `activity-alias` launcher entries (enabled/disabled with `PackageManager.setComponentEnabledSetting`), each starting the shared client on its service; the settings entry is the main activity. Check the stores' and the services' trademark rules on names and icons before a public listing (a private build is fine).
- Order: after the YouTube client (Home, player, search, channel pages) is done.
