/**
 * (2026-12-15, the phone on the desktop model) The first part of own-android.js, run in the Android app's YouTube view at document start, before the
 * player and Shorts screens: it makes those screens as shadow roots in YouTube's own document (as app-prep.ts does on a computer), so YouTube's real
 * <video> can be moved into them (own-android.ts) instead of a see-through WebView being laid over YouTube's page. It also routes what the screens say:
 * the player commands go straight to the page scripts in this document (watch-page.ts, shorts-page.ts), and only what the app itself does (full screen,
 * the corner player, share, opening a Short in the Shorts view, "ready") goes to the app through `TVBridge`.
 *
 * Only the player and Shorts screens live here. TurboViewer's Home, You, Stats and Settings stay in the app's own WebView: a WebView has no isolated world,
 * so anything put into YouTube's document (and any Java bridge on it) is visible to YouTube's own scripts, and the history and settings must not be.
 * The build wraps the bundle so it runs only in the top frame of m.youtube.com, and only when the app sets `__TV_OWN_DOC`.
 */
import type { UiHost } from './ui-root.ts';

declare const __WATCH_BODY__: string, __SHORTS_BODY__: string, __WATCH_CSS__: string, __SHORTS_CSS__: string;
import { scopeCss } from './css-scope.ts';

type Bridge = { uiReady?: (k: string) => void; uiCmd?: (k: string, j: string) => void; uiShare?: (k: string, id: string) => void; event?: (j: string) => void };
type W = Window & { TVBridge?: Bridge; __tvUiHosts?: Record<string, UiHost>; __tvAndroidDoc?: boolean; __tvDeskUi?: (k: string, m: Record<string, unknown>) => void;
  __tvWatchCmd?: (j: string) => void; __tvShortsCmd?: (j: string) => void; __tvLocalUi?: Record<string, (j: string) => void>; __tvDocEvent?: (o: Record<string, unknown>) => void } & Record<string, unknown>;
const w = window as unknown as W;
const d = document, html = d.documentElement;
w.__tvAndroidDoc = true;

const ev = (o: Record<string, unknown>): void => { try { w.TVBridge?.event?.(JSON.stringify(o)); } catch { /* the bridge comes later */ } };
w.__tvDocEvent = ev;

// ---- the screens ---------------------------------------------------------------------------------------------------------------------------------------
const hostCss = d.createElement('style');
hostCss.id = 'tv-doc-css';
hostCss.textContent = ''
  + 'html>.tv-ui-host{position:fixed!important;inset:0!important;z-index:2147483000!important;display:block;background:var(--bg,#0f0f0f);color:var(--fg,#eee);contain:strict;margin:0;padding:0}'
  + 'html>.tv-ui-host[hidden]{display:none!important}'
  // the real video, moved in from YouTube's player: it fills its slot whatever YouTube writes on it
  + '.tv-ui-host>video{position:absolute!important;inset:0!important;left:0!important;top:0!important;width:100%!important;height:100%!important;transform:none!important;object-fit:contain!important;margin:0!important;max-width:none!important;max-height:none!important;display:block!important;visibility:visible!important;opacity:1!important;background:#000}'
  + '#tv-shorts-host>video{object-fit:cover!important}'
  + '.tv-ui-host>.tv-cc{position:absolute!important;inset:0!important;pointer-events:none;background:transparent!important;overflow:hidden}'
  // YouTube's page is out of sight while one of our screens is up (it still runs and stays laid out, so its player picks sizes and qualities as usual)
  + 'html.tv-doc-on>body{visibility:hidden!important}'
  // what YouTube shows under its player on a watch page is never seen: not laid out, so it loads no pictures for itself
  + 'html.tv-doc-watch ytm-single-column-watch-next-results-renderer,html.tv-doc-watch ytm-item-section-renderer[section-identifier=comment-item-section]{display:none!important}'
  // the corner player (native.js puts tv-mini on <html>): the app shows the top strip of this view in a small window, so the screen becomes that strip
  + 'html.tv-mini>#tv-watch-host{bottom:auto!important;height:calc(100vw * 9 / 16)!important;background:#000}';
html.appendChild(hostCss);

const SHELL: Record<string, string> = {
  watch: ':host{all:initial}.tv-root{position:absolute;inset:0;overflow:hidden;display:block}.tv-body{position:absolute;inset:0;margin:0}'
    + 'slot[name=video],slot[name=cc]{position:absolute;inset:0;display:block}slot[name=cc]{pointer-events:none;z-index:1}',
  // on a phone the Short fills the window, as YouTube's own did
  shorts: ':host{all:initial}.tv-root{position:absolute;inset:0;overflow:hidden;display:block}.tv-body{position:absolute;inset:0;margin:0}slot[name=video]{position:absolute;inset:0;display:block}',
};

function makeHost(kind: 'watch' | 'shorts', markup: string, css: string): UiHost {
  const host = d.createElement('div');
  host.id = `tv-${kind}-host`; host.className = 'tv-ui-host'; host.hidden = true;
  const shadow = host.attachShadow({ mode: 'open' });
  const shell = d.createElement('style'); shell.textContent = SHELL[kind];
  const page = d.createElement('style'); page.textContent = scopeCss(css);
  const root = d.createElement('div'); root.className = 'tv-root';
  const body = d.createElement('div'); body.className = 'tv-body';
  // icons are the app's own files, served under the app's asset address (the same one the overlay pages used)
  body.innerHTML = markup.replace(/\b(src|href)="(icons\/[^"]+)"/g, (_m, a: string, p: string) => `${a}="https://appassets.androidplatform.net/assets/web/${p}"`);
  root.appendChild(body);
  shadow.append(shell, page, root);
  const slotIn = (id: string, names: string[]) => { const at = shadow.getElementById(id); for (const n of [...names].reverse()) { const s = d.createElement('slot'); s.name = n; at?.prepend(s); } };
  if (kind === 'watch') slotIn('vid', ['video', 'cc']); else slotIn('stage', ['video']);
  // touches on our screens are ours: YouTube's own gesture handlers on the document do not see them
  for (const t of ['touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointerup', 'click', 'wheel']) host.addEventListener(t, (e) => e.stopPropagation());
  html.appendChild(host);
  return { host, shadow, root, body };
}
w.__tvUiHosts = { watch: makeHost('watch', __WATCH_BODY__, __WATCH_CSS__), shorts: makeHost('shorts', __SHORTS_BODY__, __SHORTS_CSS__) };

// ---- what the screens say (desk-bridge.ts calls this in place of the overlay pages' TVWatch / TVShorts) ------------------------------------------------
// the app's part: full screen, the corner player, a Short from Up next (it opens in the Shorts view), and the Shorts step animation
const APP_WATCH = /^(full|mini|expand|close)$/;
w.__tvDeskUi = (kind, m) => {
  if (kind !== 'watch' && kind !== 'shorts') return;
  const b = w.TVBridge;
  if (m.t === 'ready') { try { b?.uiReady?.(kind); } catch { /* an older app */ } return; }
  if (m.t === 'share' && typeof m.id === 'string') { try { b?.uiShare?.(kind, m.id); } catch { /* ignore */ } return; }
  if (m.t !== 'cmd' || typeof m.j !== 'string' || m.j.length > 2000) return;
  let o: { a?: unknown; path?: unknown } = {};
  try { o = JSON.parse(m.j) as typeof o; } catch { return; }
  const a = String(o.a ?? '');
  if (kind === 'watch') {
    if (APP_WATCH.test(a) || (a === 'open' && /^\/shorts\/[\w-]{6,20}$/.test(String(o.path ?? '')))) { try { b?.uiCmd?.(kind, m.j); } catch { /* ignore */ } return; }
    w.__tvWatchCmd?.(m.j);
  } else {
    if (a === 'next' || a === 'prev') { try { b?.uiCmd?.(kind, m.j); } catch { /* ignore */ } } // the app slides the picture
    w.__tvShortsCmd?.(m.j);
  }
};
// what the page scripts publish (watch-page.ts, shorts-page.ts) reaches the screens here directly; the app still hears the video's state for its own part
const call = (fn: string) => (j: string): void => { const f = w[fn]; if (typeof f === 'function') { try { (f as (a: string) => void)(j); } catch (e) { console.warn('[TurboViewer]', fn, e); } } };
w.__tvLocalUi = {
  watch: call('__tvWatchState'), watchInfo: call('__tvWatchInfo'), watchComments: call('__tvWatchComments'),
  shorts: call('__tvShortsState'), shortsComments: call('__tvShortsComments'),
};
