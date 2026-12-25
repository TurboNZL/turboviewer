/**
 * Feeds as our own lists (step 2 of docs/native-plan.md): turns the JSON YouTube's page receives for Home, Subscriptions, Search and channel
 * pages into plain cards that our own page draws. `extension/meta.js` sees every such response (JSON.parse, Response.json); the app's page
 * script hands each one to `parseFeed`.
 *
 * YouTube's renderers change names often (2024-2026: videoWithContextRenderer -> lockupViewModel, reelItemRenderer -> shortsLockupViewModel),
 * so this does not follow fixed paths: it walks the whole response and recognises any card-like renderer wherever it sits, and counts every
 * renderer name it passes so the diagnostics report can say what it missed. The shapes below were written from public knowledge of YouTube's
 * InnerTube responses and are NOT yet confirmed against the mobile site (the sandbox cannot reach youtube.com): the owner's report confirms.
 * Pure: no DOM, no network. Card text stays on the device (it is never put in a report).
 */
import { shortCount } from './numbers.ts';
export type CardKind = 'video' | 'short' | 'live' | 'playlist';
export interface FeedCard {
  id: string; kind: CardKind; title: string; channel: string; channelId: string;
  /** "12:34" as YouTube shows it ('' when unknown or live) */
  length: string; views: string; age: string;
  /** a picture address on YouTube's image host, or '' */
  thumb: string;
  /** the channel's picture on YouTube's avatar hosts (yt3.ggpht.com, yt3.googleusercontent.com), or '' */
  avatar: string;
  /** which renderer it came from (diagnostics) */
  from: string;
  /** YouTube's own feedback tokens from the card's menu (round 23): "Not interested" and "Don't recommend channel", when the card offers them */
  ni?: string; nc?: string;
}
export interface FeedParse { cards: FeedCard[]; more: boolean; append: boolean; renderers: Record<string, number> }

type O = Record<string, unknown>;
const isObj = (v: unknown): v is O => !!v && typeof v === 'object' && !Array.isArray(v);
const get = (o: unknown, ...path: (string | number)[]): unknown => {
  let v: unknown = o;
  for (const p of path) { if (v === null || typeof v !== 'object') return undefined; v = (v as Record<string | number, unknown>)[p]; }
  return v;
};

/** Text in any of YouTube's forms: "x", { simpleText }, { runs: [{ text }] }, { content } (view models). */
export function text(v: unknown): string {
  if (typeof v === 'string') return v.trim();
  if (!isObj(v)) return '';
  if (typeof v.simpleText === 'string') return v.simpleText.trim();
  if (typeof v.content === 'string') return v.content.trim();
  if (Array.isArray(v.runs)) return v.runs.map((r) => (isObj(r) && typeof r.text === 'string' ? r.text : '')).join('').trim();
  return '';
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const LIST_ID = /^[A-Za-z0-9_-]{10,64}$/;
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
const LENGTH = /^\d{1,3}(:\d{2}){1,2}$/;

/** The largest picture on YouTube's image hosts from a thumbnails/sources list, query kept (the address needs it for some sizes). */
export function bestThumb(list: unknown): string {
  if (!Array.isArray(list)) return '';
  let best = '', w = -1;
  for (const t of list) {
    if (!isObj(t) || typeof t.url !== 'string') continue;
    const url = t.url.startsWith('//') ? `https:${t.url}` : t.url;
    if (!/^https:\/\/i\d?\.ytimg\.com\//.test(url)) continue;
    const width = typeof t.width === 'number' ? t.width : 0;
    if (width > w) { best = url; w = width; }
  }
  return best;
}

/** The first value under `key` anywhere inside `o` (bounded), for fields whose path moves between versions. */
function find(o: unknown, key: string, test: (v: unknown) => boolean, depth = 12): unknown {
  if (depth < 0 || o === null || typeof o !== 'object') return undefined;
  if (Array.isArray(o)) { for (const x of o) { const r = find(x, key, test, depth - 1); if (r !== undefined) return r; } return undefined; }
  const rec = o as O;
  if (key in rec && test(rec[key])) return rec[key];
  for (const k in rec) { const r = find(rec[k], key, test, depth - 1); if (r !== undefined) return r; }
  return undefined;
}
/** Every string anywhere inside `o` (bounded), for a length badge whose place moves. */
function strings(o: unknown, out: string[] = [], depth = 12): string[] {
  if (depth < 0 || out.length > 200) return out;
  if (typeof o === 'string') out.push(o);
  else if (Array.isArray(o)) for (const x of o) strings(x, out, depth - 1);
  else if (isObj(o)) for (const k in o) strings(o[k], out, depth - 1);
  return out;
}
const isShortNav = (o: unknown) => find(o, 'reelWatchEndpoint', isObj, 8) !== undefined || strings(o, [], 8).some((s) => s.startsWith('/shorts/'));
const liveIn = (o: unknown) => strings(o, [], 10).some((s) => /(^|_)LIVE(_NOW)?($|_)/.test(s) && !/UPCOMING/.test(s));
const channelIdIn = (o: unknown) => { const v = find(o, 'browseId', (x) => typeof x === 'string' && CHANNEL_ID.test(x)); return typeof v === 'string' ? v : ''; };
const lengthIn = (o: unknown) => strings(o).find((s) => LENGTH.test(s.trim()))?.trim() ?? '';

/** Old-style renderers: videoWithContextRenderer (mobile), videoRenderer, compactVideoRenderer, gridVideoRenderer, playlistVideoRenderer. */
const AVATAR_HOST = /^https:\/\/yt3\.(ggpht|googleusercontent)\.com\//;
/** The largest channel picture anywhere inside `o` (a channelThumbnail, or a lockup's avatar view model), on YouTube's avatar hosts only. */
export function avatarIn(o: unknown, depth = 10): string {
  let best = '', w = -1;
  const walk = (x: unknown, d: number): void => {
    if (d < 0 || x === null || typeof x !== 'object') return;
    if (Array.isArray(x)) { for (const y of x) walk(y, d - 1); return; }
    const rec = x as O;
    if (typeof rec.url === 'string') {
      const url = rec.url.startsWith('//') ? `https:${rec.url}` : rec.url;
      const width = typeof rec.width === 'number' ? rec.width : 0;
      if (AVATAR_HOST.test(url) && width > w) { best = url; w = width; }
    }
    for (const k in rec) walk(rec[k], d - 1);
  };
  walk(o, depth);
  return best;
}

function fromVideoRenderer(r: O, from: string): FeedCard | null {
  const id = typeof r.videoId === 'string' ? r.videoId : '';
  if (!VIDEO_ID.test(id)) return null;
  const byline = r.shortBylineText ?? r.longBylineText ?? r.ownerText;
  const length = text(r.lengthText) || lengthIn(r.thumbnailOverlays);
  const short = isShortNav(r.navigationEndpoint);
  const live = !short && !length && (liveIn(r.badges) || liveIn(r.thumbnailOverlays));
  return {
    id, kind: short ? 'short' : live ? 'live' : 'video', title: text(r.headline) || text(r.title), channel: text(byline), channelId: channelIdIn(byline) || channelIdIn(r.channelThumbnail),
    length, views: text(r.shortViewCountText) || text(r.viewCountText) || viewsIn(r), age: text(r.publishedTimeText), thumb: bestThumb(get(r, 'thumbnail', 'thumbnails')), avatar: avatarIn(r.channelThumbnail ?? r.channelThumbnailSupportedRenderers), from,
  };
}

/** A view count written anywhere in the card ("1.2M views", "3,401 watching"), for cards whose rows do not hold it where expected. */
export function viewsIn(r: unknown): string {
  const all = strings(r, [], 10);
  const short = all.find((s) => s.length < 40 && /^[\d.,\s]+[KMBkmb]?\s*(views?|watching)\b/i.test(s.trim()))?.trim();
  if (short) return short;
  // the accessible description ("Title by Channel 1.2 million views 1 day ago 11 minutes") carries the count when the visible rows do not (desktop cards)
  const unit: Record<string, string> = { thousand: 'K', million: 'M', billion: 'B', k: 'K', m: 'M', b: 'B' };
  for (const s of all) {
    if (s.length < 40 || s.length > 600) continue;
    const m = /(?:^|\s)(\d[\d,.]*)\s*(thousand|million|billion|[KMBkmb])?\s*(views?|watching)\b/i.exec(s);
    if (m) return `${m[1]}${m[2] ? (unit[m[2].toLowerCase()] ?? '') : ''} ${m[3]!.toLowerCase()}`.trim();
  }
  return '';
}

/** lockupViewModel (the 2025+ card on both sites): videos and playlists. */
function fromLockup(r: O, from: string): FeedCard | null {
  const type = typeof r.contentType === 'string' ? r.contentType : '';
  const id = typeof r.contentId === 'string' ? r.contentId : '';
  const meta = get(r, 'metadata', 'lockupMetadataViewModel');
  const rows = get(meta, 'metadata', 'contentMetadataViewModel', 'metadataRows');
  const parts: string[][] = Array.isArray(rows) ? rows.map((row) => { const p = get(row, 'metadataParts'); return Array.isArray(p) ? p.map((x) => text(get(x, 'text'))).filter(Boolean) : []; }) : [];
  const flat = parts.flat();
  // (24 Dec, seen on youtube.com) the count is now "10M" beside a play icon: "10 million views" is only in the part's accessible label
  const counted = (Array.isArray(rows) ? rows : []).flatMap((row) => { const p = get(row, 'metadataParts'); return Array.isArray(p) ? p : []; })
    .find((x) => typeof get(x, 'accessibilityLabel') === 'string' && /\bviews?\b|\bwatching\b/i.test(String(get(x, 'accessibilityLabel'))));
  const count = text(get(counted, 'text')), word = /\bwatching\b/i.test(String(get(counted, 'accessibilityLabel') ?? '')) ? 'watching' : 'views';
  const views = flat.find((s) => /\bviews?\b|\bwatching\b/i.test(s)) ?? (/^[\d.,]+\s?[KMB]?$/i.test(count) ? `${count} ${word}` : viewsIn(r));
  const age = flat.find((s) => /\bago\b|^Streamed|^Premiere/i.test(s)) ?? '';
  const first = parts[0]?.[0] ?? '', channel = first && (first === count || first === views || first === age) ? '' : first; // (a channel's own page: its cards start with the views)
  const thumb = bestThumb(get(r, 'contentImage', 'thumbnailViewModel', 'image', 'sources')) || bestThumb(find(r.contentImage, 'sources', Array.isArray));
  const title = text(get(meta, 'title'));
  const avatar = avatarIn(get(meta, 'image'));
  if (type.includes('PLAYLIST') || type.includes('MIX')) {
    return LIST_ID.test(id) ? { id, kind: 'playlist', title, channel, channelId: channelIdIn(meta), length: '', views: '', age: '', thumb, avatar, from } : null;
  }
  const vid = VIDEO_ID.test(id) ? id : (() => { const v = find(r, 'videoId', (x) => typeof x === 'string' && VIDEO_ID.test(x)); return typeof v === 'string' ? v : ''; })();
  if (!vid || (type && !type.includes('VIDEO'))) return null;
  const length = lengthIn(r.contentImage);
  const short = isShortNav(r.rendererContext);
  const live = !short && !length && liveIn(r.contentImage);
  return { id: vid, kind: short ? 'short' : live ? 'live' : 'video', title, channel, channelId: channelIdIn(meta), length, views, age, thumb, avatar, from };
}

/** shortsLockupViewModel (2024+) and reelItemRenderer (older): Shorts in shelves and grids. */
function fromShort(r: O, from: string): FeedCard | null {
  const nav = find(r, 'reelWatchEndpoint', isObj);
  let id = typeof get(nav, 'videoId') === 'string' ? (get(nav, 'videoId') as string) : typeof r.videoId === 'string' ? r.videoId : '';
  if (!VIDEO_ID.test(id) && typeof r.entityId === 'string') id = r.entityId.replace(/^shorts-shelf-item-/, '');
  if (!VIDEO_ID.test(id)) return null;
  return {
    id, kind: 'short', title: text(get(r, 'overlayMetadata', 'primaryText')) || text(r.headline), channel: '', channelId: '', length: '',
    views: text(get(r, 'overlayMetadata', 'secondaryText')) || text(r.viewCountText) || viewsIn(r), age: '',
    // 2025+: the picture moved under thumbnailViewModel; any `sources` list in the card is the last resort (the UI falls back to the Short's own vertical frame)
    thumb: bestThumb(get(r, 'thumbnail', 'sources')) || bestThumb(get(r, 'thumbnail', 'thumbnails')) || bestThumb(find(r.thumbnail, 'sources', Array.isArray)) || bestThumb(find(r.thumbnailViewModel, 'sources', Array.isArray)) || bestThumb(find(r, 'sources', Array.isArray)), avatar: '', from,
  };
}

/** playlistRenderer / compactPlaylistRenderer (older playlist cards). */
function fromPlaylist(r: O, from: string): FeedCard | null {
  const id = typeof r.playlistId === 'string' ? r.playlistId : '';
  if (!LIST_ID.test(id)) return null;
  const byline = r.shortBylineText ?? r.longBylineText;
  return { id, kind: 'playlist', title: text(r.title), channel: text(byline), channelId: channelIdIn(byline), length: '', views: '', age: '', thumb: bestThumb(get(r, 'thumbnail', 'thumbnails')) || bestThumb(find(r.thumbnails, 'thumbnails', Array.isArray)), avatar: '', from };
}

const CARD: Record<string, (r: O, from: string) => FeedCard | null> = {
  videoWithContextRenderer: fromVideoRenderer, videoRenderer: fromVideoRenderer, compactVideoRenderer: fromVideoRenderer, gridVideoRenderer: fromVideoRenderer, playlistVideoRenderer: fromVideoRenderer,
  lockupViewModel: fromLockup, shortsLockupViewModel: fromShort, reelItemRenderer: fromShort, playlistRenderer: fromPlaylist, compactPlaylistRenderer: fromPlaylist,
};
/** Never cards and never walked into: ads, and the parts of a response that are not the page's content. */
const SKIP = /^(adSlotRenderer|promotedSparklesWebRenderer|promotedVideoRenderer|inFeedAdLayoutRenderer|displayAdRenderer|adSlot|adPlacements|playerAds|responseContext|frameworkUpdates|playerResponse|microformat|topbar|header|trackingParams)$/;
/** A renderer name: camelCase letters ending in Renderer or ViewModel (never an id: ids have digits, - or _). */
export const RENDERER = /^[a-z][a-zA-Z]{2,60}(Renderer|ViewModel)$/;

const TOKEN = /^[A-Za-z0-9_\-=%+/]{20,2000}$/;
/** The card menu's feedback tokens: an item's label or icon says which (NOT_INTERESTED / "Not interested", REMOVE / "Don't recommend channel"). */
export function feedbackTokens(card: unknown): { ni?: string; nc?: string } {
  const out: { ni?: string; nc?: string } = {};
  let budget = 4000;
  const label = (o: O): string => {
    const t = o.title, x = o.text, ic = o.icon;
    const s = isObj(t) && typeof t.content === 'string' ? t.content : isObj(x) && typeof x.simpleText === 'string' ? x.simpleText : isObj(x) && Array.isArray(x.runs) && isObj(x.runs[0]) && typeof x.runs[0].text === 'string' ? x.runs[0].text : '';
    const icon = isObj(ic) && typeof ic.iconType === 'string' ? ic.iconType : '';
    return `${icon} ${s}`.trim();
  };
  const walk = (v: unknown, hint: string, depth: number): void => {
    if (budget-- <= 0 || depth > 40 || v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) { for (const x of v) walk(x, hint, depth + 1); return; }
    const o = v as O, own = label(o) || hint;
    const fe = o.feedbackEndpoint;
    if (isObj(fe) && typeof fe.feedbackToken === 'string' && TOKEN.test(fe.feedbackToken)) {
      if (/NOT_INTERESTED|not interested/i.test(own) && !out.ni) out.ni = fe.feedbackToken;
      else if (/\bREMOVE\b|recommend.{0,12}channel/i.test(own) && !out.nc) out.nc = fe.feedbackToken;
    }
    for (const k in o) walk(o[k], own, depth + 1);
  };
  walk(card, '', 0);
  return out;
}

const CONTINUES = /^continuationItem(Renderer|ViewModel)$/;
/** The token that asks for the next part of a page's list, or ''. A video page has several (comments, panels): only its suggestions' one counts. */
export function nextToken(json: unknown): string {
  let out = '', budget = 100_000;
  const walk = (v: unknown, depth: number): void => {
    if (!v || typeof v !== 'object' || --budget < 0 || depth > 60) return;
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    for (const k in v as O) {
      const x = (v as O)[k];
      if (k === 'engagementPanels' || SKIP.test(k)) continue;
      if (CONTINUES.test(k)) { const t = find(x, 'token', (y) => typeof y === 'string' && /^[\w%=-]{10,8000}$/.test(y)); if (typeof t === 'string') out = t; continue; }
      walk(x, depth + 1);
    }
  };
  const side = get(json, 'contents', 'twoColumnWatchNextResults', 'secondaryResults');
  if (side) { walk(side, 0); return out; }
  const parts = get(json, 'contents', 'singleColumnWatchNextResults', 'results', 'results', 'contents'); // the phone's page: one column, the suggestions are the part with the most cards
  if (Array.isArray(parts)) {
    let best: unknown = null, n = 0;
    for (const p of parts) { const c = parseFeed(p).cards.length; if (c > n) { n = c; best = p; } }
    walk(best, 0); return out;
  }
  walk(json, 0);
  return out;
}

/** Cards in a YouTube response, in page order, without duplicates. `append` says it continues the previous page (scrolling). */
export function parseFeed(json: unknown, maxNodes = 200_000): FeedParse {
  const cards: FeedCard[] = [], seen = new Set<string>(), renderers: Record<string, number> = {};
  let more = false, budget = maxNodes;
  const walk = (v: unknown, depth: number): void => {
    if (budget-- <= 0 || depth > 60 || v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    for (const k in v as O) {
      const val = (v as O)[k];
      if (SKIP.test(k)) continue;
      if (RENDERER.test(k)) renderers[k] = (renderers[k] ?? 0) + 1;
      if (CONTINUES.test(k)) { more = true; continue; }
      const make = CARD[k];
      if (make && isObj(val)) {
        const c = make(val, k);
        if (c) { c.views = shortCount(c.views); const fb = feedbackTokens(val); if (fb.ni) c.ni = fb.ni; if (fb.nc) c.nc = fb.nc; }
        if (c) { const key = `${c.kind === 'playlist' ? 'p' : 'v'}:${c.id}`; if (!seen.has(key)) { seen.add(key); cards.push(c); } continue; }
      }
      walk(val, depth + 1);
    }
  };
  walk(json, 0);
  const o = isObj(json) ? json : {};
  const append = o.contents === undefined && (o.onResponseReceivedActions !== undefined || o.onResponseReceivedCommands !== undefined || o.onResponseReceivedEndpoints !== undefined || o.continuationContents !== undefined);
  return { cards, more, append, renderers };
}

/** The pages whose data is a feed of cards. */
export type FeedPage = 'home' | 'subscriptions' | 'search' | 'channel' | 'watch' | 'playlist' | 'history' | 'playlists';
export const FEED_PAGES: readonly FeedPage[] = ['home', 'subscriptions', 'search', 'channel', 'watch', 'playlist', 'history', 'playlists'];
export function feedPageOf(path: string): FeedPage | null {
  if (path === '/' || path === '') return 'home';
  if (path.startsWith('/feed/subscriptions')) return 'subscriptions';
  if (path.startsWith('/feed/history')) return 'history';
  if (path.startsWith('/feed/playlists')) return 'playlists';
  if (path.startsWith('/results')) return 'search';
  if (path.startsWith('/playlist')) return 'playlist'; // Watch later, Liked videos and other lists as our own screen (round 23)
  if (path.startsWith('/watch')) return 'watch'; // the videos YouTube suggests beside the one playing (round 15: our own watch screen)
  if (path.startsWith('/@') || path.startsWith('/channel/') || path.startsWith('/c/') || path.startsWith('/user/')) return 'channel';
  return null;
}

/** Which feed page a response belongs to, from the response itself (an SPA response arrives before the address changes); null when it does not say. */
export function pageOfResponse(json: unknown): FeedPage | null {
  if (!isObj(json)) return null;
  const id = get(json, 'endpoint', 'browseEndpoint', 'browseId');
  if (id === 'FEwhat_to_watch') return 'home';
  if (id === 'FEsubscriptions') return 'subscriptions';
  if (id === 'FEhistory') return 'history';
  if (id === 'FEplaylist_aggregation') return 'playlists';
  if (typeof id === 'string' && /^VL[\w-]{2,64}$/.test(id)) return 'playlist';
  if (typeof id === 'string' && CHANNEL_ID.test(id)) return 'channel';
  if (json.estimatedResults !== undefined || get(json, 'endpoint', 'searchEndpoint') !== undefined) return 'search';
  return null;
}

/** The YouTube path a card opens. */
export function cardPath(c: Pick<FeedCard, 'id' | 'kind'>): string {
  return c.kind === 'short' ? `/shorts/${c.id}` : c.kind === 'playlist' ? `/playlist?list=${c.id}` : `/watch?v=${c.id}`;
}

/** What the diagnostics report may say about a parsed feed: counts and renderer names only (no titles, channels or ids). */
export interface FeedInfo {
  cards: number; kinds: Record<CardKind, number>; missing: Record<'title' | 'channel' | 'channelId' | 'length' | 'thumb' | 'avatar', number>;
  from: Record<string, number>; renderers: Record<string, number>; more: boolean; source: string; pageBy: string; responses: number; appends: number;
}
/** source: where the first data came from (initial = ytInitialData, parse = the page's JSON.parse, fetch = Response.json); pageBy: endpoint or path. */
export function feedInfo(cards: FeedCard[], renderers: Record<string, number>, more: boolean, source: string, responses: number, appends: number, pageBy = 'path'): FeedInfo {
  const kinds: Record<CardKind, number> = { video: 0, short: 0, live: 0, playlist: 0 };
  const missing = { title: 0, channel: 0, channelId: 0, length: 0, thumb: 0, avatar: 0 };
  const from: Record<string, number> = {};
  for (const c of cards) {
    kinds[c.kind]++;
    if (!c.title) missing.title++;
    if (!c.channel && c.kind !== 'short') missing.channel++;
    if (!c.channelId && c.kind !== 'short') missing.channelId++;
    if (!c.length && c.kind === 'video') missing.length++;
    if (!c.thumb) missing.thumb++;
    if (!c.avatar && c.kind !== 'short') missing.avatar++;
    from[kebab(c.from)] = (from[kebab(c.from)] ?? 0) + 1;
  }
  // the 40 most frequent renderer names, kebab-cased (the report's key filter rejects long camelCase words that could be ids)
  const top = Object.entries(renderers).filter(([k]) => RENDERER.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 40);
  return { cards: cards.length, kinds, missing, from, renderers: Object.fromEntries(top.map(([k, n]) => [kebab(k), n])), more, source: /^(initial|fetch|parse|none)$/.test(source) ? source : 'other', pageBy: pageBy === 'endpoint' ? 'endpoint' : 'path', responses, appends };
}
export const kebab = (k: string): string => k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

/**
 * The page data YouTube puts in its HTML (`var ytInitialData = {...};</script>`), for the extension, which loads youtube.com's Home itself instead of
 * running inside it. Returns null when it is not there or is not JSON. Only JSON.parse touches it: nothing in the page is run.
 */
export function initialDataFromHtml(html: string): unknown {
  const m = /(?:var\s+ytInitialData|window\["ytInitialData"\]|ytInitialData)\s*=\s*\{/.exec(html);
  if (!m) return null;
  const start = m.index + m[0].length - 1;
  const end = html.indexOf('</script>', start);
  if (end < 0) return null;
  let body = html.slice(start, end).trim();
  body = body.replace(/;\s*(?:if\s*\(window\.ytcsi\)[\s\S]*)?$/, '').trim();
  try { return JSON.parse(body); } catch { /* fall through */ }
  // a script that goes on after the object: cut at the last "};"
  const cut = body.lastIndexOf('};');
  if (cut > 0) { try { return JSON.parse(body.slice(0, cut + 1)); } catch { /* not JSON */ } }
  return null;
}
