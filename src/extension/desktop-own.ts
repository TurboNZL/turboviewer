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

type Rt = { runtime: { getURL: (p: string) => string } };
type W = Window & typeof globalThis & Record<string, unknown>;
type Kind = 'watch' | 'shorts' | null;

const kindOf = (): Kind => (/^\/watch/.test(location.pathname) ? 'watch' : /^\/shorts\//.test(location.pathname) ? 'shorts' : null);

let on = false, frame: HTMLIFrameElement | null = null, mounted: Kind = null, wired = false, shortsStarted = false, posTimer = 0, lastVideo = '';
// both screens are kept once made (hidden when not used): going back to a video or a Short shows the screen at once instead of loading it again
const frames: Partial<Record<'watch' | 'shorts', HTMLIFrameElement>> = {}, ready: Partial<Record<'watch' | 'shorts', boolean>> = {};
const w = window as W;

function post(fn: string, arg: string): void { try { frame?.contentWindow?.postMessage({ tvDesk: 1, fn, arg }, '*'); } catch { /* frame gone */ } }

function wire(): void {
  if (wired) return;
  wired = true;
  // the bridge the YouTube-side scripts talk to (the Android app's TVBridge), here forwarding to the iframe
  (w as unknown as Record<string, unknown>).TVBridge = {
    watch: (j: string) => post('__tvWatchState', j), watchInfo: (j: string) => post('__tvWatchInfo', j), watchComments: (j: string) => post('__tvWatchComments', j),
    shorts: (j: string) => post('__tvShortsState', j), shortsComments: (j: string) => post('__tvShortsComments', j),
    event: () => undefined, feed: () => undefined, nav: () => undefined, mini: () => undefined, post: () => undefined,
  };
  // tapping an up-next card
  // tapping an up-next card: YouTube's own page moves in the background (no new document when it can), our screen stays
  w.__tvGo = (p: string) => { if (/^\/(watch\?v=[\w-]{6,20}|shorts\/[\w-]{6,20})$/.test(p)) goTo(p); };
  window.addEventListener('message', (e) => {
    const kind = (['watch', 'shorts'] as const).find((k) => frames[k] && e.source === frames[k]!.contentWindow);
    if (!kind) return;
    const m = (e.data as { tvDeskUi?: { t?: string; j?: string; id?: string } } | null)?.tvDeskUi; if (!m) return;
    if (m.t === 'cmd' && typeof m.j === 'string' && m.j.length < 2000) {
      if (/^\{"a":"(home|back)"\}$/.test(m.j)) { activeVideo(document)?.pause(); m.j.includes('back') && history.length > 1 ? history.back() : goTo('/'); return; } // the screen's own way out (desktop)
      const f = kind === 'shorts' ? w.__tvShortsCmd : w.__tvWatchCmd;
      if (typeof f === 'function') (f as (j: string) => void)(m.j);
    } else if (m.t === 'ready') {
      ready[kind] = true; if (kind === mounted) w.__tvDeskReady = true;
      post('__tvWatchFlags', JSON.stringify({ thumbs: true, pics: true }));
      post('__tvShortsShown', '');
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
  const home = document.createElement('button'); home.type = 'button'; home.textContent = '‹  TurboViewer'; home.title = 'Back to TurboViewer';
  home.style.cssText = 'all:unset;position:absolute;left:16px;top:14px;padding:10px 16px;border-radius:999px;background:rgba(255,255,255,.1);color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer';
  home.addEventListener('click', () => { activeVideo(document)?.pause(); goTo('/'); });
  b.appendChild(home);
  (document.body ?? document.documentElement).appendChild(b);
  backdrop = b;
}
function placeShorts(): void {
  if (!frame || mounted !== 'shorts') return;
  const v = activeVideo(document);
  const r = v?.getBoundingClientRect();
  if (!r || r.width < 80 || r.height < 120) return;
  const s = frame.style;
  s.left = Math.round(r.left) + 'px'; s.top = Math.round(r.top) + 'px'; s.width = Math.round(r.width) + 'px'; s.height = Math.round(r.height) + 'px';
}

function hide(): void {
  clearInterval(posTimer); posTimer = 0; showBackdrop(false);
  if (frame) frame.style.display = 'none';
  frame = null; mounted = null; w.__tvDeskReady = false;
  document.documentElement.classList.remove('tv-desk-watch', 'tv-desk-shorts');
}
function unmount(): void {
  hide();
  for (const k of ['watch', 'shorts'] as const) { frames[k]?.remove(); delete frames[k]; ready[k] = false; }
}

function mount(kind: Exclude<Kind, null>): void {
  hide();
  const rt = ((globalThis as unknown as { browser?: Rt }).browser ?? (globalThis as unknown as { chrome: Rt }).chrome).runtime;
  let f = frames[kind];
  if (!f || !f.isConnected) {
    f = document.createElement('iframe');
    f.id = 'tv-desk-' + kind; f.setAttribute('allow', 'clipboard-write; fullscreen');
    f.src = rt.getURL(`${kind === 'watch' ? 'watch-ui' : 'shorts-ui'}.html?desk=1`);
    (document.body ?? document.documentElement).appendChild(f);
    frames[kind] = f; ready[kind] = false;
  }
  // color-scheme: the same as the page inside asks for (watch-ui-page.css), or the browser paints the frame opaque over the video
  f.style.cssText = kind === 'watch'
    ? 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483000;background:transparent;color-scheme:normal;display:block'
    : 'position:fixed;left:0;top:0;width:0;height:0;border:0;z-index:2147483000;background:transparent;color-scheme:normal;display:block';
  frame = f; mounted = kind; w.__tvDeskReady = !!ready[kind];
  document.documentElement.classList.add(kind === 'watch' ? 'tv-desk-watch' : 'tv-desk-shorts');
  if (kind === 'shorts') { showBackdrop(true); posTimer = window.setInterval(placeShorts, 250); placeShorts(); }
  else { lastVideo = ''; videoChanged(); }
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
  if (want !== on) {
    on = want;
    w.__TV_OWN_WATCH = want; w.__tvDeskWanted = want; // takeover.ts keeps its cover over a video page until this screen is ready
    if (want) { wire(); if (!shortsStarted) { shortsStarted = true; w.__TV_OWN_SHORTS = true; startShortsPage(w as never, () => undefined); } }
    (w.__tvOwnShorts as ((o: boolean) => void) | undefined)?.(want);
    if (!want) unmount();
  }
  if (!on) return;
  const k = kindOf();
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
