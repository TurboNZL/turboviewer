/**
 * (2026-12-16, the phone rebuild: owner, "I wanted the turboviewer page to be the only rendered one") The first part of app-android.js, loaded by the
 * stats page in the Android app (stats.ts). It makes TurboViewer's player and Shorts screens as shadow roots in THIS page, the app's own page, next to
 * Home, You, Stats and Settings. YouTube's view sits under this page and shows only its video (the player-only layout, native.js `__tvMini`); the
 * screens leave a see-through gap where the video is and draw everything else themselves. What the screens say goes to the app through `TVNative`
 * (uiReady, uiCmd, uiShare); the app hands them the video's state, its title and comments, as it did for the old overlay pages.
 */
import type { UiHost } from './ui-root.ts';
import { scopeCss } from './css-scope.ts';

declare const __WATCH_BODY__: string, __SHORTS_BODY__: string, __WATCH_CSS__: string, __SHORTS_CSS__: string;

type Native = { uiReady?: (k: string) => void; uiCmd?: (k: string, j: string) => void; uiShare?: (k: string, id: string) => void; event?: (j: string) => void };
type W = Window & { TVNative?: Native; __tvUiHosts?: Record<string, UiHost>; __tvAndroidDoc?: boolean; __tvDeskUi?: (k: string, m: Record<string, unknown>) => void };
const w = window as unknown as W;
const d = document, html = d.documentElement;
w.__tvAndroidDoc = true; // the screens' bridge (desk-bridge.ts) calls __tvDeskUi, and the screens keep their phone layout

const hostCss = d.createElement('style');
hostCss.id = 'tv-screens-css';
hostCss.textContent = ''
  + 'html>.tv-ui-host{position:fixed;inset:0;z-index:2147483000;display:block;background:transparent;contain:strict;margin:0;padding:0}'
  + 'html>.tv-ui-host[hidden]{display:none}'
  // while a screen is up, this page draws nothing else: the app makes the view see-through and the video shows in the screen's gap
  + 'html.tv-screen,html.tv-screen>body{background:transparent!important;background-image:none!important}'
  + 'html.tv-screen>body::before,html.tv-screen>body::after{display:none!important}'
  + 'html.tv-screen>body{visibility:hidden!important}'
  // the feedback toolbar plugin stays usable over the screens
  + 'html.tv-screen [class*="fb-"],html.tv-screen [class*="fb-"] *{visibility:visible!important}';
(d.head ?? html).appendChild(hostCss);

// the engine paints a background (and Liquid Glass a wallpaper on body::before) on what stands for <html> and <body>: never here, the video shows through
const SHELL = ':host{all:initial}.tv-root{position:absolute;inset:0;overflow:hidden;display:block}.tv-body{position:absolute;inset:0;margin:0}'
  + '.tv-root,.tv-body{background:transparent!important;background-image:none!important}.tv-body::before,.tv-body::after{display:none!important}';

function makeHost(kind: 'watch' | 'shorts', markup: string, css: string): UiHost {
  const host = d.createElement('div');
  host.id = `tv-${kind}-host`; host.className = 'tv-ui-host'; host.hidden = true;
  const shadow = host.attachShadow({ mode: 'open' });
  const shell = d.createElement('style'); shell.textContent = SHELL;
  const page = d.createElement('style'); page.textContent = scopeCss(css);
  const root = d.createElement('div'); root.className = 'tv-root';
  const body = d.createElement('div'); body.className = 'tv-body';
  body.innerHTML = markup; // icons are the app's own files, next to this page
  root.appendChild(body);
  shadow.append(shell, page, root);
  // a tap on a screen is the screen's own: this page's handlers (tabs, the scroll guard) do not see it
  for (const t of ['click', 'pointerdown', 'pointerup']) host.addEventListener(t, (e) => e.stopPropagation());
  html.appendChild(host);
  return { host, shadow, root, body };
}
w.__tvUiHosts = { watch: makeHost('watch', __WATCH_BODY__, __WATCH_CSS__), shorts: makeHost('shorts', __SHORTS_BODY__, __SHORTS_CSS__) };

// what the screens say (desk-bridge.ts): all of it goes to the app, which runs the app's part itself and passes the rest to the YouTube view
w.__tvDeskUi = (kind, m) => {
  if (kind !== 'watch' && kind !== 'shorts') return;
  const n = w.TVNative;
  try {
    if (m.t === 'ready') n?.uiReady?.(kind);
    else if (m.t === 'share' && typeof m.id === 'string') n?.uiShare?.(kind, m.id);
    else if (m.t === 'cmd' && typeof m.j === 'string' && m.j.length <= 16_000) n?.uiCmd?.(kind, m.j);
  } catch (e) { console.warn('[TurboViewer]', e); }
};
