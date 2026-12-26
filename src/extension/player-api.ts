/**
 * YouTube's player API from any world. The Android app runs its page scripts in the page's own world, where YouTube's player element carries its API
 * (getAvailableQualityLevels, setPlaybackQuality, toggleSubtitles, unMute...). The extension's content scripts run in an isolated world: they see the same
 * element WITHOUT those functions (the reason quality, captions and "unmute" did nothing on youtube.com). There they ask meta.js, which runs in the page's
 * world, through a 'tv-main' event (handled at once, synchronously) and read its answer from <html data-tv-player>.
 */
export type PlayerInfo = { api: boolean; q: string; qs: string[]; cc: boolean };
type Fn = (...a: unknown[]) => unknown;
type Api = HTMLElement & Record<string, unknown>;

// a Shorts page can hold the watch page's player too, empty
export const playerEl = (doc: Document): Api | null => ((doc.location?.pathname.startsWith('/shorts') ? doc.querySelector('#shorts-player') : null) ?? doc.querySelector('#movie_player') ?? doc.querySelector('.html5-video-player')) as Api | null;
const direct = (a: Api | null): boolean => !!a && typeof a.getAvailableQualityLevels === 'function';

function askMain(doc: Document, c: Record<string, unknown>): Record<string, unknown> {
  try {
    doc.dispatchEvent(new CustomEvent('tv-main', { detail: JSON.stringify(c) }));
    return JSON.parse(doc.documentElement.getAttribute('data-tv-player') || '{}') as Record<string, unknown>;
  } catch { return {}; }
}

/** One of YouTube's page settings (ytcfg): directly where the page's world is ours (Android), through meta.js from the extension's isolated world. */
export function ytCfg(w: { ytcfg?: { get?: (k: string) => unknown; data_?: Record<string, unknown> } }, doc: Document, k: string): unknown {
  try { const v = w.ytcfg?.get ? w.ytcfg.get(k) : w.ytcfg?.data_?.[k]; if (v !== undefined) return v; } catch { /* ask the page */ }
  try { askMain(doc, { a: 'cfg' }); return (JSON.parse(doc.documentElement.getAttribute('data-tv-cfg') || '{}') as Record<string, unknown>)[k]; } catch { return undefined; }
}
export function playerInfo(doc: Document): PlayerInfo {
  const a = playerEl(doc);
  if (direct(a)) {
    const f = (k: string) => (typeof a![k] === 'function' ? (a![k] as Fn).call(a) : undefined);
    try { return { api: true, q: String(f('getPlaybackQuality') || 'auto'), qs: (f('getAvailableQualityLevels') as string[] | undefined) ?? [], cc: !!f('isSubtitlesOn') }; } catch { /* not ready */ }
  }
  if (!a) return { api: false, q: 'auto', qs: [], cc: false };
  const o = askMain(doc, { a: 'read' });
  return { api: o.api === true, q: typeof o.q === 'string' ? o.q : 'auto', qs: Array.isArray(o.qs) ? (o.qs as unknown[]).filter((x): x is string => typeof x === 'string') : [], cc: o.cc === true };
}

/** Calls one of the player's own functions (a short list: quality, captions, sound, play). */
export function playerCall(doc: Document, m: 'setPlaybackQualityRange' | 'setPlaybackQuality' | 'toggleSubtitles' | 'unMute' | 'setVolume' | 'playVideo' | 'pauseVideo' | 'seekTo', ...args: (string | number)[]): void {
  const a = playerEl(doc); if (!a) return;
  if (typeof a[m] === 'function') { try { (a[m] as Fn).apply(a, args); } catch { /* not ready */ } return; }
  askMain(doc, { a: 'call', m, args });
}

/** Moves YouTube's page to another address without loading a new document (its own navigation), when it can: true when YouTube was asked. */
export function spaNavigate(doc: Document, url: string): boolean {
  const w = doc.defaultView as (Window & { __tvSpaNav?: (u: string) => boolean }) | null;
  if (typeof w?.__tvSpaNav === 'function') return w.__tvSpaNav(url);
  return askMain(doc, { a: 'nav', url }).nav === true;
}

/**
 * Whether YouTube's own Subscribe button inside `box` says this person follows the channel; null when it does not say. Told by data or by the button's kind (a quiet one once
 * subscribed), never by its words, which are in the person's language. Seen on youtube.com, 26 Dec 2026.
 */
export function subscribed(box: ParentNode | null, channelId = ''): boolean | null {
  const old = box?.querySelector<Element & { data?: { subscribed?: unknown; channelId?: unknown } }>('ytd-subscribe-button-renderer');
  if (old?.data && typeof old.data.subscribed === 'boolean') return !channelId || old.data.channelId === channelId ? old.data.subscribed : null;
  const b = box?.querySelector('yt-subscribe-button-view-model button');
  if (!b && old) return old.hasAttribute('subscribed'); // the extension's scripts cannot see YouTube's own fields on its elements
  return !b ? null : b.className.includes('ShapeNextFilled') ? false : b.className.includes('ShapeNextTonal') ? true : null;
}
