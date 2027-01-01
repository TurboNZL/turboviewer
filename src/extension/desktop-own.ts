/**
 * TurboViewer's own player and Shorts screens on a computer (extension, www.youtube.com; rebuilt 2026-12-15). The screens (watch-ui, shorts-ui) are
 * shadow roots in youtube.com's own document, inside TurboViewer's own <body> (host.ts, app.ts); YouTube's page is hidden and only runs behind them.
 * YouTube's real <video> element is MOVED into our screen (its `video` slot) and back when the screen closes: no iframes, no holes cut in anything.
 * The page scripts the app uses (watch-page.ts, shorts-page.ts) still drive YouTube's player and talk to `window.TVBridge`, which here calls our
 * screens directly. The corner player is the same screen made small. Switch: look.ownPlayer. Unverified against real youtube.com (the sandbox cannot reach it).
 */
import { tvOff } from './tv-off.ts';
import type { Look } from '../core/look.ts';
import { activeVideo } from './active-video.ts';
import { startShortsPage } from './shorts-page.ts';
import { goTo } from './yt-nav.ts';
import { deskPlayer } from '../core/watch-layout.ts';

type Rt = { runtime: { getURL: (p: string) => string; sendMessage?: (m: unknown) => unknown } };
const rt = (): Rt['runtime'] => ((globalThis as unknown as { browser?: Rt }).browser ?? (globalThis as unknown as { chrome: Rt }).chrome).runtime;
type W = Window & typeof globalThis & Record<string, unknown>;
type Kind = 'watch' | 'shorts' | null;

const kindOf = (): Kind => (/^\/watch/.test(location.pathname) ? 'watch' : /^\/shorts\//.test(location.pathname) ? 'shorts' : null);

let on = false, mounted: Kind = null, wired = false, shortsStarted = false, posTimer = 0, lastVideo = '';
const ready: Partial<Record<'watch' | 'shorts', boolean>> = {};
let why = 'not run', beforeShorts = '';
const w = window as W;
type Hosts = Partial<Record<'watch' | 'shorts', { host: HTMLElement }>>;
const hosts = (): Hosts | undefined => w.__tvUiHosts as Hosts | undefined;
const hostOf = (k: 'watch' | 'shorts'): HTMLElement | null => hosts()?.[k]?.host ?? null;
const isReady = (k: 'watch' | 'shorts'): boolean => !!ready[k] || !!(w.__tvUiReady as Record<string, boolean> | undefined)?.[k];
// for the diagnostics report (host.ts reads it): were the screens made, did they say they were ready, where is the video
w.__tvDeskInfo = (): string => [`${why} mounted ${mounted ?? 'none'} video ${moved ? 'ours' : 'youtube'}`, ...(['watch', 'shorts'] as const).map((k) => `${hostOf(k) ? 'made' : 'none'} ${isReady(k) ? 'ready' : 'not ready'}`)].join('|');

/** A call into one of TurboViewer's screens (watch-ui.ts, shorts-ui.ts): the same window, so a plain call. */
function post(fn: string, arg: string): void { const f = w[fn]; if (typeof f === 'function') { try { (f as (a: string) => void)(arg); } catch (e) { console.warn('[TurboViewer]', fn, e); } } }
/** Something worth knowing in the next diagnostics report (names and numbers only; the background keeps the last few). */
function report(json: string): void {
  try { const e = JSON.parse(json) as unknown; if (e && typeof e === 'object') void Promise.resolve(rt().sendMessage?.({ type: 'desk-event', e })).catch(() => undefined); } catch { /* ignore */ }
}
// the watch page's "up next" list, seen in YouTube's own world (main-desk.ts)
let related = '';
document.addEventListener('tv-feed', (e) => {
  const j = String((e as CustomEvent).detail || '');
  if (j.length > 400_000 || j === related) return;
  related = j; if (isReady('watch')) post('__tvWatchRelated', j);
});

// ---- YouTube's real <video>, moved into our screen ------------------------------------------------------------------------------------------------------
// (owner, 2026-12-15: "rip the element from the youtube.com page into the turboviewer elements") The element itself moves (YouTube's player keeps its
// reference and keeps feeding it); it goes back where it came from when our screen closes. Captions move with it, inside a box with the player's class
// so YouTube's caption styles still apply. Moving an element within a document in one go does not stop it playing.
let moved: HTMLVideoElement | null = null, movedFrom: { parent: Element; next: Node | null } | null = null;
let cc: HTMLElement | null = null, ccFrom: { parent: Element; next: Node | null } | null = null, ccBox: HTMLElement | null = null;
let pulledBack = 0;
const youtubeVideo = (k: 'watch' | 'shorts'): HTMLVideoElement | null => k === 'watch'
  ? document.querySelector<HTMLVideoElement>('#movie_player video.html5-main-video, #movie_player video')
  : document.querySelector<HTMLVideoElement>('ytd-reel-video-renderer[is-active] video, #shorts-player video, ytd-shorts video.html5-main-video') ?? activeVideo(document);
function putBack(): void {
  if (moved && movedFrom?.parent.isConnected) { try { movedFrom.parent.insertBefore(moved, movedFrom.next?.parentNode === movedFrom.parent ? movedFrom.next : null); } catch { /* the player was rebuilt */ } }
  if (moved) moved.removeAttribute('slot');
  if (cc && ccFrom?.parent.isConnected) { try { ccFrom.parent.insertBefore(cc, ccFrom.next?.parentNode === ccFrom.parent ? ccFrom.next : null); } catch { /* ignore */ } }
  ccBox?.remove(); ccBox = null;
  moved = null; movedFrom = null; cc = null; ccFrom = null;
}
/** Keeps the right video in the screen that is up: the one YouTube plays now (a new Short, a new player after an ad). */
function keepVideo(): void {
  const k = mounted, host = k ? hostOf(k) : null;
  if (!k || !host) { if (moved) putBack(); return; }
  if (moved && moved.parentElement === host) {
    // YouTube may have made a new <video> (a new player, a Short scrolled in): follow it
    const now = youtubeVideo(k);
    if (!now || now === moved) return;
  } else if (moved && moved.parentElement !== host) {
    // YouTube took it back into its own player: say so in the report (once in a while) and take it again
    if (pulledBack++ % 20 === 0) report(JSON.stringify({ e: 'video-pulled-back', kind: k, n: pulledBack }));
    moved = null;
  }
  if (moved) putBack();
  const v = youtubeVideo(k);
  if (!v || v.closest('.tv-ui-host')) return;
  movedFrom = { parent: v.parentElement!, next: v.nextSibling };
  v.slot = 'video';
  host.prepend(v);
  moved = v;
  if (k === 'watch') {
    const c = document.querySelector<HTMLElement>('#movie_player .ytp-caption-window-container');
    if (c && c.parentElement) {
      ccFrom = { parent: c.parentElement, next: c.nextSibling };
      ccBox = document.createElement('div'); ccBox.className = 'html5-video-player tv-cc'; ccBox.slot = 'cc';
      ccBox.appendChild(c); host.appendChild(ccBox); cc = c;
    }
  }
  report(JSON.stringify({ e: 'video-moved', kind: k, playing: !v.paused, ready: v.readyState }));
}

function wire(): void {
  if (wired) return;
  wired = true;
  // the bridge the YouTube-side scripts talk to (the Android app's TVBridge), here straight into our screens
  (w as unknown as Record<string, unknown>).TVBridge = {
    watch: (j: string) => post('__tvWatchState', j), watchInfo: (j: string) => post('__tvWatchInfo', j), watchComments: (j: string) => post('__tvWatchComments', j),
    shorts: (j: string) => post('__tvShortsState', j), shortsComments: (j: string) => post('__tvShortsComments', j),
    event: report, feed: () => undefined, nav: () => undefined, mini: () => undefined, post: () => undefined,
  };
  // full screen is our player screen's, with the video in it (watch-page.ts asks for this element)
  w.__tvFullEl = () => hostOf('watch');
  document.addEventListener('fullscreenchange', () => {
    const fs = !!document.fullscreenElement && document.fullscreenElement === hostOf('watch');
    if (mounted !== 'watch') return;
    post('__tvWatchMode', fs ? 'fs' : mini ? 'mini' : 'full');
    if (fs) setBox(0, 0, innerWidth, innerHeight); else if (mini) placeMini(); else layoutPlayer();
  });
  // the queue TurboViewer's Home fills ("Add to queue"): when a video ends on our screen, the next one in it plays
  document.addEventListener('ended', (e) => {
    const q = w.__tvQueue as string[] | undefined, v = e.target as HTMLVideoElement | null;
    if (mounted !== 'watch' || !q?.length || !v || v.tagName !== 'VIDEO' || v !== moved) return;
    const next = q.shift()!;
    (w.__tvDeskLoading as ((p: string) => void) | undefined)?.(next);
    goTo(next);
    report(JSON.stringify({ e: 'queue-next', left: q.length }));
  }, true);
  // tapping an up-next card: YouTube's own page moves in the background (no new document when it can), our screen stays
  w.__tvGo = (p: string) => { if (/^\/(watch\?v=[\w-]{6,20}|shorts\/[\w-]{6,20})$/.test(p)) goTo(p); };
}
// what the screens say (desk-bridge.ts): commands for YouTube's player, ready, share
w.__tvDeskUi = (kind: 'watch' | 'shorts', m: { t?: string; j?: string; id?: string }): void => {
  if (kind !== 'watch' && kind !== 'shorts') return;
  // (16 Dec, owner: replies don't load on a computer) the reply and next-page tokens YouTube hands out can run past 2,000 characters, and a
  // command that long was dropped here without a word
  if (m.t === 'cmd' && typeof m.j === 'string' && m.j.length < 16_000) {
    // the corner player on a computer: i, the screen's Home, swipe down -> corner; tap -> back; close -> pause and leave it
    if (kind === 'watch' && /^\{"a":"(mini|home)"\}$/.test(m.j)) { enterMini(); return; }
    if (kind === 'watch' && m.j === '{"a":"expand"}') { exitMini(true); return; }
    if (kind === 'watch' && m.j === '{"a":"close"}') { moved?.pause(); exitMini(false); return; }
    // the screen's own way out. From Shorts it goes back to the page the Shorts were opened from (every Short is a step in the browser's history)
    if (/^\{"a":"(home|back)"\}$/.test(m.j)) { (moved ?? activeVideo(document))?.pause(); if (!m.j.includes('back')) goTo('/'); else if (kind === 'shorts') goTo(beforeShorts || '/'); else if (history.length > 1) history.back(); else goTo('/'); return; }
    const f = kind === 'shorts' ? w.__tvShortsCmd : w.__tvWatchCmd;
    if (typeof f === 'function') (f as (j: string) => void)(m.j);
  } else if (m.t === 'ready') {
    ready[kind] = true; if (kind === mounted) { w.__tvDeskReady = true; w.__tvDeskShownAt = Date.now(); }
    post('__tvWatchFlags', JSON.stringify({ thumbs: true, pics: true }));
    if (kind === 'watch' && related) post('__tvWatchRelated', related);
    if (kind === mounted && kind === 'shorts') post('__tvShortsShown', '');
    report(JSON.stringify({ e: 'desk-ready', kind, ms: Math.round(performance.now()) }));
  }
};

let shortsNudges = 0, shortsWake = 0, shortsMountedAt = 0;
/**
 * (2026-12-14, owner: "the shorts player still doesn't display a short until the first scroll down and then back up") a resize alone did not do it:
 * YouTube only starts the first reel's player once its scroller has moved. When the Short still has no picture, the scroller is moved a pixel and
 * back (1.5 s), and if that is not enough either, the Short is stepped down and up with YouTube's own buttons (3.5 s), once per Shorts screen.
 */
function wakeFirstShort(v: HTMLVideoElement | null): void {
  const since = Date.now() - shortsMountedAt;
  const vr = v?.getBoundingClientRect();
  const showing = !!v && v.readyState >= 2 && !!vr && vr.width >= 80 && vr.height >= 120;
  if (showing) { shortsWake = 3; return; }
  if (shortsWake === 0 && since > 1500) {
    shortsWake = 1;
    const sc = document.querySelector<HTMLElement>('#shorts-inner-container, ytd-shorts #shorts-container') ?? document.scrollingElement as HTMLElement | null;
    if (sc) { const y = sc.scrollTop; sc.scrollTop = y + 2; sc.dispatchEvent(new Event('scroll')); setTimeout(() => { sc.scrollTop = y; sc.dispatchEvent(new Event('scroll')); }, 120); }
    report(JSON.stringify({ e: 'shorts-wake', how: 'scroll' }));
  } else if (shortsWake === 1 && since > 3500) {
    shortsWake = 2;
    const down = document.querySelector<HTMLElement>('#navigation-button-down button, #navigation-button-down');
    const up = () => document.querySelector<HTMLElement>('#navigation-button-up button, #navigation-button-up')?.click();
    if (down) { down.click(); setTimeout(up, 700); }
    report(JSON.stringify({ e: 'shorts-wake', how: down ? 'step' : 'none' }));
  }
}
/** The Short on screen is YouTube's; keep it laid out the size of our Shorts box so it loads the picture at that size, and wake it when it sits still. */
function placeShorts(): void {
  if (mounted !== 'shorts') return;
  const v = youtubeVideo('shorts');
  // (round 23) the first Short's <video> can be 0x0 until it starts; YouTube is told the window changed so it lays the picture out
  if ((!v || v.videoWidth === 0) && shortsNudges < 6) { shortsNudges++; window.dispatchEvent(new Event('resize')); }
  wakeFirstShort(v);
  keepVideo();
}

// While TurboViewer's video screen is up, YouTube's page is out of sight (host.ts hides its whole <body>). Its player stays laid out, at the size and
// place of our video region, so YouTube picks the quality and sizes for the real box; the <video> itself is in our screen (keepVideo).
const LAYOUT_CSS = 'html.tv-desk-watch ytd-watch-flexy #secondary,html.tv-desk-watch ytd-watch-flexy ytd-comments,html.tv-desk-watch ytd-watch-flexy #chat-container{display:none!important}'
  // a transformed or contained parent would turn the player's fixed place into one relative to that parent
  // (the parents are marked by markParents: a :has() rule here made the browser restyle half of YouTube's page on every change YouTube made to it)
  + 'html.tv-desk-watch [data-tv-up]{transform:none!important;filter:none!important;contain:none!important;perspective:none!important;will-change:auto!important}'
  + 'html.tv-desk-watch #movie_player{position:fixed!important;left:var(--tvp-l,0)!important;top:var(--tvp-t,56px)!important;'
  + 'width:var(--tvp-w,100vw)!important;height:var(--tvp-h,56.25vw)!important;max-width:none!important;max-height:none!important;margin:0!important;transform:none!important}'
  // YouTube's own mini player (its i key) is never used: ours is the corner player
  + 'ytd-miniplayer,.ytp-miniplayer-ui{display:none!important}'
  // the corner player is our watch screen made small: a box in the bottom right above TurboViewer's page
  + 'body#tv-body>#tv-watch-host.tv-corner{inset:auto!important;left:var(--tvm-l)!important;top:var(--tvm-t)!important;width:var(--tvm-w)!important;height:var(--tvm-h)!important;'
  + 'border-radius:12px;overflow:hidden;contain:strict;z-index:2147482500!important;box-shadow:0 8px 28px rgba(0,0,0,.45)}';
function ensureLayoutCss(): void {
  if (document.getElementById('tv-desk-layout')) return;
  const st = document.createElement('style'); st.id = 'tv-desk-layout'; st.textContent = LAYOUT_CSS;
  document.documentElement.appendChild(st);
}
function markParents(): void {
  for (let e = document.getElementById('movie_player')?.parentElement; e && e !== document.documentElement; e = e.parentElement) if (!e.hasAttribute('data-tv-up')) e.setAttribute('data-tv-up', '');
}
function setBox(l: number, t: number, wd: number, ht: number): void {
  const r = document.documentElement.style, was = r.getPropertyValue('--tvp-w');
  r.setProperty('--tvp-l', l + 'px'); r.setProperty('--tvp-t', t + 'px'); r.setProperty('--tvp-w', wd + 'px'); r.setProperty('--tvp-h', ht + 'px');
  if (was !== wd + 'px') { try { window.dispatchEvent(new Event('resize')); } catch { /* ignore */ } } // YouTube sizes the picture to its player on a resize
}
/** Where the video goes on a computer: left of the Up next side bar on a wide window, centred otherwise (core/watch-layout.ts, shared with watch-ui.ts). */
function layoutPlayer(): void {
  const b = deskPlayer(innerWidth, innerHeight);
  setBox(b.l, b.t, b.w, b.h);
}
addEventListener('resize', () => { if (mounted === 'watch' && !mini && !document.fullscreenElement) layoutPlayer(); else if (mini) placeMini(); });

// The corner player: our watch screen, with the video still in it, shrinks to a box in the bottom right; TurboViewer's Home shows under it.
// YouTube's page stays on the video (so it keeps playing); the address stays /watch.
let mini = false;
function miniBox(): { l: number; t: number; wd: number; ht: number } {
  const wd = Math.round(Math.min(400, Math.max(260, innerWidth * 0.28))), ht = Math.round(wd * 9 / 16);
  return { l: innerWidth - wd - 20, t: innerHeight - ht - 20, wd, ht };
}
function placeMini(): void {
  const b = miniBox(), r = document.documentElement.style;
  r.setProperty('--tvm-l', b.l + 'px'); r.setProperty('--tvm-t', b.t + 'px'); r.setProperty('--tvm-w', b.wd + 'px'); r.setProperty('--tvm-h', b.ht + 'px');
  setBox(b.l, b.t, b.wd, b.ht);
}
function enterMini(): void {
  if (mounted !== 'watch' || mini) return;
  const host = hostOf('watch');
  mini = true; document.documentElement.classList.add('tv-desk-mini');
  beforeShorts = '/';
  placeMini(); host?.classList.add('tv-corner'); post('__tvWatchMode', 'mini');
  (w.__tvMiniApp as ((on: boolean) => void) | undefined)?.(true);
  try { host?.animate([{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.85,.3,1)' }); } catch { /* no animation */ }
  report(JSON.stringify({ e: 'mini-enter', how: 'desk' }));
}
/** expand: back to the full video screen; otherwise the corner closes (the video was paused) and TurboViewer's page stays. */
function exitMini(expand: boolean): void {
  if (!mini) return;
  mini = false; document.documentElement.classList.remove('tv-desk-mini');
  hostOf('watch')?.classList.remove('tv-corner');
  post('__tvWatchMode', 'full');
  (w.__tvMiniApp as ((on: boolean, keep?: boolean) => void) | undefined)?.(false, !expand);
  if (expand) layoutPlayer();
  else { hide(); goTo('/'); }
  report(JSON.stringify({ e: 'mini-exit', expand }));
}
w.__tvDeskMiniExpand = () => exitMini(true);
// i: our corner player, never YouTube's (YouTube no longer hears trusted keys while our page is up: main-desk.ts)
window.addEventListener('keydown', (e) => {
  if (e.key !== 'i' || e.ctrlKey || e.metaKey || e.altKey || mounted !== 'watch') return;
  const t = (e.composedPath()[0] ?? e.target) as HTMLElement | null; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (mini) exitMini(true); else enterMini();
}, true);

function hide(): void {
  // leaving the video screen for anything but the corner player stops the video (as on the phone), so it never plays on behind the Shorts screen
  if (mounted && !mini) { try { (moved ?? youtubeVideo(mounted))?.pause(); } catch { /* ignore */ } }
  if (mini) { mini = false; document.documentElement.classList.remove('tv-desk-mini'); hostOf('watch')?.classList.remove('tv-corner'); (w.__tvMiniApp as ((on: boolean, keep?: boolean) => void) | undefined)?.(false, true); }
  if (document.fullscreenElement && document.fullscreenElement.classList.contains('tv-ui-host')) void document.exitFullscreen().catch(() => undefined);
  clearInterval(posTimer); posTimer = 0;
  putBack();
  for (const k of ['watch', 'shorts'] as const) { const h = hostOf(k); if (h) h.hidden = true; }
  mounted = null; w.__tvDeskReady = false;
  document.documentElement.classList.remove('tv-desk-watch', 'tv-desk-shorts');
}
// TurboViewer's page asked for a video or a Short (host.ts): its screen shows that one's picture at once, before YouTube's page has moved
w.__tvDeskLoading = (path: string) => {
  const s = /^\/shorts\/([\w-]{6,20})$/.exec(path)?.[1], v = /^\/watch\?v=([\w-]{6,20})/.exec(path)?.[1];
  if (s && isReady('shorts')) post('__tvShortsLoading', s);
  if (v && isReady('watch')) { lastVideo = v; post('__tvWatchLoading', v); }
};

let mountTries = 0;
function mount(kind: Exclude<Kind, null>): void {
  const host = hostOf(kind);
  // the screens are made by app.js, loaded a moment after this script: try again shortly
  if (!host) { if (mountTries++ < 100) setTimeout(() => { if (kindOf() === kind && mounted !== kind) mount(kind); }, 100); return; }
  hide();
  ensureLayoutCss();
  host.hidden = false;
  mounted = kind; w.__tvDeskReady = isReady(kind); w.__tvDeskShownAt = Date.now();
  document.documentElement.classList.add(kind === 'watch' ? 'tv-desk-watch' : 'tv-desk-shorts');
  // the screen comes in the way the app's screens do (owner: "page pop in animations like how mobile has it")
  try { host.animate(kind === 'watch' ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.85,.3,1)' }); } catch { /* no animation */ }
  if (kind === 'shorts') { shortsNudges = 0; shortsWake = 0; shortsMountedAt = Date.now(); placeShorts(); if (isReady('shorts')) post('__tvShortsShown', ''); }
  else { markParents(); layoutPlayer(); lastVideo = ''; videoChanged(); keepVideo(); }
  posTimer = window.setInterval(() => { if (kind === 'shorts') placeShorts(); else { markParents(); keepVideo(); } }, 250);
}
/** Another video in the same screen: its loading cover until the new video's state arrives (the old title and picture never show over the new one). */
function videoChanged(): void {
  const id = /[?&]v=([\w-]{6,20})/.exec(location.search)?.[1] ?? '';
  if (mounted !== 'watch' || !id || id === lastVideo) return;
  lastVideo = id; post('__tvWatchLoading', id);
}

/** Called with every look the page gets (and when the address changes): turns the desktop screens on or off. */
export function desktopOwn(look: Look): void {
  // (17 Dec) ?tv=off keeps YouTube's own pages in this tab until it reloads, its video page included (host.ts stays out too)
  const want = !!look.ownPlayer && location.hostname === 'www.youtube.com' && !tvOff;
  if (want !== on || w.__tvDeskWanted === undefined) { // the first call always decides: host.ts waits for a video's screen only when this says yes
    on = want;
    why = !look.ownPlayer ? 'switch off' : tvOff ? 'tv=off' : want ? 'on' : 'not www';
    w.__TV_OWN_WATCH = want; w.__tvDeskWanted = want; // host.ts keeps its loading screen over a video page until this screen is ready
    w.__tvDeskShorts = want;
    if (want) { wire(); if (!shortsStarted) { shortsStarted = true; w.__TV_OWN_SHORTS = true; startShortsPage(w as never, () => undefined); } }
    (w.__tvOwnShorts as ((o: boolean) => void) | undefined)?.(want);
    if (!want) hide();
  }
  if (!on) return;
  const k = kindOf();
  // with the corner player up, TurboViewer's page is what shows (the address stays /watch): Back from Shorts goes there, not into the video
  if (k !== 'shorts' && !/^\/shorts/.test(location.pathname)) beforeShorts = mini ? '/' : location.pathname + location.search;
  if (k !== mounted) { if (k) mount(k); else hide(); }
  videoChanged();
}

let watching = false;
/** YouTube moves between pages without loading a new document: look at the address now and then. */
export function watchDesktopOwn(getLook: () => Look): void {
  if (watching) return;
  watching = true;
  setInterval(() => desktopOwn(getLook()), 500);
}
