# Architecture

```
src/core/          pure TypeScript, no DOM, tested (test/core.test.ts)
  model.ts         Watch (one watch of one video), completion(), formatting helpers
  tracker.ts       PlayTracker: player events -> Watch records (fake clock in tests)
  stats.ts         computeStats(), select(), ranges, timeSeries()
  filter.ts        Filter (range, min length, kind, source, time of day, weekdays, text)
  insights.ts      computeInsights(): each insight guards its own data requirement
  takeout.ts       parseTakeout() for watch-history.json, dropTakeoutTwins()
  backup.ts        makeBackup / parseBackup / mergeWatches (idempotent by id), seal / unseal (AES-GCM)
src/extension/     the browser parts
  content.ts       runs on youtube.com: DOM + media events -> PlayTracker -> message to background
  background.ts    stores watches (IndexedDB), opens the stats page from the toolbar button
  db.ts            the extension's IndexedDB (watches, meta)
  stats.ts/html/css, charts.ts   the stats page (plain DOM, SVG charts, no framework)
extension/         manifest.json + generated icons (scripts/gen-icons.mjs from branding/logo.json)
scripts/build.mjs  esbuild -> dist/extension (+ zip)
test/              unit tests, e2e.mjs (real Chromium + the built extension), fixtures/synth.mjs (synthetic history)
```

## Decisions
- **Local-first, no server.** Storage is the extension's IndexedDB. The history is an append-only log of watches with stable ids, so merging
  two devices (a backup file now, a direct sync later) is a union.
- **Exact vs estimated watches.** The extension measures (`exact: true`). Takeout does not know durations (`exact: false`, `ms: 0`). Time-based
  stats only use exact watches; count-based stats use both. The UI says so wherever it matters.
- **Ads are not watching.** The player reports an ad through the `.ad-showing` class; the tracker stops its clock while one shows.
- **Reconcile, do not trust events.** The content script re-reads the `<video>` state every second; events alone miss a video already playing
  when the script attached (found by the e2e test).
- **`instanceof` does not work across a content script's isolated world.** Use `tagName`.
- **No third-party requests.** The CSP allows images only from `'self'`, `data:` and `i.ytimg.com`; thumbnails stay off unless the user opts in.

## Not built yet
Device-to-device sync (planned: WebRTC data channel paired by a code or QR, no signalling server; the encrypted backup is the always-works
fallback), an Android wrapper (TurboBox's WebView + AdBlock engine is the model), Firefox verification, a store listing.
