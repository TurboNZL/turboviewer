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
| Phone | Firefox for Android supports extensions (to be verified); otherwise a TurboBox-style Android WebView wrapper reusing the content script and TurboBox's ad-block engine. |
| Sync | Planned: WebRTC data channel paired by code/QR (no signalling server), union merge. Encrypted backup file is the fallback. Not built. |
| Storage | The extension's IndexedDB (`src/extension/db.ts`). |
| Stats source | Adapted from TurboMusic `lib/listenStats.ts`/`statsFilter.ts` (pure, tested), for videos/channels. |
| Thumbnails | Off by default (loading them tells Google what you look at); opt-in under Data > Settings. |

## Repo layout
See `docs/development/ARCHITECTURE.md`.

## What exists and is tested
- **core** (18 tests): tracker (pauses, ads, switching videos, replay after the end, late titles, never-played), Takeout parser (videos/shorts/live, ads and removed videos dropped, twin de-dup, idempotent), stats (exact vs estimated, streaks, series), insights (guarded, no NaN), filters, backup (round trip, newer-format refusal, idempotent merge, AES-GCM seal/unseal).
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

## Session log
### 2026-12-10, first build
Scaffolded from the engine templates (LICENSE PolyForm Noncommercial, README, CLAUDE, PROJECT_BRIEF, pin, logo `eye` in `#ff4fb8`). Wrote core, extension, stats page, workflow, docs, tests. Everything in "What exists and is tested" was run in the sandbox. **Not verified:** real YouTube DOM (title/channel selectors, `.ad-showing`), Firefox, Firefox for Android, Brave, the release workflow on GitHub, the store-ready manifest (the gecko id is a placeholder).
Next: see the roadmap in `PROJECT_BRIEF.md`. The first thing worth doing with the owner is loading the built extension on real YouTube and reading History.
