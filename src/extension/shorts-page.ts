/**
 * Android app only, inside the YouTube WebView: the YouTube half of TurboViewer's own Shorts screen. The app lays its own Shorts page
 * (shorts-ui.html, drawn by the engine) over the YouTube view; YouTube is left showing only the video. This module
 *   - hides YouTube's own Shorts controls (title, channel, like/comment column, progress bar, top bar) while the app's screen is up
 *     (`html.tv-own-shorts`); they stay in the page, invisible, so the app can still press them (like, dislike);
 *   - tells the app what is on screen (`TVBridge.shorts`): video id, title, channel, picture, counts, liked, time, length, paused;
 *   - does what the app's screen asks (`__tvShortsCmd`): play, pause, seek, mute, like, dislike, next, previous, comments, channel;
 *   - loads comments from YouTube's own data endpoint (the same one YouTube's page calls) and hands them to the app (`TVBridge.shortsComments`).
 * Nothing here is reported anywhere but to the app on this phone; the events it reports for diagnostics carry names and numbers only.
 */
import { shortCount } from '../core/numbers.ts';
import { drawnFor, ShortsLine } from '../core/playing.ts';
import { dateWords } from '../core/dates.ts';
import { activeVideo } from './active-video.ts';
import { playerCall, playerInfo, spaNavigate, subscribed, ytCfg } from './player-api.ts';
import { replyKey, findCommentsToken, parseComments, safePicture } from '../core/comments.ts';

type Ev = Record<string, string | number | boolean>;
interface Bridge { shorts?(json: string): void; shortsComments?(json: string): void; shortsGlow?(json: string): void; event?(json: string): void }
interface Meta { title?: string; channel?: string; channelId?: string; views?: string; likes?: string; length?: number; desc?: string; date?: string }
type W = Window & typeof globalThis & {
  TVBridge?: Bridge; __TV_OWN_SHORTS?: boolean; __tvOwnShortsOn?: boolean; __tvOwnShorts?: (on: boolean) => void; __tvShortsCmd?: (json: string) => void;
  __tvShortsGo?: (dir: number) => string; __tvAnySeen?: (o: unknown) => void; __tvPlayPauseAt?: number;
  ytcfg?: { get?: (k: string) => unknown; data_?: Record<string, unknown> };
};

/** What YouTube keeps loaded behind the Shorts video: these are hidden (never removed, so they can still be pressed). */
const HIDE = [
  'yt-reel-player-overlay-view-model', 'ytm-reel-player-overlay-renderer', 'reel-action-bar-view-model', 'yt-mweb-shorts-player-controls',
  'yt-progress-bar', 'yt-shorts-video-title-view-model', 'yt-reel-metapanel-view-model', 'yt-reel-channel-bar-view-model',
  'yt-shorts-suggested-action-view-model', 'pivot-button-view-model', 'ytm-mobile-topbar-renderer', 'yt-top-bar-view-model',
  '.ytp-large-play-button', 'player-user-edu-tooltip', 'ytm-shorts-gesture-overlay-controls', '.caption-window',
];
export const OWN_SHORTS_CSS = `html.tv-own-shorts body{background:#000!important}` +
  HIDE.map((s) => `html.tv-own-shorts ${s}`).join(',') + '{opacity:0!important;pointer-events:none!important}';

export function shortIdOf(path: string): string {
  const m = /^\/shorts\/([\w-]{6,20})/.exec(path);
  return m ? m[1]! : '';
}

/** Short ids in the order YouTube lines them up (its "reel watch sequence" responses), for next/previous when YouTube's own swipe can't be driven. */
export function sequenceIds(o: unknown): string[] {
  const out: string[] = [];
  const walk = (v: unknown, d: number): void => {
    if (d > 12 || !v || typeof v !== 'object') return;
    if (Array.isArray(v)) { for (const x of v) walk(x, d + 1); return; }
    const r = (v as Record<string, unknown>).reelWatchEndpoint as Record<string, unknown> | undefined;
    if (r && typeof r.videoId === 'string' && /^[\w-]{6,20}$/.test(r.videoId)) out.push(r.videoId);
    for (const k of Object.keys(v)) if (k !== 'reelWatchEndpoint') walk((v as Record<string, unknown>)[k], d + 1);
  };
  walk(o, 0);
  return out;
}

export function startShortsPage(w: W, report: (e: Ev) => void): void {
  const doc = w.document;
  const css = doc.createElement('style');
  css.id = 'tv-own-shorts-css';
  css.textContent = OWN_SHORTS_CSS;
  const addCss = () => { if (!css.isConnected && (doc.head || doc.documentElement)) (doc.head || doc.documentElement).appendChild(css); };
  addCss();
  doc.addEventListener('DOMContentLoaded', addCss);
  w.setInterval(addCss, 500); // YouTube may replace its page's head while it starts

  let own = !!w.__TV_OWN_SHORTS;
  const onShorts = () => w.location.pathname.startsWith('/shorts');
  // also in picture in picture, whether or not the app's screen is on: the small window shows only the Short
  const mark = () => { const r = doc.documentElement; r?.classList.toggle('tv-own-shorts', (own || !!r?.classList.contains('tv-pip')) && onShorts()); };
  w.__tvOwnShortsOn = own;
  w.__tvOwnShorts = (on) => { own = !!on; w.__tvOwnShortsOn = own; mark(); last = ''; };

  // ---- the order of Shorts (for next/previous) ----
  const line = new ShortsLine();
  const addIds = (ids: string[]) => line.add(ids);
  w.__tvAnySeen = (o) => addIds(sequenceIds(o));
  // on a computer the page's data is seen in the page's own world (main-desk.ts), which passes the ids across
  doc.addEventListener('tv-seq', (e) => { try { const ids = JSON.parse(String((e as CustomEvent).detail || '[]')) as unknown; if (Array.isArray(ids)) addIds(ids.filter((x): x is string => typeof x === 'string')); } catch { /* ignore */ } });

  // ---- what is on screen ----
  const meta = (id: string): Meta => {
    try { return (JSON.parse(doc.documentElement.getAttribute('data-tv-videos') || '{}') as Record<string, Meta>)[id] ?? {}; } catch { return {}; }
  };
  // The Short on screen: a computer's Shorts page keeps many Shorts drawn at once (their channel bars, pictures and like buttons too), so every lookup starts
  // at the active one (owner, round 19: "Shorts use the wrong profile pictures sometimes"); the whole page only when no container around it is found.
  const REEL = 'ytd-reel-video-renderer, ytm-reel-item-renderer, ytm-shorts-video-renderer, shorts-video, [class*="reel-video-in-sequence"]';
  const reelRoot = (): ParentNode => {
    const active = doc.querySelector('ytd-reel-video-renderer[is-active]');
    if (active) return active;
    const v = activeVideo(doc);
    const r = v?.closest(REEL);
    if (r) return r;
    let el: Element | null | undefined = v?.parentElement;
    for (let i = 0; el && i < 14; i++, el = el.parentElement) if (el.querySelector('reel-action-bar-view-model, yt-reel-channel-bar-view-model')) return el;
    return doc;
  };
  const q = <T extends Element>(s: string) => reelRoot().querySelector<T>(s);
  // YouTube has more than one build of its Shorts page: where the bar stands outside the Short's own box, the page's only bar is the one
  const bar = (): ParentNode | null => { const own = q('reel-action-bar-view-model'); if (own) return own; const all = doc.querySelectorAll('reel-action-bar-view-model'); return all.length === 1 ? all[0]! : null; };
  const likeButton = () => (bar() ?? reelRoot()).querySelector<HTMLElement>('like-button-view-model button, like-button-view-model [aria-pressed]');
  const dislikeButton = () => (bar() ?? reelRoot()).querySelector<HTMLElement>('dislike-button-view-model button, dislike-button-view-model [aria-pressed]');
  const commentButton = (): HTMLElement | null => {
    const b = bar();
    if (!b) return null;
    const bs = Array.from(b.querySelectorAll<HTMLElement>('button'));
    return bs.find((b) => /comment/i.test(b.getAttribute('aria-label') || '')) ?? null;
  };
  const countText = (el: Element | null | undefined): string => {
    const t = (el?.closest('button-view-model, like-button-view-model, dislike-button-view-model, toggle-button-view-model')?.textContent || el?.textContent || '').trim();
    return t.length <= 12 && /\d/.test(t) ? t : '';
  };
  const pics = (): Record<string, string> => { try { return JSON.parse(doc.documentElement.getAttribute('data-tv-avatars') || '{}') as Record<string, string>; } catch { return {}; } };
  /** The Short that YouTube's page is drawn for; only its own page world can see it. */
  const drawn = (): string => {
    const all = doc.querySelectorAll('ytd-reel-video-renderer');
    const d = ((activeVideo(doc)?.closest('ytd-reel-video-renderer') ?? doc.querySelector('ytd-reel-video-renderer[is-active]') ?? (all.length === 1 ? all[0] : null)) as (Element & { data?: unknown }) | null)?.data;
    const f = (o: unknown, n: number): string => { if (!o || typeof o !== 'object' || n > 6) return ''; const e = (o as { reelWatchEndpoint?: { videoId?: unknown }; watchEndpoint?: { videoId?: unknown } }), v = e.reelWatchEndpoint?.videoId; if (typeof v === 'string') return v; for (const x of Object.values(o)) { const r = f(x, n + 1); if (r) return r; } return ''; };
    return f(d, 0);
  };
  /** The channel bar has its new channel's data late, and none while it is being redrawn (seen: for 200 ms). */
  let barTells = false;
  const barData = (): { owner: string; handle: string } => {
    const got = { owner: '', handle: '' };
    const f = (o: unknown, n: number): void => {
      if (typeof o === 'string') { if (!got.handle && /^@\S+$/.test(o)) got.handle = o; return; }
      if (!o || typeof o !== 'object' || n > 9) return;
      const v = (o as { browseId?: unknown }).browseId;
      if (!got.owner && typeof v === 'string' && v.startsWith('UC')) got.owner = v;
      for (const x of Object.values(o)) f(x, n + 1);
    };
    f((q('yt-reel-channel-bar-view-model') as (Element & { data?: unknown }) | null)?.data, 0);
    if (got.owner) barTells = true;
    return got;
  };
  const avatar = (channelId = '', mine = true): string => {
    // YouTube's data for this channel first (meta.js), then the picture drawn in this Short's own channel bar
    const known = channelId ? safePicture(pics()[channelId] || '') : '';
    if (known || !mine) return known;
    const img = q<HTMLImageElement>('yt-reel-channel-bar-view-model img, yt-decorated-avatar-view-model img, yt-reel-metapanel-view-model img');
    return safePicture(img?.currentSrc || img?.src || '');
  };
  const domTitle = () => (q('yt-shorts-video-title-view-model')?.textContent || '').trim().slice(0, 300);
  // (round 23) the handle the Short's own bar shows (@name) wins over the player data's display name, so every Short names its channel the same way (owner: the first one used the name)
  const handleOr = (dom: string, data?: string): string => (/^@\S+$/.test(dom) ? dom : data || dom);
  const domChannel = () => ([...reelRoot().querySelectorAll('yt-reel-channel-bar-view-model a')].map((a) => (a.textContent || '').trim()).find((t) => t.startsWith('@')) ?? q('yt-reel-channel-bar-view-model')?.textContent ?? '').replace(/\s*Subscribed?$/, '').trim().replace(/\s+/g, ' ').slice(0, 100);

  let last = '', lastSent = 0;
  const publish = () => {
    mark();
    if (!onShorts()) { if (last !== 'off') { last = 'off'; send({ on: false }); } return; }
    const id = shortIdOf(w.location.pathname);
    line.arrive(id);
    const v = activeVideo(doc) as HTMLVideoElement | null;
    const m = meta(id);
    // YouTube keeps drawing the last Short's title, channel and buttons for a moment after its address changed: those are not this one's
    const told = barData(), mine = drawnFor(drawn(), id) && (!m.channelId || (told.owner ? told.owner === m.channelId : !barTells)) && (!told.handle || told.handle === domChannel()), lb = mine ? likeButton() : null, db = mine ? dislikeButton() : null;
    const st = {
      on: true, own, id,
      title: m.title || (mine ? domTitle() : ''), channel: mine ? handleOr(domChannel(), m.channel) : m.channel || '', channelId: m.channelId || '', avatar: avatar(m.channelId || '', mine), sub: mine ? subscribed(q('yt-reel-channel-bar-view-model')) : null,
      views: shortCount(m.views || ''), likes: shortCount(countText(lb) || m.likes || ''), liked: lb?.getAttribute('aria-pressed') === 'true',
      disliked: db?.getAttribute('aria-pressed') === 'true', comments: mine ? shortCount(countText(commentButton())) : '',
      canLike: !!lb, canComment: true, desc: (m.desc || '').slice(0, 5000), date: dateWords(m.date || ''), // (16 Dec) for the description sheet
      t: v ? Math.round(v.currentTime * 10) / 10 : 0, d: v && isFinite(v.duration) ? Math.round(v.duration * 10) / 10 : (m.length || 0),
      paused: v ? v.paused : true, muted: v ? v.muted : false, vol: v ? Math.round(v.volume * 100) : 100, waiting: v ? v.readyState < 3 && !v.paused : false,
      // what a swipe leads to, so that the app can show it under the finger (the app's own screen only)
      next: line.ahead(), back: line.back(), rate: v ? v.playbackRate : 1, ...player(),
    };
    const key = JSON.stringify({ ...st, t: 0 });
    const now = Date.now();
    if (key !== last || now - lastSent > 450) { last = key; lastSent = now; send(st); }
  };
  const player = () => { const p = playerInfo(doc); return { q: p.q, qs: p.qs, cc: p.cc }; };
  const send = (st: unknown) => { try { { const a = JSON.stringify(st); w.TVBridge?.shorts?.(a); } } catch { /* the bridge comes later */ } };
  w.setInterval(publish, 250);
  // The app fills what the Short leaves of the screen (behind the clock and the dock) with its own colours: a tiny picture of it, and where it lies.
  let small: CanvasRenderingContext2D | null = null, glowKey = '', glowT = -1;
  w.setInterval(() => {
    if (!w.TVBridge?.shortsGlow || !own || !onShorts()) return;
    const v = activeVideo(doc) as HTMLVideoElement | null;
    if (!v || v.readyState < 2 || !v.videoWidth || !v.videoHeight) return;
    const r = v.getBoundingClientRect(), k = Math.min(r.width / v.videoWidth, r.height / v.videoHeight), vw = v.videoWidth * k, vh = v.videoHeight * k;
    const at = [r.left + (r.width - vw) / 2, r.top + (r.height - vh) / 2, vw, vh].map(Math.round);
    const id = shortIdOf(w.location.pathname), k2 = id + at.join();
    if (k2 === glowKey && v.currentTime === glowT) return;
    glowKey = k2; glowT = v.currentTime;
    try {
      if (!small) { const c = doc.createElement('canvas'); c.width = 18; c.height = 32; small = c.getContext('2d', { willReadFrequently: true }); }
      if (!small) return;
      small.drawImage(v, 0, 0, 18, 32);
      w.TVBridge.shortsGlow(JSON.stringify({ id, at, pic: small.canvas.toDataURL('image/jpeg', 0.6) }));
    } catch { /* a picture the page may not read */ }
  }, 100);
  // On a computer (desktop-own.ts sets __tvDeskShorts): a Short that stops by itself while it starts, or as TurboViewer's screen appears over it, is started
  // again, at most twice per Short, and what paused it goes in the report (owner, round 19: "when it does load the shorts stop playing").
  let startedAt = 0, startedId = '', resumes = 0;
  doc.addEventListener('pause', (e) => {
    const dw = w as W & { __tvDeskShorts?: boolean; __tvDeskShownAt?: number };
    const v = e.target as HTMLVideoElement | null;
    if (!dw.__tvDeskShorts || !onShorts() || !v || v.tagName !== 'VIDEO' || v !== activeVideo(doc) || v.ended) return;
    const id = shortIdOf(w.location.pathname);
    if (id !== startedId) { startedId = id; startedAt = Date.now(); resumes = 0; }
    const now = Date.now(), byUs = now - (w.__tvPlayPauseAt || 0) < 1500;
    if (byUs || doc.visibilityState !== 'visible') return;
    const fresh = now - startedAt < 5000 || now - (dw.__tvDeskShownAt || 0) < 5000;
    let by = ''; try { by = String((JSON.parse(doc.documentElement.getAttribute('data-tv-lastpause') || '{}') as { by?: string }).by ?? ''); } catch { /* none */ }
    report({ e: 'shorts-pause', by, fresh, resumes });
    if (fresh && resumes < 2) { resumes++; w.setTimeout(() => { if (v.paused && !v.ended) void v.play()?.catch(() => undefined); }, 120); }
  }, true);
  doc.addEventListener('playing', () => { const id = shortIdOf(w.location.pathname); if (id && id !== startedId) { startedId = id; startedAt = Date.now(); resumes = 0; } }, true);
  for (const t of ['play', 'pause', 'seeked', 'volumechange', 'loadedmetadata']) doc.addEventListener(t, () => w.setTimeout(publish, 0), true);

  // ---- next / previous: YouTube's own keyboard and swipe first, the lined-up id as the last resort ----
  const fire = (target: EventTarget, type: string, x: number, y: number) => {
    try {
      const t = new Touch({ identifier: 7, target: target as Element, clientX: x, clientY: y, pageX: x, pageY: y });
      target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], targetTouches: type === 'touchend' ? [] : [t], changedTouches: [t] }));
    } catch { /* no Touch constructor */ }
  };
  const swipe = (dir: number) => {
    const target = doc.querySelector('ytm-shorts-gesture-overlay-controls') || doc.querySelector('shorts-carousel') || doc.querySelector('shorts-video') || doc.querySelector('body');
    if (!target) return;
    const x = w.innerWidth / 2, from = dir > 0 ? w.innerHeight * 0.75 : w.innerHeight * 0.25, to = dir > 0 ? w.innerHeight * 0.2 : w.innerHeight * 0.8;
    fire(target, 'touchstart', x, from);
    for (let i = 1; i <= 6; i++) fire(target, 'touchmove', x, from + ((to - from) * i) / 6);
    fire(target, 'touchend', x, to);
  };
  const key = (dir: number) => {
    const k = dir > 0 ? 'ArrowDown' : 'ArrowUp';
    for (const t of [doc.querySelector('ytd-shorts, shorts-carousel') || doc.querySelector('body'), doc]) t?.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k, keyCode: dir > 0 ? 40 : 38, bubbles: true, cancelable: true }));
  };
  const target = (dir: number): string => (dir < 0 ? line.back(1) : line.ahead(1))[0] ?? '';
  let stepping = false, after = 0, jumped = ''; // `after`: a step asked for while one was still on its way
  const go = (dir: number): string => {
    if (!onShorts()) return 'busy';
    if (stepping) { after = dir; return 'queued'; }
    stepping = true;
    w.__tvPlayPauseAt = Date.now();
    const from = shortIdOf(w.location.pathname);
    const moved = () => shortIdOf(w.location.pathname) !== from;
    const done = (how: string) => { stepping = false; report({ e: 'shorts-step', dir: dir > 0 ? 'next' : 'prev', how, queue: line.known }); publish(); if (after) { const d = after; after = 0; w.setTimeout(() => go(d), 60); } };
    // (24 Dec) looked for often and given time: a second way tried while the first was still on its way could go two Shorts on
    const then = (how: string, ms: number, next: () => void) => { const end = Date.now() + ms; const look = () => { if (moved()) done(how); else if (Date.now() > end) next(); else w.setTimeout(look, 40); }; look(); };
    const byAddress = () => {
      const id = target(dir);
      if (!id) return done('none');
      jumped = id;
      // YouTube's own move first (no new page); it can say yes and stay where it is
      if (!spaNavigate(doc, '/shorts/' + id)) { w.location.assign('/shorts/' + id); return done('load'); }
      then('address', 2000, () => { w.location.assign('/shorts/' + id); done('load'); });
    };
    // reached by its address, a Short has other neighbours at YouTube than the ones shown: back goes by address too
    if (dir < 0 && from === jumped && target(dir)) { byAddress(); return 'started'; }
    // a computer's Shorts page has its own up/down buttons beside the Short; the phone's has none (keys, then a swipe)
    const bs = dir > 0 ? '#navigation-button-down' : '#navigation-button-up';
    const nav = doc.querySelector<HTMLElement>(bs + ' button') ?? doc.querySelector<HTMLElement>(bs); // the button itself: the box around it comes first in the page and does nothing
    if (nav) nav.click(); else key(dir);
    then(nav ? 'button' : 'key', nav ? 1100 : 450, () => {
      if (nav) key(dir); else swipe(dir);
      then(nav ? 'key' : 'swipe', 700, byAddress);
    });
    return 'started';
  };
  w.__tvShortsGo = go;

  // ---- comments, from YouTube's own data endpoint ----
  const cfg = (k: string): unknown => ytCfg(w, doc, k);
  const innertube = async (body: Record<string, unknown>): Promise<unknown> => {
    const keyParam = typeof cfg('INNERTUBE_API_KEY') === 'string' ? '&key=' + encodeURIComponent(cfg('INNERTUBE_API_KEY') as string) : '';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const name = cfg('INNERTUBE_CONTEXT_CLIENT_NAME'), ver = cfg('INNERTUBE_CONTEXT_CLIENT_VERSION');
    if (name !== undefined) headers['X-Youtube-Client-Name'] = String(name);
    if (typeof ver === 'string') headers['X-Youtube-Client-Version'] = ver;
    const r = await w.fetch('/youtubei/v1/next?prettyPrint=false' + keyParam, { method: 'POST', credentials: 'same-origin', headers, body: JSON.stringify({ context: cfg('INNERTUBE_CONTEXT'), ...body }) });
    if (!r.ok) throw new Error('http ' + r.status);
    return JSON.parse(await r.text());
  };
  const sendComments = (o: unknown) => { try { { const a = JSON.stringify(o); w.TVBridge?.shortsComments?.(a); } } catch { /* ignore */ } };
  const comments = async (id: string, token: string, rk = '') => {
    const started = Date.now();
    try {
      if (!cfg('INNERTUBE_CONTEXT')) throw new Error('no context');
      let t = token;
      if (!t) {
        t = findCommentsToken(await innertube({ videoId: id }));
        if (!t) { sendComments({ id, items: [], next: '', count: '', state: 'off' }); report({ e: 'comments', ok: 'no-token' }); return; }
      }
      const page = parseComments(await innertube({ continuation: t }));
      sendComments({ id, ...page, more: !!token, state: 'ok', ...(rk ? { rk } : {}) });
      report({ e: 'comments', ok: 'yes', n: page.items.length, more: !!page.next, ms: Date.now() - started });
    } catch (err) {
      sendComments({ id, items: [], next: '', count: '', more: !!token, state: 'failed', ...(rk ? { rk } : {}) });
      report({ e: 'comments', ok: 'no', why: String((err as Error)?.message || 'error').slice(0, 40) });
    }
  };

  // ---- what the app's screen asks ----
  w.__tvShortsCmd = (json) => {
    let c: { a?: string; t?: number; token?: string; r?: number; v?: number; rk?: string; q?: string };
    try { c = JSON.parse(json) as typeof c; } catch { return; }
    const v = activeVideo(doc) as HTMLVideoElement | null;
    switch (c.a) {
      case 'toggle': w.__tvPlayPauseAt = Date.now(); if (v) { if (v.paused) void v.play()?.catch(() => {}); else v.pause(); } break;
      case 'play': w.__tvPlayPauseAt = Date.now(); void v?.play()?.catch(() => {}); break;
      case 'pause': w.__tvPlayPauseAt = Date.now(); v?.pause(); break;
      // (16 Dec, owner) hold a side of the Short for 2x while held
      case 'rate': if (v && typeof c.r === 'number' && c.r >= 0.25 && c.r <= 2) v.playbackRate = c.r; break;
      case 'quality': if (typeof c.q === 'string' && /^(auto|hd\d{3,4}|large|medium|small|tiny)$/.test(c.q)) { playerCall(doc, 'setPlaybackQualityRange', c.q, c.q); playerCall(doc, 'setPlaybackQuality', c.q); } break;
      case 'cc': playerCall(doc, 'toggleSubtitles'); break;
      case 'seek': if (v && typeof c.t === 'number' && isFinite(c.t)) v.currentTime = Math.max(0, Math.min(c.t, (v.duration || c.t) - 0.2)); break;
      case 'mute': w.__tvPlayPauseAt = Date.now(); if (v) v.muted = !v.muted; break;
      // the sound key slid sideways: the element and YouTube's own player, so YouTube does not set it back
      case 'vol': { const x = Number(c.v); if (v && x >= 0 && x <= 1) { w.__tvPlayPauseAt = Date.now(); v.volume = x; v.muted = x === 0; try { playerCall(doc, 'setVolume', Math.round(x * 100)); if (x > 0) playerCall(doc, 'unMute'); } catch { /* the element only */ } } break; }
      case 'like': likeButton()?.click(); w.setTimeout(publish, 300); w.setTimeout(publish, 1200); break;
      case 'dislike': dislikeButton()?.click(); w.setTimeout(publish, 300); w.setTimeout(publish, 1200); break;
      case 'next': go(1); break;
      case 'prev': go(-1); break;
      case 'comments': void comments(shortIdOf(w.location.pathname), typeof c.token === 'string' ? c.token : '', replyKey(c.rk)); break;
      case 'channel': { const id = meta(shortIdOf(w.location.pathname)).channelId; if (id && /^UC[\w-]{20,24}$/.test(id)) w.location.assign('/channel/' + id); break; }
      default: break;
    }
    w.setTimeout(publish, 0);
  };

  // what the page offered, once per Short, for diagnostics (which of the hidden buttons were found)
  let reported = '';
  w.setInterval(() => {
    const id = shortIdOf(w.location.pathname);
    if (!id || id === reported || !q('reel-action-bar-view-model')) return;
    reported = id;
    report({ e: 'shorts-ui-found', like: !!likeButton(), dislike: !!dislikeButton(), comment: !!commentButton(), avatar: !!avatar(), title: !!(meta(id).title || domTitle()), queue: line.known, own });
  }, 2000);
}
