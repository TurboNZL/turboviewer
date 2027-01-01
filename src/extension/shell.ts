/**
 * TurboViewer's navigation, drawn with the engine's hook classes so every UI style draws it its own way: `.bt-side` + `.bt-nav` (the side bar on a
 * wide window), `.bt-tabbar` + `.bt-tab` (the phone's bottom bar), `aria-current="page"` on the chosen entry, and `.bt-ind`, the one element that some
 * styles slide to the chosen entry (Liquid Glass's lit pill). The markup follows the engine's appearance module (Layout.tsx: icon over a small label in a
 * tab, icon beside the label in the side bar); `placeIndicator` is its `useIndicator` without React.
 * Used by the extension's page (side bar and tab bar) and by the Android app's dock (its own small WebView, dock.ts).
 */
export type Screen = 'home' | 'shorts' | 'you' | 'stats' | 'settings';

/** Lucide icons (ISC licence), the set the engine's apps use, as path data for a 24×24 stroke icon. */
const ICONS: Record<string, string> = {
  home: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  shorts: '<rect width="12" height="20" x="6" y="2" rx="3"/><path d="m10.5 9 4 3-4 3z"/>',
  you: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3"/><path d="M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662"/>',
  stats: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
  'tw-home': '<path d="M21 2H3v16h5v4l4-4h5l4-4V2zM11 11V7M16 11V7"/>',
  'tw-browse': '<circle cx="12" cy="12" r="10"/><path d="m16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36z"/>',
  'tw-following': '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
};
/** (round 24) the Twitch entry's own dock: Twitch's pages in its view, then the shared Stats and Settings */
export const TWITCH_SCREENS: [string, string][] = [['tw-home', 'Home'], ['tw-browse', 'Browse'], ['tw-following', 'Following'], ['stats', 'Stats'], ['settings', 'Settings']];
export const SCREENS: [Screen, string][] = [['home', 'Home'], ['shorts', 'Shorts'], ['you', 'You'], ['stats', 'Stats'], ['settings', 'Settings']];
export const isScreen = (s: unknown): s is Screen => SCREENS.some(([id]) => id === s);

const svg = (paths: string, size: number) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

/** The entries of a bar: `tab` for the bottom bar (icon over a small label), `nav` for the side bar (icon beside the label). */
export function navItems(kind: 'tab' | 'nav', active: string | null, screens: [string, string][] = SCREENS): string {
  return screens.map(([id, label]) => kind === 'tab'
    ? `<button type="button" class="bt-tab tv-tab" data-screen="${id}"${id === active ? ' aria-current="page"' : ''}>${svg(ICONS[id], 22)}<span>${label}</span></button>`
    : `<button type="button" class="bt-nav tv-nav" data-screen="${id}"${id === active ? ' aria-current="page"' : ''}>${svg(ICONS[id], 20)}<span class="bt-label-text">${label}</span></button>`).join('');
}

/** Lights one entry without rebuilding the bar (so the styles' transitions run), then moves the indicator. */
/** Liquid Glass's band of light round the side bar moves 20 px a second, but as a CSS animation it redraws 60 times a second and was most of an idle Home's work. Held still and moved by us a pixel at a time, it looks the same. */
export function calmBelt(box: HTMLElement): void {
  if (typeof box.getAnimations !== 'function') return;
  let at = 0, last = performance.now();
  const step = () => {
    const now = performance.now(), gone = now - last;
    last = now;
    let found = false;
    // the video and Shorts screens lie over the side bar without hiding it: it stands still under them
    const html = document.documentElement.classList, covered = html.contains('tv-desk-shorts') || (html.contains('tv-desk-watch') && !html.contains('tv-desk-mini'));
    const seen = !document.hidden && !covered && box.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    for (const a of box.getAnimations({ subtree: true })) {
      if ((a as CSSAnimation).animationName !== 'lg-belt-v') continue;
      a.pause();
      if (seen) { found = true; at += gone; a.currentTime = at; }
    }
    setTimeout(step, found ? 50 : 1000);
  };
  step();
}

export function setActive(box: HTMLElement, active: string | null): void {
  box.querySelectorAll<HTMLElement>('[data-screen]').forEach((b) => { if (b.dataset.screen === active) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  placeIndicator(box);
}

/** Keeps --ind-x/-y/-w/-h/-o on the bar at the chosen entry's box, for `.bt-ind` (the engine's useIndicator). The first placement does not animate. */
export function placeIndicator(box: HTMLElement): void {
  const a = box.querySelector<HTMLElement>('[aria-current="page"]');
  box.style.setProperty('--ind-o', a ? '1' : '0');
  if (a) {
    box.style.setProperty('--ind-x', `${a.offsetLeft}px`); box.style.setProperty('--ind-y', `${a.offsetTop}px`);
    box.style.setProperty('--ind-w', `${a.offsetWidth}px`); box.style.setProperty('--ind-h', `${a.offsetHeight}px`);
  }
  if (!box.hasAttribute('data-ind-ready')) requestAnimationFrame(() => box.setAttribute('data-ind-ready', ''));
  if (!(box as HTMLElement & { _tvRo?: ResizeObserver })._tvRo && typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => placeIndicatorNow(box));
    ro.observe(box);
    (box as HTMLElement & { _tvRo?: ResizeObserver })._tvRo = ro;
  }
}
function placeIndicatorNow(box: HTMLElement): void {
  const a = box.querySelector<HTMLElement>('[aria-current="page"]');
  if (!a) return;
  box.style.setProperty('--ind-x', `${a.offsetLeft}px`); box.style.setProperty('--ind-y', `${a.offsetTop}px`);
  box.style.setProperty('--ind-w', `${a.offsetWidth}px`); box.style.setProperty('--ind-h', `${a.offsetHeight}px`);
}
