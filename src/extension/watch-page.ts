/**
 * The YouTube side of TurboViewer's own player screen (Android app; the screen itself is watch-ui.ts in a WebView over the video). YouTube keeps playing the
 * video; its own controls are hidden (html.tv-own-player, player-skin.ts OWN_PLAYER_CSS). This script tells the app the state of the video (time, paused,
 * speed, quality, captions, where the video sits) whenever it changes, and runs what the screen asks (`__tvWatchCmd`): play/pause, seek, skip, sound, speed,
 * quality, captions, full screen. Watch pages only; Shorts have their own pair (shorts-page.ts).
 */
import { shortCount } from '../core/numbers.ts';
import { dateWords } from '../core/dates.ts';
import { drawnFor, isLive } from '../core/playing.ts';
import type { Look } from '../core/look.ts';
import { pickQuality } from '../core/look.ts';
import { commentAct, type CommentAct, type CommentDone } from './yt-comments.ts';
import { playerVideo } from './active-video.ts';
import { playerCall, playerInfo, spaNavigate, subscribed, ytCfg } from './player-api.ts';
import { replyKey, findCommentsToken, parseComments, safePicture } from '../core/comments.ts';

type Api = HTMLElement & { getAvailableQualityLevels?: () => string[]; getPlaybackQuality?: () => string; setPlaybackQualityRange?: (a: string, b?: string) => void; setPlaybackQuality?: (q: string) => void; toggleSubtitles?: () => void; isSubtitlesOn?: () => boolean };
type W = Window & { TVBridge?: { watch?: (j: string) => void; watchInfo?: (j: string) => void; watchComments?: (j: string) => void; event?: (j: string) => void }; __tvWatchCmd?: (j: string) => void; ytcfg?: { get?: (k: string) => unknown; data_?: Record<string, unknown> } };

let adOn = false, adAt = 0, adCount = 0, coverId = '';
let infoLast = '', userMutedId = '', unmuteId = '', unmuteTries = 0, holdId = '', holdUntil = 0, holdReports = 0;
const lastBy = (doc: Document, k: string): string => { try { return String((JSON.parse(doc.documentElement.getAttribute(k) || '{}') as { by?: string }).by ?? ''); } catch { return ''; } };
let timer = 0, last = '', curLook: Look | null = null, wasOn = false, sentAt = 0;
const onWatch = (doc: Document) => /^\/watch/.test(doc.defaultView?.location.pathname ?? '');
const playerOf = (doc: Document) => doc.querySelector('#movie_player, .html5-video-player') as Api | null;
const idOf = (doc: Document) => /[?&]v=([\w-]{6,20})/.exec(doc.defaultView?.location.search ?? '')?.[1] ?? '';

/** (24 Dec) The address names the next video while the last one is still in the player: its picture and time are not the new one's. Judged by the
 *  element's source, which YouTube replaces for each video; for ten seconds at most, in case one is ever kept. */
let srcId = '', srcWas = '', srcAt = 0;
function oldVideo(id: string, v: HTMLVideoElement): boolean {
  const src = v.currentSrc || v.src;
  if (id !== srcId) { srcAt = srcId ? Date.now() : 0; srcId = id; }
  if (srcAt && src && src === srcWas && Date.now() - srcAt < 10_000) return true;
  srcAt = 0; srcWas = src; return false;
}
/** (25 Dec) Why YouTube will not play this video, in its own words: its page is not shown, so our screen says it (else it "loads" for ever). */
function refusal(doc: Document): string {
  const at = doc.querySelector('yt-player-interstitial-renderer .interstitialViewModelTextTitle, yt-playability-error-supported-renderers:not([hidden]) #reason, yt-player-error-message-renderer #reason, #movie_player .ytp-error-content-wrap-reason');
  return (at?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140);
}
/** The state the screen draws (numbers, flags and quality names only). */
export function watchState(doc: Document): Record<string, unknown> {
  const v = playerVideo(doc), a = playerOf(doc) as HTMLElement | null;
  if (!v) return { on: false };
  const pi = playerInfo(doc);
  // the region is YouTube's PLAYER box, not the <video> (YouTube sizes the video to the picture's own shape and letterboxes it in the player: a wide video is shorter than 16:9)
  const box = a ?? v, r = box.getBoundingClientRect();
  // the picture itself inside the <video> (drawn to fit, so a wide or tall video leaves bars): the corner player puts its buttons on its corners
  const vr = v.getBoundingClientRect(); let px = vr.left, py = vr.top, pw = vr.width, ph = vr.height;
  if (v.videoWidth > 0 && v.videoHeight > 0 && pw > 0 && ph > 0) { const s = Math.min(pw / v.videoWidth, ph / v.videoHeight), cw = v.videoWidth * s, ch = v.videoHeight * s; px += (pw - cw) / 2; py += (ph - ch) / 2; pw = cw; ph = ch; }
  return {
    on: true, id: idOf(doc), t: Math.round(v.currentTime * 10) / 10, d: Number.isFinite(v.duration) ? Math.round(v.duration * 10) / 10 : 0, live: isLive(v.duration, meta(doc, idOf(doc)).live),
    paused: v.paused, ended: v.ended, muted: v.muted || v.volume === 0, vol: Math.round(v.volume * 100) / 100, rate: v.playbackRate, q: pi.q || 'auto', qs: pi.qs,
    old: oldVideo(idOf(doc), v as HTMLVideoElement), rs: v.readyState, sk: v.seeking, ad: !!doc.querySelector('.html5-video-player.ad-showing'), // for the loading sign: what the video is waiting for
    err: v.readyState ? '' : refusal(doc),
    cc: pi.cc, top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height),
    pic: [Math.round(px), Math.round(py), Math.round(pw), Math.round(ph)], vw: doc.defaultView?.innerWidth ?? 0,
  };
}


const meta = (doc: Document, id: string): { title?: string; channel?: string; channelId?: string; views?: string; likes?: string; desc?: string; date?: string; live?: boolean } => {
  try { return (JSON.parse(doc.documentElement.getAttribute('data-tv-videos') || '{}') as Record<string, never>)[id] ?? {}; } catch { return {}; }
};
const likeButton = (doc: Document) => doc.querySelector<HTMLElement>('like-button-view-model button, ytm-like-button-renderer button, segmented-like-dislike-button-view-model button[aria-pressed], button[aria-label*="like this video" i]');
const dislikeButton = (doc: Document) => doc.querySelector<HTMLElement>('dislike-button-view-model button, ytm-dislike-button-renderer button, button[aria-label*="dislike this video" i]');
const countText = (el: Element | null | undefined): string => { const t = (el?.textContent || '').trim(); return t.length <= 12 && /\d/.test(t) ? t : ''; };

/** (16 Dec, owner: the channel picture is sometimes missing) when YouTube's data gave no picture for this channel id, the owner block's own picture
 *  under the player (desktop and mobile names; guesses), passed through the same host check. */
function ownerPicture(doc: Document, channelId: string): string {
  // the block still shows the last video's owner while the next one loads; it says whose it is in YouTube's own page world only (the app)
  const d = (doc.querySelector('ytd-video-owner-renderer') as (Element & { data?: { navigationEndpoint?: { browseEndpoint?: { browseId?: string } } } }) | null)?.data?.navigationEndpoint?.browseEndpoint?.browseId ?? '';
  if (!channelId || !drawnFor(d, channelId)) return '';
  const img = doc.querySelector<HTMLImageElement>('ytd-video-owner-renderer #avatar img, #owner #avatar img, ytm-slim-owner-renderer img, yt-video-attribution-view-model img');
  return safePicture(img?.currentSrc || img?.src || '');
}
/** What the screen shows around the video (title, channel, counts, description); text and counts only, sent when something changes. */
export function watchInfo(doc: Document): Record<string, unknown> {
  const id = idOf(doc), m = meta(doc, id), lb = likeButton(doc), db = dislikeButton(doc);
  let pics: Record<string, string> = {};
  try { pics = JSON.parse(doc.documentElement.getAttribute('data-tv-avatars') || '{}') as Record<string, string>; } catch { /* none */ }
  return {
    id, title: m.title || '', channel: m.channel || '', channelId: m.channelId || '', avatar: safePicture(pics[m.channelId || ''] || '') || ownerPicture(doc, m.channelId || ''), views: shortCount(m.views || ''), likes: shortCount(countText(lb) || m.likes || ''),
    date: dateWords(m.date || ''), desc: m.desc || '', liked: lb?.getAttribute('aria-pressed') === 'true', disliked: db?.getAttribute('aria-pressed') === 'true', canLike: !!lb, sub: m.channelId ? subscribed(doc.querySelector('ytd-watch-metadata'), m.channelId) : null,
  };
}

/** Comments from YouTube's own data endpoint, as the Shorts screen does (same call the page makes). */
function commentsFor(w: W, doc: Document) {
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
  const send = (o: unknown) => { try { { const a = JSON.stringify(o); w.TVBridge?.watchComments?.(a); } } catch { /* ignore */ } };
  const ev = (o: Record<string, string | number | boolean>) => { try { w.TVBridge?.event?.(JSON.stringify(o)); } catch { /* ignore */ } };
  return async (token: string, rk = '') => {
    const id = idOf(doc), started = Date.now();
    try {
      if (!cfg('INNERTUBE_CONTEXT')) throw new Error('no context');
      let t = token, page: ReturnType<typeof parseComments> | null = null;
      // the computer: the page's own data names the place (main-desk.ts); if that answer holds nothing, ask the long way
      if (!t) {
        const found = (): string => { try { const [v, k] = JSON.parse(doc.documentElement.getAttribute('data-tv-ctoken') || '[]') as string[]; return v === id && k ? k : ''; } catch { return ''; } };
        let at = found();
        // after a move inside YouTube's site the data is still on its way when the screen asks: a moment's wait is cheaper than asking again
        for (let i = 0; !at && i < 20 && doc.documentElement.hasAttribute('data-tv-ctoken'); i++) { await new Promise((r) => setTimeout(r, 100)); if (idOf(doc) !== id) return; at = found(); }
        if (at) { try { const p = parseComments(await innertube({ continuation: at })); if (p.items.length) page = p; } catch { /* the long way */ } }
      }
      if (!t && !page) { t = findCommentsToken(await innertube({ videoId: id })); if (!t) { send({ id, items: [], next: '', count: '', state: 'off' }); ev({ e: 'watch-comments', ok: 'no-token' }); return; } }
      page ??= parseComments(await innertube({ continuation: t }));
      send({ id, ...page, more: !!token, state: 'ok', ...(rk ? { rk } : {}) });
      ev({ e: rk ? 'watch-replies' : 'watch-comments', ok: 'yes', n: page.items.length, more: !!page.next, ms: Date.now() - started });
    } catch (err) {
      send({ id, items: [], next: '', count: '', more: !!token, state: 'failed', ...(rk ? { rk } : {}) });
      ev({ e: rk ? 'watch-replies' : 'watch-comments', ok: 'no', why: String((err as Error)?.message || 'error').slice(0, 40) });
    }
  };
}

export function runWatchCommand(doc: Document, c: { a?: string; t?: number; d?: number; r?: number; q?: string; token?: string; rk?: string; path?: string; enter?: boolean }, comments?: (token: string, rk?: string) => Promise<void>): void {
  const w = doc.defaultView as W;
  // commands that do not need the video
  if (c.a === 'like') { likeButton(doc)?.click(); setTimeout(() => { infoLast = ''; }, 400); return; }
  if (c.a === 'dislike') { dislikeButton(doc)?.click(); setTimeout(() => { infoLast = ''; }, 400); return; }
  if (c.a === 'cact') { // a comment's own buttons, pressed in YouTube's page (yt-comments.ts)
    const x = c as unknown as { act?: string; cid?: string; text?: string; n?: number }, n = Number(x.n) || 0, id = idOf(doc);
    if (!['like', 'dislike', 'reply', 'new'].includes(String(x.act))) return;
    const tell = (r: CommentDone) => { try { w.TVBridge?.watchComments?.(JSON.stringify({ id, done: r })); w.TVBridge?.event?.(JSON.stringify({ e: 'comment-act', act: String(x.act), ok: r.ok, why: r.why ?? '' })); } catch { /* ignore */ } };
    void commentAct(doc, { act: x.act as CommentAct['act'], cid: String(x.cid ?? ''), text: typeof x.text === 'string' ? x.text : '', n }).then(tell, () => tell({ n, ok: false, why: 'refused' }));
    return;
  }
  if (c.a === 'upmore') { doc.dispatchEvent(new CustomEvent('tv-watch-more')); return; } // feed-collect.ts, in YouTube's own page world
  if (c.a === 'comments') { void comments?.(typeof c.token === 'string' ? c.token : '', replyKey(c.rk)); return; }
  if (c.a === 'channel') { const m = meta(doc, idOf(doc)); if (m.channelId && /^UC[\w-]{20,24}$/.test(m.channelId)) { const to = '/channel/' + m.channelId; // (16 Dec) YouTube's own in-page move first: a full load flashed
    let ok = false; try { ok = spaNavigate(doc, to); } catch { /* fall back */ } if (!ok) w.location.assign(to); } return; }
  if (c.a === 'open') { const p = c.path; if (typeof p === 'string' && /^\/(watch\?v=[\w-]{6,20}|shorts\/[\w-]{6,20})$/.test(p)) { const g = (w as unknown as { __tvGo?: (p: string) => void }).__tvGo; g ? g(p) : w.location.assign(p); } return; }
  const v = playerVideo(doc); if (!v) return;
  const num = (x: unknown, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : NaN);
  switch (c.a) {
    case 'toggle': {
      // through YouTube's own player first, so its idea of playing or paused matches the video's (a computer's player started a video again that was
      // paused only at the element: owner, round 19); the element itself when the player did not follow
      const wasPaused = v.paused;
      if (wasPaused) holdId = ''; else { holdId = idOf(doc); holdUntil = Date.now() + 5000; }
      playerCall(doc, wasPaused ? 'playVideo' : 'pauseVideo');
      setTimeout(() => { if (v.paused === wasPaused) { if (wasPaused) void v.play()?.catch(() => undefined); else v.pause(); } }, 150);
      break;
    }
    case 'seek': {
      // (16 Dec, owner: the seek bar did nothing on a computer) through YouTube's own player first, which keeps its own idea of the position and moved the
      // element back; the element itself when the player did not follow
      const t = num(c.t, 0, Number.isFinite(v.duration) ? v.duration : 1e9); if (Number.isNaN(t)) break;
      playerCall(doc, 'seekTo', t, 1);
      setTimeout(() => { if (Math.abs(v.currentTime - t) > 2) { try { v.currentTime = t; } catch { /* not seekable yet */ } } }, 250);
      break;
    }
    case 'play': holdId = ''; playerCall(doc, 'playVideo'); setTimeout(() => { if (v.paused) void v.play()?.catch(() => undefined); }, 150); break;
    case 'by': { const d = num(c.d, -600, 600); if (!Number.isNaN(d)) v.currentTime = Math.max(0, Math.min(Number.isFinite(v.duration) ? v.duration : 1e9, v.currentTime + d)); break; }
    case 'mute': v.muted = !v.muted; if (v.muted) userMutedId = idOf(doc); break;
    // (16 Dec, owner) drag on the sound button sets the volume: the element and YouTube's own player, so YouTube does not set it back
    case 'vol': { const x = num((c as { v?: number }).v, 0, 1); if (!Number.isNaN(x)) { v.volume = x; v.muted = x === 0; try { playerCall(doc, 'setVolume', Math.round(x * 100)); if (x > 0) playerCall(doc, 'unMute'); } catch { /* element only */ } if (x === 0) userMutedId = idOf(doc); } break; }
    case 'rate': { const r = num(c.r, 0.25, 2); if (!Number.isNaN(r)) v.playbackRate = r; break; }
    case 'quality': {
      if (typeof c.q !== 'string') break;
      if (c.q === 'auto') playerCall(doc, 'setPlaybackQualityRange', 'auto'); else { const q = pickQuality(c.q, playerInfo(doc).qs) ?? c.q; playerCall(doc, 'setPlaybackQualityRange', q, q); playerCall(doc, 'setPlaybackQuality', q); }
      break;
    }
    case 'cc': playerCall(doc, 'toggleSubtitles'); break;
    case 'full': {
      // on a computer the video lives in TurboViewer's player screen (desktop-own.ts): that screen goes full screen, not YouTube's hidden player
      const el: Element = (w as { __tvFullEl?: () => Element | null }).__tvFullEl?.() ?? (doc.querySelector('#movie_player') as Element | null) ?? v.parentElement ?? v, enter = (c as { enter?: boolean }).enter === true;
      if (doc.fullscreenElement) { if (!enter) void doc.exitFullscreen?.(); break; }
      // the result goes in the report (a page may refuse a full screen request that no touch started)
      const say = (ok: boolean, why = '') => { try { w.TVBridge?.event?.(JSON.stringify({ e: 'fullscreen', ok, why: why.slice(0, 40) })); } catch { /* ignore */ } };
      try { const r = (Element.prototype.requestFullscreen as (() => Promise<void>) | undefined)?.call(el); if (r && typeof r.then === 'function') r.then(() => say(true), (err: unknown) => say(false, String((err as Error)?.name || err))); else say(!!r); } catch (err) { say(false, String((err as Error)?.name || 'error')); }
      break;
    }
    default: break;
  }
  last = ''; // publish the new state at once
}

function pass(doc: Document): void {
  const w = doc.defaultView as W | null, root = doc.documentElement; if (!w || !root) return;
  const want = !!curLook?.ownPlayer && onWatch(doc);
  // in full screen YouTube's own controls are the only ones on screen (our screen is a separate view under it), so they come back there
  root.classList.toggle('tv-own-player', want && !doc.fullscreenElement);
  if (!want) { if (wasOn) { wasOn = false; last = ''; try { { const a = '{"on":false}'; w.TVBridge?.watch?.(a); } } catch { /* the app is gone */ } } return; }
  // YouTube starts a video muted in the app's WebView ("tap to unmute") and sets the mute again from its own state: ask its player (unMute) as well as the element, and
  // keep trying for the first seconds of each video, unless the person muted this video themselves
  const vid = playerVideo(doc), id = idOf(doc);
  if (id !== unmuteId) { unmuteId = id; unmuteTries = 0; }
  // (round 24) an ad that got past the blocking (the data pruning and the request rules): muted, run to its end, skipped as soon as it can be
  const adPlaying = !!doc.querySelector('.html5-video-player.ad-showing, #movie_player.ad-showing');
  if (adPlaying && vid) {
    vid.muted = true;
    if (isFinite(vid.duration) && vid.duration > 0 && vid.currentTime < vid.duration - 0.3) { try { vid.currentTime = vid.duration - 0.1; } catch { /* ignore */ } }
    doc.querySelector<HTMLElement>('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button')?.click();
  }
  if (!adPlaying && vid && id && userMutedId !== id && unmuteTries < 12 && (vid.muted || vid.volume === 0) && !vid.paused) {
    unmuteTries++;
    playerCall(doc, 'unMute'); playerCall(doc, 'setVolume', 100);
    vid.muted = false; if (vid.volume === 0) vid.volume = 1;
    if (unmuteTries === 1) { try { w.TVBridge?.event?.(JSON.stringify({ e: 'watch-unmuted', api: playerInfo(doc).api })); } catch { /* ignore */ } }
  }
  // a video the person just paused that starts again by itself within a few seconds is paused again, and what started it goes in the report
  if (vid && holdId && holdId === id && Date.now() < holdUntil && !vid.paused) {
    vid.pause(); playerCall(doc, 'pauseVideo');
    if (holdReports++ < 4) { try { w.TVBridge?.event?.(JSON.stringify({ e: 'watch-autoplay', by: lastBy(doc, 'data-tv-lastplay'), left: Math.round((holdUntil - Date.now()) / 100) / 10 })); } catch { /* ignore */ } }
  }
  // (round 23) whether an ad plays in the video's player, for the report: the owner sees ads on Helium with uBlock, and this says whether they reach our player
  const adNow = !!doc.querySelector('.html5-video-player.ad-showing, #movie_player.ad-showing, .html5-video-player.ad-interrupting');
  if (adNow !== adOn) {
    adOn = adNow;
    if (adNow) { adAt = Date.now(); adCount++; }
    if (adCount <= 12) { try { w.TVBridge?.event?.(JSON.stringify(adNow ? { e: 'watch-ad', n: adCount, skip: !!doc.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button'), host: doc.defaultView?.location.hostname === 'm.youtube.com' ? 'm' : 'www' } : { e: 'watch-ad-end', n: adCount, s: Math.round((Date.now() - adAt) / 1000) })); } catch { /* ignore */ } }
  }
  // (round 24) the owner saw a white page with text where the video should be: something of YouTube's covered the player. Report what, once per video
  const pl = doc.getElementById('movie_player');
  if (pl && id && coverId !== id) {
    const r = pl.getBoundingClientRect();
    if (r.width > 40 && r.height > 40) {
      const at = doc.elementFromPoint(r.left + r.width / 2, Math.max(1, r.top) + Math.min(r.height, 200) / 2);
      if (at && !pl.contains(at) && !at.contains(pl)) {
        coverId = id;
        const top = (() => { let e: Element | null = at; let n = 0; while (e && e.parentElement && e.parentElement !== doc.querySelector('body') && n++ < 30) e = e.parentElement; return e; })();
        try { w.TVBridge?.event?.(JSON.stringify({ e: 'watch-covered', tag: at.tagName.toLowerCase().slice(0, 40), top: (top?.tagName || '').toLowerCase().slice(0, 40), y: Math.round(r.top) })); } catch { /* ignore */ }
      }
    }
    if (r.top < -20 && doc.defaultView) doc.defaultView.scrollTo(0, 0);
  }
  const j = JSON.stringify(watchState(doc));
  // (16 Dec) also sent again every 2 s: on a computer the first states can arrive before TurboViewer's screen is made (app.js loads after this script), and a
  // paused video's state never changes, so the screen stayed without one (owner: the player was too big for the window, with no controls)
  const again = Date.now() - sentAt > 2000;
  if (j !== last || again) { last = j; wasOn = true; sentAt = Date.now(); try { { const a = j; w.TVBridge?.watch?.(a); } } catch { /* the app is gone */ } }
  const info = JSON.stringify(watchInfo(doc));
  if ((info !== infoLast || again) && idOf(doc)) { infoLast = info; try { { const a = info; w.TVBridge?.watchInfo?.(a); } } catch { /* the app is gone */ } }
}

/** Start or stop reporting for this page according to the look (cheap and idempotent). */
export function applyWatchPage(look: Look, doc: Document = document): void {
  curLook = look;
  const w = doc.defaultView as W | null; if (!w) return;
  const comments = commentsFor(w, doc);
  w.__tvWatchCmd = (json) => { try { runWatchCommand(doc, JSON.parse(json) as never, comments); } catch { /* ignore a bad command */ } };
  last = ''; infoLast = '';
  pass(doc);
  if (look.ownPlayer && !timer) timer = setInterval(() => pass(doc), 250) as unknown as number;
  if (!look.ownPlayer && timer) { clearInterval(timer); timer = 0; }
}
export function stopWatchPage(doc: Document = document): void {
  if (timer) { clearInterval(timer); timer = 0; }
  if (curLook) { curLook = { ...curLook, ownPlayer: false }; pass(doc); }
}
