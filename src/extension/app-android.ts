/**
 * app-android.js (2026-12-16): TurboViewer's player and Shorts screens inside the Android app's own page (the stats page), so that page is the only one
 * drawn. app-android-prep.ts makes the screens; watch-ui.ts and shorts-ui.ts draw them; this part shows the one the app asks for (`__tvScreen`) and puts
 * the page's engine look on them. Loaded by stats.ts only in the app.
 */
import './app-android-prep.ts';
import './watch-ui.ts';
import './shorts-ui.ts';
import { mirrorEngine } from './ui-mirror.ts';
import type { UiHost } from './ui-root.ts';

type K = 'watch' | 'shorts';
type W = Window & { __tvUiHosts?: Record<K, UiHost>; __tvScreen?: (k: string) => void; __tvShortsShown?: () => void };
const w = window as unknown as W;
const hosts = w.__tvUiHosts!;
mirrorEngine(Object.values(hosts), false, true);

let shown: K | null = null;
w.__tvScreen = (k: string): void => {
  const want: K | null = k === 'watch' || k === 'shorts' ? k : null;
  if (want === shown) return;
  if (shown) hosts[shown].host.hidden = true;
  shown = want;
  document.documentElement.classList.toggle('tv-screen', !!want);
  if (!want) return;
  const host = hosts[want].host;
  host.hidden = false;
  try { host.animate(want === 'watch' ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.85,.3,1)' }); } catch { /* no animation */ }
  if (want === 'shorts') w.__tvShortsShown?.();
};
