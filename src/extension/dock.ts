/**
 * The Android app's dock, drawn by the engine: a page of its own (dock.html) in a small WebView under the YouTube and TurboViewer views, so the bar is
 * the engine's `.bt-tabbar` in whatever UI style is chosen (Expressive's pill, Liquid Glass's floating glass bar ...), not native buttons painted in the
 * theme's colours. The app talks to it through `TVDock` (tap, height) and calls `__tvDock(screen)` to light an entry and `__tvDockTheme()` after a look
 * change (the settings page saved a new appearance in the shared localStorage).
 */
import { start } from 'turbothemes';
import { isScreen, navItems, placeIndicator, setActive, TWITCH_SCREENS, type Screen } from './shell.ts';

interface DockNative { tap?: (id: string) => void; height?: (px: number) => void; overlay?: (on: boolean) => void; ready?: () => void; appearance?: () => string }
const native = () => (globalThis as unknown as { TVDock?: DockNative }).TVDock;

const KEY = 'turboviewer.appearance';
const DEFAULT = { theme: 'system', ui: 'liquid' };
const themes = start({ persist: true, picker: false, appearance: DEFAULT, storagePrefix: 'turboviewer', fonts: 'none', source: false, autoUpdate: false, lens: () => false });

const bar = document.getElementById('dock') as HTMLElement;
const first = new URLSearchParams(location.search).get('screen');
bar.insertAdjacentHTML('beforeend', navItems('tab', isScreen(first) ? first : 'home'));
placeIndicator(bar);

/** How tall the dock needs to be: the bar plus whatever the style puts around it (Liquid Glass floats it 12 px above the edge). */
let lastH = 0;
function report(): void {
  const r = bar.getBoundingClientRect();
  const below = Math.max(0, window.innerHeight - r.bottom);
  // the WebView may still be taller than needed: measure from the bar's own top, then add what the style keeps under it
  const h = Math.ceil(r.height + Math.min(below, 24) + Math.max(0, parseFloat(getComputedStyle(bar).marginTop) || 0));
  if (h > 0 && Math.abs(h - lastH) > 1) { lastH = h; native()?.height?.(h); }
}

bar.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-screen]');
  if (!b) return;
  // light it at once (the app answers with __tvDock when the screen really changed; Home tapped twice reloads it)
  setActive(bar, b.dataset.screen as Screen);
  native()?.tap?.(b.dataset.screen!);
});

const w = window as unknown as { __tvDock?: (s: string) => void; __tvDockTheme?: () => void; __tvDockSet?: (set: string) => void };
let set = 'youtube';
const known = (s: string) => (set === 'twitch' ? TWITCH_SCREENS.some(([id]) => id === s) : isScreen(s));
w.__tvDock = (s) => setActive(bar, known(s) ? s : null);
/** (round 24) the app swaps the entries: Twitch's own dock when the Twitch entry is open, YouTube's otherwise */
w.__tvDockSet = (s) => {
  if (s !== 'twitch' && s !== 'youtube') return;
  if (s === set) return;
  set = s;
  bar.querySelectorAll('[data-screen]').forEach((b) => b.remove());
  bar.insertAdjacentHTML('beforeend', navItems('tab', null, s === 'twitch' ? TWITCH_SCREENS : undefined));
  requestAnimationFrame(() => { placeIndicator(bar); report(); });
};
/** The look the settings page chose: the app hands it over (TVDock.appearance); the shared localStorage is the second source. */
function stored(): { theme: string; ui: string } | null {
  for (const raw of [native()?.appearance?.(), localStorage.getItem(KEY)]) {
    try {
      const a = JSON.parse(raw || 'null') as { theme?: unknown; ui?: unknown } | null;
      if (a && typeof a.theme === 'string' && typeof a.ui === 'string') return { theme: a.theme, ui: a.ui };
    } catch { /* try the next */ }
  }
  return null;
}
let applied = '';
w.__tvDockTheme = () => {
  const a = stored();
  if (a && JSON.stringify(a) !== applied) { applied = JSON.stringify(a); themes.apply(a as never); }
  // Liquid Glass floats its bar: the pages run behind it (the app pulls the dock up over them)
  native()?.overlay?.((a ?? DEFAULT).ui === 'liquid');
  requestAnimationFrame(() => { placeIndicator(bar); report(); });
};
w.__tvDockTheme();

if (typeof ResizeObserver === 'function') new ResizeObserver(report).observe(bar);
window.addEventListener('resize', report);
requestAnimationFrame(() => { report(); native()?.ready?.(); });
