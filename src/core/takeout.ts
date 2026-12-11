import type { Watch } from './model.ts';

/**
 * Google Takeout's YouTube `watch-history.json` is an array of activity entries:
 *   { header: "YouTube", title: "Watched <video title>", titleUrl: "https://www.youtube.com/watch?v=<id>",
 *     subtitles: [{ name: "<channel>", url: "https://www.youtube.com/channel/<UC...>" }], time: "<ISO>", products: ["YouTube"] }
 * It has the time a video was opened and nothing about how long it was watched, so these watches are `exact: false`.
 * Ads ("From Google Ads" in `details`), community posts, and videos Google no longer has a title for are dropped.
 * Only the JSON export is read (choose "JSON" for the History format in Takeout; the HTML export is a different, fragile format).
 */
export interface TakeoutResult { watches: Watch[]; skipped: { ads: number; noVideo: number; other: number }; total: number }

const videoIdOf = (url: string): { id: string; kind: Watch['kind'] } | null => {
  try {
    const u = new URL(url);
    if (!/(^|\.)youtube\.com$/.test(u.hostname) && u.hostname !== 'youtu.be') return null;
    if (u.hostname === 'youtu.be') { const id = u.pathname.slice(1); return /^[\w-]{11}$/.test(id) ? { id, kind: 'video' } : null; }
    const shorts = /^\/shorts\/([\w-]{11})/.exec(u.pathname);
    if (shorts) return { id: shorts[1], kind: 'short' };
    const live = /^\/live\/([\w-]{11})/.exec(u.pathname);
    if (live) return { id: live[1], kind: 'live' };
    const v = u.searchParams.get('v');
    return v && /^[\w-]{11}$/.test(v) ? { id: v, kind: 'video' } : null;
  } catch { return null; }
};

const channelIdOf = (url: string | undefined): string | null => { const m = url ? /\/channel\/(UC[\w-]{22})/.exec(url) : null; return m ? m[1] : null; };

interface Entry { header?: string; title?: string; titleUrl?: string; subtitles?: { name?: string; url?: string }[]; time?: string; products?: string[]; details?: { name?: string }[] }

export function parseTakeout(json: unknown, device = 'Takeout import', importId?: string): TakeoutResult {
  if (!Array.isArray(json)) throw new Error('This is not a Takeout watch-history.json (expected a list of entries).');
  const skipped = { ads: 0, noVideo: 0, other: 0 }, watches: Watch[] = [];
  for (const e of json as Entry[]) {
    if (!e || typeof e !== 'object') { skipped.other++; continue; }
    if (e.details?.some((d) => /google ads/i.test(d.name ?? ''))) { skipped.ads++; continue; }
    if (!e.title || !/^Watched /.test(e.title) || !e.titleUrl) { if (e.titleUrl === undefined && e.title?.startsWith('Watched')) skipped.noVideo++; else skipped.other++; continue; }
    const v = videoIdOf(e.titleUrl), ts = Date.parse(e.time ?? '');
    if (!v || Number.isNaN(ts)) { skipped.other++; continue; }
    const ch = e.subtitles?.[0];
    watches.push({ id: `tk-${ts}-${v.id}`, ts, ms: 0, exact: false, videoId: v.id, title: e.title.replace(/^Watched /, ''), channel: ch?.name ?? 'Unknown channel', channelId: channelIdOf(ch?.url), kind: v.kind, length: null, reached: null, source: 'takeout', device, ...(importId ? { importId } : {}) });
  }
  watches.sort((a, b) => a.ts - b.ts);
  return { watches, skipped, total: json.length };
}

/**
 * Takeout and the extension record the same watch twice when the history overlaps. A Takeout watch is dropped when the extension has
 * the same video within ten minutes of it (Takeout stamps the start, the extension the end, so allow for the video's length).
 */
export function dropTakeoutTwins(all: Watch[]): Watch[] {
  const byVideo = new Map<string, Watch[]>();
  for (const w of all) if (w.exact) (byVideo.get(w.videoId) ?? byVideo.set(w.videoId, []).get(w.videoId)!).push(w);
  if (!byVideo.size) return all;
  return all.filter((w) => w.exact || !(byVideo.get(w.videoId) ?? []).some((x) => w.ts >= x.ts - x.ms - 10 * 60_000 && w.ts <= x.ts + 10 * 60_000));
}

const bump = (m: Record<string, number>, k: string) => { m[k] = (m[k] ?? 0) + 1; };
/** A link with everything specific masked: host, path with ids and handles as <id>/<handle>, and the names of its query keys. */
export function urlShape(u: string | undefined): string {
  if (!u) return 'none';
  try {
    const x = new URL(u);
    const path = x.pathname.split('/').map((seg) => (/^UC[\w-]{22}$/.test(seg) ? '<id>' : /^@/.test(seg) ? '@<handle>' : /^[\w-]{11}$/.test(seg) ? '<id>' : /^[a-z]{3,10}$/.test(seg) ? seg : seg ? '…' : '')).join('/');
    const keys = [...new Set([...x.searchParams.keys()].filter((k) => /^[a-z_]{1,12}$/i.test(k)))].sort();
    return `${x.hostname.replace(/^www\./, '')}${path}${keys.length ? `?${keys.join('&')}` : ''}`.slice(0, 60);
  } catch { return 'not a link'; }
}
const SAFE = /^[\w .:/*-]{1,40}$/;
/**
 * What a Takeout file looks like, without what is in it: which keys entries have, which headers, products and detail names appear,
 * how titles start (the first word only, when it is one of a few known verbs), what a link looks like once ids are masked, and the
 * shape of the time. For diagnostics, so the importer can be checked against the real format.
 */
export function takeoutShape(json: unknown, skipped: TakeoutResult['skipped'] = { ads: 0, noVideo: 0, other: 0 }): import('./parity.ts').FileShape {
  const out = { entries: 0, keys: {}, headers: {}, products: {}, details: {}, titlePrefixes: {}, urlShapes: {}, timeShapes: {}, subtitleCounts: {}, skipped } as import('./parity.ts').FileShape;
  if (!Array.isArray(json)) return out;
  out.entries = json.length;
  for (const e of json as Entry[]) {
    if (!e || typeof e !== 'object') continue;
    for (const k of Object.keys(e)) if (SAFE.test(k)) bump(out.keys, k);
    if (typeof e.header === 'string' && SAFE.test(e.header)) bump(out.headers, e.header);
    for (const p of e.products ?? []) if (typeof p === 'string' && SAFE.test(p)) bump(out.products, p);
    for (const d of e.details ?? []) if (typeof d?.name === 'string' && SAFE.test(d.name)) bump(out.details, d.name);
    const verb = /^(Watched|Visited|Searched for|Viewed|Liked|Commented|Subscribed to|Shared)\b/.exec(e.title ?? '')?.[1];
    bump(out.titlePrefixes, verb ?? 'other');
    bump(out.urlShapes, urlShape(e.titleUrl));
    bump(out.timeShapes, (e.time ?? 'none').replace(/\d/g, '9').slice(0, 40));
    bump(out.subtitleCounts, String(e.subtitles?.length ?? 0));
  }
  return out;
}
