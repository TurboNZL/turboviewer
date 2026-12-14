/**
 * TurboViewer's own player and Shorts screens on a computer (extension, www.youtube.com). The same engine pages the Android app lays over its YouTube view
 * (watch-ui.html, shorts-ui.html) are laid in an iframe over youtube.com's player. YouTube still plays the video; its own controls are hidden by the same
 * scripts the app uses (watch-page.ts, shorts-page.ts), which talk to `window.TVBridge`: here that bridge is postMessage to the iframe.
 *  - /watch: the iframe covers the window; its video hole and column follow the box of YouTube's player (watch-page.ts reports left/top/width/height).
 *  - /shorts: the iframe is only the size of the Short and is laid like a phone screen; keys (arrow down/up) drive YouTube's own page as the app's swipe does.
 * Switch: "TurboViewer's player controls" (look.ownPlayer). Unverified against real youtube.com (the sandbox cannot reach it).
 */
import type { Look } from '../core/look.ts';
import { activeVideo } from './active-video.ts';
import { startShortsPage } from './shorts-page.ts';
import { goTo } from './yt-nav.ts';

type Rt = { runtime: { getURL: (p: string) => string; sendMessage?: (m: unknown) => unknown } };
const rt = (): Rt['runtime'] => ((globalThis as unknown as { browser?: Rt }).browser ?? (globalThis as unknown as { chrome: Rt }).chrome).runtime;
type W = Window & typeof globalThis & Record<string, unknown>;
type Kind = 'watch' | 'shorts' | null;

const kindOf = (): Kind => (/^\/watch/.test(location.pathname) ? 'watch' : /^\/shorts\//.test(location.pathname) ? 'shorts' : null);

let on = false, frame: HTMLIFrameElement | null = null, mounted: Kind = null, wired = false, shortsStarted = false, posTimer = 0, lastVideo = '';
// both screens are kept once made (hidden when not used): going back to a video or a Short shows the screen at once instead of loading it again
const frames: Partial<Record<'watch' | 'shorts', HTMLIFrameElement>> = {}, ready: Partial<Record<'watch' | 'shorts', boolean>> = {};
// for the diagnostics report (takeover.ts reads it when a video's screen is slow): was each screen made, did its page load, did it say it was ready
const loads: Record<'watch' | 'shorts', number> = { watch: 0, shorts: 0 };
let why = 'not run', beforeShorts = '';
const w = window as W;
w.__tvDeskInfo = (): string => [`${why} mounted ${mounted ?? 'none'}`, ...(['watch', 'shorts'] as const).map((k) => `${frames[k] ? (frames[k]!.isConnected ? 'made' : 'gone') : 'none'} loads ${loads[k]} ${ready[k] ? 'ready' : 'not ready'}`)].join('|');

function post(fn: string, arg: string, to: HTMLIFrameElement | null | undefined = frame): void { try { to?.contentWindow?.postMessage({ tvDesk: 1, fn, arg }, '*'); } catch { /* frame gone */ } }
/** Something worth knowing in the next diagnostics report (names and numbers only; the background keeps the last few). */
function report(json: string): void {
  try { const e = JSON.parse(json) as unknown; if (e && typeof e === 'object') void Promise.resolve(rt().sendMessage?.({ type: 'desk-event', e })).catch(() => undefined); } catch { /* ignore */ }
}
// the watch page's "up next" list, seen in YouTube's own world (main-desk.ts)
let related = '';
document.addEventListener('tv-feed', (e) => {
  const j = String((e as CustomEvent).detail || '');
  if (j.length > 400_000 || j === related) return;
  related = j; if (ready.watch) post('__tvWatchRelated', j, frames.watch);
});

function wire(): void {
  if (wired) return;
  wired = true;
  // the bridge the YouTube-side scripts talk to (the Android app's TVBridge), here forwarding to the iframe
  (w as unknown as Record<string, unknown>).TVBridge = {
    watch: (j: string) => post('__tvWatchState', j), watchInfo: (j: string) => post('__tvWatchInfo', j), watchComments: (j: string) => post('__tvWatchComments', j),
    shorts: (j: string) => post('__tvShortsState', j), shortsComments: (j: string) => post('__tvShortsComments', j),
    event: report, feed: () => undefined, nav: () => undefined, mini: () => undefined, post: () => undefined,
  };
  // the queue TurboViewer's Home fills ("Add to queue", takeover.ts): when a video ends on our screen, the next one in it plays
  document.addEventListener('ended', (e) => {
    const q = w.__tvQueue as string[] | undefined, v = e.target as HTMLVideoElement | null;
    if (mounted !== 'watch' || !q?.length || !v || v.tagName !== 'VIDEO' || v !== activeVideo(document)) return;
    const next = q.shift()!;
    (w.__tvDeskLoading as ((p: string) => void) | undefined)?.(next);
    goTo(next);
    report(JSON.stringify({ e: 'queue-next', left: q.length }));
  }, true);
  // tapping an up-next card: YouTube's own page moves in the background (no new document when it can), our screen stays
  w.__tvGo = (p: string) => { if (/^\/(watch\?v=[\w-]{6,20}|shorts\/[\w-]{6,20})$/.test(p)) goTo(p); };
  window.addEventListener('message', (e) => {
    const kind = (['watch', 'shorts'] as const).find((k) => frames[k] && e.source === frames[k]!.contentWindow);
    if (!kind) return;
    const m = (e.data as { tvDeskUi?: { t?: string; j?: string; id?: string } } | null)?.tvDeskUi; if (!m) return;
    if (m.t === 'cmd' && typeof m.j === 'string' && m.j.length < 2000) {
      // the screen's own way out (desktop). From Shorts it goes back to the page the Shorts were opened from: every Short swiped past is a step in the
      // browser's history, so history.back() only went to the previous Short (round 22, owner: "didn't take me back to the right page")
      // (round 23) the corner player on a computer, like the phone's: i, the screen's Home, swipe down -> corner; tap -> back; close -> pause and leave it
      if (kind === 'watch' && /^\{"a":"(mini|home)"\}$/.test(m.j)) { enterMini(); return; }
      if (kind === 'watch' && m.j === '{"a":"expand"}') { exitMini(true); return; }
      if (kind === 'watch' && m.j === '{"a":"close"}') { activeVideo(document)?.pause(); exitMini(false); return; }
      if (/^\{"a":"(home|back)"\}$/.test(m.j)) { activeVideo(document)?.pause(); if (!m.j.includes('back')) goTo('/'); else if (kind === 'shorts') goTo(beforeShorts || '/'); else if (history.length > 1) history.back(); else goTo('/'); return; }
      const f = kind === 'shorts' ? w.__tvShortsCmd : w.__tvWatchCmd;
      if (typeof f === 'function') (f as (j: string) => void)(m.j);
    } else if (m.t === 'ready') {
      ready[kind] = true; if (kind === mounted) { w.__tvDeskReady = true; w.__tvDeskShownAt = Date.now(); }
      const to = frames[kind];
      post('__tvWatchFlags', JSON.stringify({ thumbs: true, pics: true }), to);
      if (kind === 'watch' && related) post('__tvWatchRelated', related, to);
      if (kind === mounted) post('__tvShortsShown', '', to);
      report(JSON.stringify({ e: 'desk-ready', kind, ms: Math.round(performance.now()) }));
    } else if (m.t === 'share' && typeof m.id === 'string' && /^[\w-]{6,20}$/.test(m.id)) {
      try { void navigator.clipboard.writeText(`https://youtu.be/${m.id}`); } catch { /* no clipboard here */ }
    }
  });
}

// around a Short on a computer: TurboViewer's own background with a way back, instead of YouTube's page (its side bar and top bar)
let backdrop: HTMLElement | null = null, backdropBg = '#0f0f0f';
function showBackdrop(on: boolean): void {
  if (!on) { backdrop?.remove(); backdrop = null; return; }
  if (backdrop?.isConnected) return;
  const b = document.createElement('div'); b.id = 'tv-desk-backdrop';
  b.style.cssText = `position:fixed;inset:0;z-index:2147482999;background:${backdropBg}`;
  const home = document.createElement('button'); home.type = 'button'; home.textContent = '‹  Back'; home.title = 'Back';
  home.style.cssText = 'all:unset;position:absolute;left:16px;top:14px;padding:10px 16px;border-radius:999px;background:rgba(255,255,255,.1);color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer';
  home.addEventListener('click', () => { activeVideo(document)?.pause(); goTo(beforeShorts || '/'); }); // back where the Shorts were opened from (round 22)
  b.appendChild(home);
  // the wheel beside the Short moves between Shorts too
  let wheelAt = 0;
  b.addEventListener('wheel', (e) => {
    e.preventDefault(); if (Math.abs(e.deltaY) < 30 || Date.now() - wheelAt < 700) return; wheelAt = Date.now();
    (w.__tvShortsCmd as ((j: string) => void) | undefined)?.(JSON.stringify({ a: e.deltaY > 0 ? 'next' : 'prev' }));
  }, { passive: false });
  // a child of <html>, not of YouTube's <body>: the body is hidden while our screens are up, and anything inside it with it
  document.documentElement.appendChild(b);
  backdrop = b;
}
/** The backdrop has a hole exactly where the Short plays, so YouTube's picture shows through it and nothing else of YouTube's page does. */
function holeAt(r: DOMRect | null): void {
  if (!backdrop) return;
  if (!r) { backdrop.style.clipPath = ''; return; }
  const l = Math.round(r.left), t = Math.round(r.top), rt2 = Math.round(r.right), b = Math.round(r.bottom);
  backdrop.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${l}px ${t}px, ${rt2}px ${t}px, ${rt2}px ${b}px, ${l}px ${b}px, ${l}px ${t}px)`;
}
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
function placeShorts(): void {
  if (!frame || mounted !== 'shorts') return;
  const v = activeVideo(document);
  let r = v?.getBoundingClientRect();
  // (round 23) the first Short's <video> can be 0x0 until it starts (owner: no picture until a step down and back up); the active reel's player box
  // stands in, and YouTube is told the window changed so it lays the picture out
  if (!r || r.width < 80 || r.height < 120) {
    const box = document.querySelector('ytd-reel-video-renderer[is-active] #shorts-player, ytd-reel-video-renderer[is-active] #player-container, ytd-reel-video-renderer[is-active] .player-container');
    r = box?.getBoundingClientRect();
    if (shortsNudges < 6) { shortsNudges++; window.dispatchEvent(new Event('resize')); }
  }
  wakeFirstShort(v);
  if (!r || r.width < 80 || r.height < 120) return;
  holeAt(r);
  const s = frame.style;
  s.left = Math.round(r.left) + 'px'; s.top = Math.round(r.top) + 'px'; s.width = Math.round(r.width) + 'px'; s.height = Math.round(r.height) + 'px';
}

// A screen not in use stays loaded and drawn (an iframe that is not drawn runs no animation frames and would only finish loading once shown), but invisible
// and out of the way, so opening a video or a Short shows its screen at once.
const HIDDEN = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:-1;background:transparent;color-scheme:normal;opacity:0;pointer-events:none;visibility:visible';
// While TurboViewer's video screen is up, YouTube's page is out of sight and cannot scroll; only its player shows, laid where our screen puts the video
// (owner, round 19: "I can scroll a fully functioning youtube.com with the only broken thing being the video player").
const LAYOUT_CSS = 'html.tv-desk-watch,html.tv-desk-watch body,html.tv-desk-shorts,html.tv-desk-shorts body{overflow:hidden!important}'
  + 'html.tv-desk-watch body{visibility:hidden!important}'
  + 'html.tv-desk-watch #movie_player{visibility:visible!important}'
  // YouTube's own suggestions column and comments are never seen under our screen: not drawn, so their
  // pictures and lazy loads never start (our screen reads the same data from the page's responses).
  + 'html.tv-desk-watch ytd-watch-flexy #secondary,html.tv-desk-watch ytd-watch-flexy ytd-comments,html.tv-desk-watch ytd-watch-flexy #chat-container{display:none!important}'
  // a transformed or contained parent would turn the player's fixed place into one relative to that parent (and push it off screen)
  + 'html.tv-desk-watch :has(#movie_player){transform:none!important;filter:none!important;contain:none!important;perspective:none!important;will-change:auto!important}'
  + 'html.tv-desk-watch #movie_player:not(:fullscreen){position:fixed!important;left:var(--tvp-l,0)!important;top:var(--tvp-t,56px)!important;'
  + 'width:var(--tvp-w,100vw)!important;height:var(--tvp-h,56.25vw)!important;max-width:none!important;max-height:none!important;margin:0!important;transform:none!important;z-index:2147482990!important}'
  // the corner player sits above TurboViewer's own page (takeover.ts' frame is at 2147483600)
  + 'html.tv-desk-mini #movie_player:not(:fullscreen){z-index:2147483640!important;border-radius:12px;overflow:hidden}'
  // YouTube's own mini player (its i key) is never used: ours is the corner player (round 23, owner: it showed behind and clipped into the Shorts screen)
  + 'ytd-miniplayer,.ytp-miniplayer-ui{display:none!important}';
function ensureLayoutCss(): void {
  if (document.getElementById('tv-desk-layout')) return;
  const st = document.createElement('style'); st.id = 'tv-desk-layout'; st.textContent = LAYOUT_CSS;
  (document.head ?? document.documentElement).appendChild(st);
}
/** Where the video goes on a computer: 56 px down (our bar), centred, as wide as fits while leaving room below for the title. */
function layoutPlayer(): void {
  const W = innerWidth, H = innerHeight, top = 56;
  const wd = Math.round(Math.max(240, Math.min(W - 48, 1600, Math.max(320, (H - top - 150) * 16 / 9))));
  const ht = Math.round(wd * 9 / 16), left = Math.round((W - wd) / 2);
  const r = document.documentElement.style, was = r.getPropertyValue('--tvp-w');
  r.setProperty('--tvp-l', left + 'px'); r.setProperty('--tvp-t', top + 'px'); r.setProperty('--tvp-w', wd + 'px'); r.setProperty('--tvp-h', ht + 'px');
  if (was !== wd + 'px') { try { window.dispatchEvent(new Event('resize')); } catch { /* ignore */ } } // YouTube sizes the picture to its player on a resize
}
addEventListener('resize', () => { if (mounted === 'watch' && !mini) layoutPlayer(); });

// The corner player on a computer: YouTube's page stays on the video (so it keeps playing), TurboViewer's Home comes over it and the player and our mini
// controls sit in the bottom right corner above it.
let mini = false;
function miniBox(): { l: number; t: number; wd: number; ht: number } {
  const wd = Math.round(Math.min(400, Math.max(260, innerWidth * 0.28))), ht = Math.round(wd * 9 / 16);
  return { l: innerWidth - wd - 20, t: innerHeight - ht - 20, wd, ht };
}
function placeMini(): void {
  const b = miniBox(), r = document.documentElement.style;
  r.setProperty('--tvp-l', b.l + 'px'); r.setProperty('--tvp-t', b.t + 'px'); r.setProperty('--tvp-w', b.wd + 'px'); r.setProperty('--tvp-h', b.ht + 'px');
  if (frame) frame.style.cssText = `position:fixed;left:${b.l}px;top:${b.t}px;width:${b.wd}px;height:${b.ht}px;border:0;border-radius:12px;z-index:2147483647;background:transparent;color-scheme:normal;display:block;visibility:visible;pointer-events:auto`;
  try { window.dispatchEvent(new Event('resize')); } catch { /* ignore */ }
}
// (2026-12-15, owner: the corner player could not be clicked; cause not found by reading) a click that reaches youtube.com's own document inside the
// corner box never reached our frame: it is handled here the same way (top left play/pause, top right close, elsewhere back to the full screen) and
// reported as 'mini-click-parent', so the next report says whether the frame is being bypassed
document.addEventListener('pointerup', (e) => {
  if (!mini || e.button !== 0) return;
  const b = miniBox(), x = e.clientX - b.l, y = e.clientY - b.t;
  if (x < 0 || y < 0 || x > b.wd || y > b.ht) return;
  e.preventDefault(); e.stopPropagation();
  const where = y < 46 && x < 46 ? 'toggle' : y < 46 && x > b.wd - 46 ? 'close' : 'expand';
  report(JSON.stringify({ e: 'mini-click-parent', where, on: String((e.target as Element | null)?.tagName ?? '').toLowerCase().slice(0, 30) }));
  if (where === 'toggle') { const v = activeVideo(document); if (v) { if (v.paused) void v.play().catch(() => {}); else v.pause(); } }
  else if (where === 'close') { activeVideo(document)?.pause(); exitMini(false); }
  else exitMini(true);
}, true);
function enterMini(): void {
  if (mounted !== 'watch' || mini) return;
  mini = true; document.documentElement.classList.add('tv-desk-mini');
  beforeShorts = '/';
  placeMini(); post('__tvWatchMode', 'mini');
  (w.__tvMiniApp as ((on: boolean) => void) | undefined)?.(true);
  report(JSON.stringify({ e: 'mini-enter', how: 'desk' }));
}
/** expand: back to the full video screen; otherwise the corner closes (the video was paused) and TurboViewer's page stays. */
function exitMini(expand: boolean): void {
  if (!mini) return;
  mini = false; document.documentElement.classList.remove('tv-desk-mini');
  post('__tvWatchMode', 'full');
  (w.__tvMiniApp as ((on: boolean, keep?: boolean) => void) | undefined)?.(false, !expand);
  if (expand && frame) { frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483000;background:transparent;color-scheme:normal;display:block;visibility:visible'; layoutPlayer(); }
  else if (!expand) { hide(); goTo('/'); }
  report(JSON.stringify({ e: 'mini-exit', expand }));
}
w.__tvDeskMiniExpand = () => exitMini(true);
// i on YouTube's own document (when the keyboard is not in one of our frames): our corner player, never YouTube's
window.addEventListener('keydown', (e) => {
  if (e.key !== 'i' || e.ctrlKey || e.metaKey || e.altKey || mounted !== 'watch') return;
  const t = e.target as HTMLElement | null; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (mini) exitMini(true); else enterMini();
}, true);
addEventListener('resize', () => { if (mini) { const b = miniBox(); if (frame && frame.style.width !== b.wd + 'px') placeMini(); } });

function hide(): void {
  // leaving the video screen for anything but the corner player stops the video (as on the phone), so it never plays on behind the Shorts screen
  if (mounted === 'watch' && !mini) { try { (document.querySelector('#movie_player video') as HTMLVideoElement | null)?.pause(); } catch { /* ignore */ } }
  if (mini) { mini = false; document.documentElement.classList.remove('tv-desk-mini'); (w.__tvMiniApp as ((on: boolean, keep?: boolean) => void) | undefined)?.(false, true); }
  clearInterval(posTimer); posTimer = 0; showBackdrop(false);
  if (frame) frame.style.cssText = HIDDEN;
  frame = null; mounted = null; w.__tvDeskReady = false;
  document.documentElement.classList.remove('tv-desk-watch', 'tv-desk-shorts');
}
function unmount(): void {
  hide();
  for (const k of ['watch', 'shorts'] as const) { frames[k]?.remove(); delete frames[k]; ready[k] = false; }
}
/** Both screens are loaded as soon as the switch is on (round 19: a video used to wait ~4 s on a blank page while its screen loaded). */
function make(kind: 'watch' | 'shorts'): HTMLIFrameElement {
  let f = frames[kind];
  if (f && f.isConnected) return f;
  f = document.createElement('iframe');
  f.id = 'tv-desk-' + kind; f.setAttribute('allow', 'clipboard-write; fullscreen');
  f.style.cssText = HIDDEN;
  f.addEventListener('load', () => { loads[kind]++; });
  f.src = rt().getURL(`${kind === 'watch' ? 'watch-ui' : 'shorts-ui'}.html?desk=1`);
  // a child of <html>: YouTube's <body> is hidden under TurboViewer (takeover.ts, the layout below), and a frame inside it would be hidden too (round 20)
  document.documentElement.appendChild(f);
  frames[kind] = f; ready[kind] = false;
  return f;
}
function preload(): void { make('watch'); make('shorts'); }
// TurboViewer's page asked for a video or a Short (takeover.ts): its screen shows that one's picture at once, before YouTube's page has moved
w.__tvDeskLoading = (path: string) => {
  const s = /^\/shorts\/([\w-]{6,20})$/.exec(path)?.[1], v = /^\/watch\?v=([\w-]{6,20})/.exec(path)?.[1];
  if (s && ready.shorts) post('__tvShortsLoading', s, frames.shorts);
  if (v && ready.watch) { lastVideo = v; post('__tvWatchLoading', v, frames.watch); }
};

function mount(kind: Exclude<Kind, null>): void {
  hide();
  ensureLayoutCss();
  const f = make(kind);
  // color-scheme: the same as the page inside asks for (watch-ui-page.css), or the browser paints the frame opaque over the video
  f.style.cssText = kind === 'watch'
    ? 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483000;background:transparent;color-scheme:normal;display:block;visibility:visible'
    : 'position:fixed;left:0;top:0;width:0;height:0;border:0;z-index:2147483000;background:transparent;color-scheme:normal;display:block;visibility:visible';
  frame = f; mounted = kind; w.__tvDeskReady = !!ready[kind]; w.__tvDeskShownAt = Date.now();
  document.documentElement.classList.add(kind === 'watch' ? 'tv-desk-watch' : 'tv-desk-shorts');
  // the screen comes in the way the app's screens do (owner: "page pop in animations like how mobile has it")
  try { f.animate(kind === 'watch' ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.85,.3,1)' }); } catch { /* no animation */ }
  if (kind === 'shorts') { shortsNudges = 0; shortsWake = 0; shortsMountedAt = Date.now(); showBackdrop(true); posTimer = window.setInterval(placeShorts, 250); placeShorts(); if (ready.shorts) post('__tvShortsShown', ''); }
  else { try { window.scrollTo(0, 0); } catch { /* ignore */ } layoutPlayer(); lastVideo = ''; videoChanged(); }
}
/** Another video in the same screen: its loading cover until the new video's state arrives (the old title and picture never show over the new one). */
function videoChanged(): void {
  const id = /[?&]v=([\w-]{6,20})/.exec(location.search)?.[1] ?? '';
  if (mounted !== 'watch' || !id || id === lastVideo) return;
  lastVideo = id; post('__tvWatchLoading', id);
}

/** Called with every look the page gets (and when the address changes): turns the desktop screens on or off. */
export function desktopOwn(look: Look): void {
  if (look.theme?.bg && /^#[0-9a-f]{6}$/i.test(look.theme.bg)) backdropBg = look.theme.bg;
  const want = !!look.ownPlayer && location.hostname === 'www.youtube.com';
  if (want !== on || w.__tvDeskWanted === undefined) { // the first call always decides: takeover.ts waits for a video's screen only when this says yes
    on = want;
    why = !look.ownPlayer ? 'switch off' : want ? 'on' : 'not www';
    w.__TV_OWN_WATCH = want; w.__tvDeskWanted = want; // takeover.ts keeps its cover over a video page until this screen is ready
    w.__tvDeskShorts = want;
    if (want) { wire(); preload(); if (!shortsStarted) { shortsStarted = true; w.__TV_OWN_SHORTS = true; startShortsPage(w as never, () => undefined); } }
    (w.__tvOwnShorts as ((o: boolean) => void) | undefined)?.(want);
    if (!want) unmount();
  }
  if (!on) return;
  const k = kindOf();
  // (2026-12-14) with the corner player up, TurboViewer's page is what shows (the address stays /watch): Back from Shorts goes there, not into the video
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
