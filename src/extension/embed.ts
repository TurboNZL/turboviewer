/**
 * Preview mode (24 Dec, owner: "I need the screenshot + live page viewer system ... so I can see what these things are when i come back to them"). The feedback
 * toolbar's page viewer shows a page of TurboViewer in a small frame, in the look a note was made with (src/plugins/host.ts `preview`). Such a page has
 * `tvembed` in its address: it wears that look, and it changes nothing: no setting is saved, no watch is recorded, nothing pairs, no plugin runs, no sound.
 */
export interface EmbedLook { ui?: string; theme?: string; glass?: string }
type W = Window & { __tvEmbed?: EmbedLook | null };

export function embedParam(search: string): EmbedLook | null {
  const v = new URLSearchParams(search).get('tvembed');
  if (v === null) return null;
  const out: EmbedLook = {};
  try {
    const o = JSON.parse(v || '{}') as Record<string, unknown>;
    for (const k of ['ui', 'theme', 'glass'] as const) if (typeof o[k] === 'string' && /^[\w:.-]{1,60}$/.test(o[k])) out[k] = o[k];
  } catch { /* the look in use */ }
  return out;
}
/** The look to wear, or null when this is not a preview. Kept on the window: the address changes as the page moves, and several bundles ask. */
export const embed: EmbedLook | null = (() => {
  if (typeof window === 'undefined' || typeof location === 'undefined') return null;
  const w = window as W;
  if (w.__tvEmbed === undefined) { let framed = false; try { framed = window.top !== window; } catch { framed = true; } w.__tvEmbed = framed ? embedParam(location.search) : null; }
  return w.__tvEmbed ?? null;
})();
export const embedAppearance = (saved: string | null, look: EmbedLook): string => { let o: Record<string, unknown> = {}; try { o = JSON.parse(saved ?? '{}') as Record<string, unknown>; } catch { /* none */ } return JSON.stringify({ ...o, ...look }); };

// the app's page keeps its look in the page's own localStorage, which the frame shares with the page around it: the frame gets a copy it may write to
if (embed && (window as unknown as { TVNative?: unknown }).TVNative) {
  const map = new Map<string, string>();
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; map.set(k, localStorage.getItem(k) ?? ''); } } catch { /* none */ }
  map.set('turboviewer.appearance', embedAppearance(map.get('turboviewer.appearance') ?? null, embed));
  const store = { get length() { return map.size; }, key: (i: number) => [...map.keys()][i] ?? null, getItem: (k: string) => map.get(String(k)) ?? null, setItem: (k: string, v: string) => { map.set(String(k), String(v)); }, removeItem: (k: string) => { map.delete(String(k)); }, clear: () => map.clear() };
  try { Object.defineProperty(window, 'localStorage', { value: store, configurable: true }); } catch { /* the shared one */ }
}

const APP_PAGE = /^\/assets\/web\/stats\.html/;
/** Where a page named in a note opens in a preview, here: notes from the phone name its own pages, notes from a computer youtube.com's addresses. */
export function previewPage(path: string, look: EmbedLook, inApp: boolean, base: string): { url: string; notes: string[] } {
  const notes: string[] = [], u = new URL(path, 'https://www.youtube.com');
  const tab = APP_PAGE.test(u.pathname) ? u.searchParams.get('tab') ?? 'home' : u.pathname === '/' ? 'home' : u.pathname.startsWith('/feed/you') ? u.searchParams.get('tvtab') ?? 'you' : '';
  const q = encodeURIComponent(JSON.stringify(look));
  if (inApp) {
    if (!tab) notes.push('A video or a Short cannot play in this small window on the phone, so Home is shown. The screenshot shows the page.');
    return { url: new URL(`stats.html?tab=${encodeURIComponent(tab || 'home')}&tvembed=${q}`, base).toString(), notes };
  }
  const to = !tab ? u : new URL(tab === 'home' ? '/' : tab === 'you' ? '/feed/you' : `/feed/you?tvtab=${encodeURIComponent(tab)}`, 'https://www.youtube.com');
  to.searchParams.delete('plugin'); to.searchParams.set('tvembed', JSON.stringify(look));
  return { url: to.toString(), notes };
}
