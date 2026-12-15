/**
 * own-android.js (2026-12-15, the phone on the desktop model): TurboViewer's player and Shorts screens inside the Android app's YouTube view, as on a
 * computer (desktop-own.ts). own-android-prep.ts makes the screens as shadow roots in YouTube's own document; watch-ui.ts and shorts-ui.ts draw them;
 * this part shows the right one, hides YouTube's page under it, MOVES YouTube's real <video> (and its captions) into it and back, and puts the engine's
 * look on it. The app is told the screens are ready (`TVBridge.uiReady`) and from then on stops laying its see-through overlay WebViews over YouTube's
 * page; if they never say so, the overlays stay as before. Picture in picture shows YouTube's own player as before (the video goes back for it).
 */
import './own-android-prep.ts';
import './watch-ui.ts';
import './shorts-ui.ts';
import { start } from 'turbothemes';
import { mirrorEngine } from './ui-mirror.ts';
import type { UiHost } from './ui-root.ts';

type K = 'watch' | 'shorts';
type W = Window & { __tvUiHosts?: Record<K, UiHost>; __tvUiReady?: Partial<Record<K, boolean>>; __TV_OWN_WATCH?: boolean; __TV_OWN_SHORTS?: boolean; __TV_APPEARANCE?: string;
  TVBridge?: { uiReady?: (k: string) => void }; __tvDocEvent?: (o: Record<string, unknown>) => void } & Record<string, unknown>;
const w = window as unknown as W;
const d = document, html = d.documentElement;
const hosts = w.__tvUiHosts!;
const ev = (o: Record<string, unknown>) => w.__tvDocEvent?.(o);
const post = (fn: string, arg: string): void => { const f = w[fn]; if (typeof f === 'function') { try { (f as (a: string) => void)(arg); } catch (e) { console.warn('[TurboViewer]', fn, e); } } };
const isReady = (k: K): boolean => !!w.__tvUiReady?.[k];

// ---- the engine's look -----------------------------------------------------------------------------------------------------------------------------------
// The app hands the appearance the settings page chose (`__TV_APPEARANCE`, and `__tvDocTheme()` when it changes). The engine needs <head> for its sheet,
// which the parser makes a moment after this script runs; its sheet in the document is switched off and copied into the screens (ui-mirror.ts).
let themes: ReturnType<typeof start> | null = null, applied = '';
function appearance(): { theme: string; ui: string } | null {
  try { const a = JSON.parse(String(w.__TV_APPEARANCE || 'null')) as { theme?: unknown; ui?: unknown } | null; if (a && typeof a.theme === 'string' && typeof a.ui === 'string') return { theme: a.theme, ui: a.ui }; } catch { /* none */ }
  return null;
}
function theme(): void {
  if (!d.head) return;
  if (!themes) {
    try {
      themes = start({ persist: false, picker: false, appearance: appearance() ?? { theme: 'system', ui: 'liquid' }, storagePrefix: 'turboviewer', fonts: 'none', source: false, autoUpdate: false, lens: () => false });
      mirrorEngine(Object.values(hosts), false);
    } catch (e) { ev({ e: 'doc-theme-failed', why: String((e as Error)?.name || e).slice(0, 40) }); return; }
  }
  const a = appearance();
  if (a && JSON.stringify(a) !== applied) { applied = JSON.stringify(a); try { themes.apply(a as never); } catch { /* keep the last */ } }
}
w.__tvDocTheme = theme;
w.__tvDockPad = (px: number): void => { for (const h of Object.values(hosts)) h.root.style.setProperty('--tv-dock-pad', `${Math.max(0, Math.min(200, px | 0))}px`); };
if (d.head) theme(); else d.addEventListener('DOMContentLoaded', theme, { once: true });
new MutationObserver((_r, o) => { if (d.head) { o.disconnect(); theme(); } }).observe(html, { childList: true });

// ---- YouTube's real <video>, moved into our screen --------------------------------------------------------------------------------------------------------
let mounted: K | null = null, moved: HTMLVideoElement | null = null, movedFrom: { parent: Element; next: Node | null } | null = null;
let cc: HTMLElement | null = null, ccFrom: { parent: Element; next: Node | null } | null = null, ccBox: HTMLElement | null = null;
let pulledBack = 0, loadingUntil = 0;
const ours = (v: Element): boolean => !!v.closest('.tv-ui-host');
const area = (v: HTMLVideoElement): number => { const r = v.getBoundingClientRect(); const x = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)), y = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)); return x * y; };
/** The <video> YouTube plays now: the player's on a watch page; on Shorts the one playing, else the one most in view (neighbours wait off screen). */
function youtubeVideo(k: K): HTMLVideoElement | null {
  if (k === 'watch') {
    const v = d.querySelector<HTMLVideoElement>('#movie_player video, .html5-video-player video');
    return v && !ours(v) ? v : null;
  }
  const vs = [...d.querySelectorAll<HTMLVideoElement>('video')].filter((v) => !ours(v));
  const seen = vs.map((v) => ({ v, a: area(v) })).filter((x) => x.a > innerWidth * innerHeight * 0.3);
  return seen.find((x) => !x.v.paused)?.v ?? seen.sort((p, q) => q.a - p.a)[0]?.v ?? null;
}
function putBack(): void {
  if (moved && movedFrom?.parent.isConnected) { try { movedFrom.parent.insertBefore(moved, movedFrom.next?.parentNode === movedFrom.parent ? movedFrom.next : null); } catch { /* the player was rebuilt */ } }
  if (moved) moved.removeAttribute('slot');
  if (cc && ccFrom?.parent.isConnected) { try { ccFrom.parent.insertBefore(cc, ccFrom.next?.parentNode === ccFrom.parent ? ccFrom.next : null); } catch { /* ignore */ } }
  ccBox?.remove(); ccBox = null;
  moved = null; movedFrom = null; cc = null; ccFrom = null;
}
function keepVideo(): void {
  const k = mounted, host = k ? hosts[k].host : null;
  if (!k || !host) { if (moved) putBack(); return; }
  if (moved && moved.parentElement === host) {
    const now = youtubeVideo(k);
    if (!now || now === moved) return; // still the one YouTube plays
  } else if (moved) {
    if (pulledBack++ % 20 === 0) ev({ e: 'video-pulled-back', kind: k, n: pulledBack, doc: 1 });
    moved = null; movedFrom = null;
  }
  if (moved) putBack();
  const v = youtubeVideo(k);
  if (!v || !v.parentElement) return;
  movedFrom = { parent: v.parentElement, next: v.nextSibling };
  v.slot = 'video';
  host.prepend(v);
  moved = v;
  if (k === 'watch') {
    const c = d.querySelector<HTMLElement>('#movie_player .ytp-caption-window-container, .html5-video-player .ytp-caption-window-container');
    if (c && c.parentElement && !ours(c)) {
      ccFrom = { parent: c.parentElement, next: c.nextSibling };
      ccBox = d.createElement('div'); ccBox.className = 'html5-video-player tv-cc'; ccBox.slot = 'cc';
      ccBox.appendChild(c); host.appendChild(ccBox); cc = c;
    }
  }
  ev({ e: 'video-moved', kind: k, playing: !v.paused, ready: v.readyState, doc: 1 });
}

// ---- which screen is up ---------------------------------------------------------------------------------------------------------------------------------
function want(): K | null {
  if (html.classList.contains('tv-pip')) return null; // picture in picture: YouTube's own player fills the small window (native.js), so the video goes back
  const p = location.pathname;
  const k: K | null = /^\/watch/.test(p) || Date.now() < loadingUntil ? 'watch' : /^\/shorts\//.test(p) ? 'shorts' : null;
  if (!k || !isReady(k)) return null;
  if (k === 'watch' ? w.__TV_OWN_WATCH === false : w.__TV_OWN_SHORTS === false) return null; // the switch is off, or the app gave up on the screen
  return k;
}
function show(k: K | null): void {
  if (k === mounted) return;
  if (mounted) {
    putBack();
    hosts[mounted].host.hidden = true;
    html.classList.remove('tv-doc-on', `tv-doc-${mounted}`);
  }
  mounted = k;
  if (!k) return;
  const host = hosts[k].host;
  host.hidden = false;
  html.classList.add('tv-doc-on', `tv-doc-${k}`);
  try { host.animate(k === 'watch' ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.85,.3,1)' }); } catch { /* no animation */ }
  if (k === 'shorts') post('__tvShortsShown', '');
  ev({ e: 'doc-screen', kind: k });
}
function tick(): void {
  show(want());
  keepVideo();
}
setInterval(tick, 250);
addEventListener('popstate', () => setTimeout(tick, 0));
// The app opens a video (from Home, or Up next): the screen shows its loading state at once, before YouTube's page has moved to /watch
w.__tvDocLoading = (id: string): void => {
  if (!/^[\w-]{6,20}$/.test(id)) return;
  loadingUntil = Date.now() + 9000;
  post('__tvWatchLoading', id);
  tick();
};
// The app learns again now and then that the screens are ready in this document (a ready sent while the app was still on the last document is lost)
setInterval(() => { for (const k of ['watch', 'shorts'] as const) if (isReady(k)) { try { w.TVBridge?.uiReady?.(k); } catch { /* an older app */ } } }, 1500);
w.__tvDocInfo = (): string => `mounted ${mounted ?? 'none'} video ${moved ? 'ours' : 'youtube'} pulled ${pulledBack} ready ${isReady('watch') ? 'w' : '-'}${isReady('shorts') ? 's' : '-'}`;
