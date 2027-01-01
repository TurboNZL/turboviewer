import { safeAvatar } from '../core/model.ts';
import { activeVideo } from './active-video.ts';
import { applyLook } from './page-look.ts';
import { tvOff } from './tv-off.ts';
import { embed } from './embed.ts';
import { desktopOwn, watchDesktopOwn } from './desktop-own.ts';
import { normalizeLook, type Look } from '../core/look.ts';
import { PlayTracker, type VideoInfo } from '../core/tracker.ts';
import type { Watch } from '../core/model.ts';

/**
 * Runs on youtube.com. Watches the page's <video> through its media events (they do not bubble, so they are caught in the capture phase
 * on the document) and a once-a-second check for navigation, because YouTube changes video without reloading the page. It reads the title
 * and channel from the page and hands finished watches to the background script. It never changes the page and sends nothing anywhere.
 */
type Api = { runtime: { sendMessage: (m: unknown) => Promise<unknown> | void; onMessage?: { addListener: (f: (m: unknown) => void) => void } } };
const api = ((globalThis as unknown as { browser?: Api }).browser ?? (globalThis as unknown as { chrome: Api }).chrome);

const ID = /^[\w-]{11}$/;

export function videoFromUrl(href: string): { videoId: string; kind: Watch['kind'] } | null {
  let u: URL; try { u = new URL(href); } catch { return null; }
  const s = /^\/shorts\/([\w-]{11})/.exec(u.pathname); if (s) return { videoId: s[1], kind: 'short' };
  const l = /^\/live\/([\w-]{11})/.exec(u.pathname); if (l) return { videoId: l[1], kind: 'live' };
  const v = u.searchParams.get('v');
  return u.pathname === '/watch' && v && ID.test(v) ? { videoId: v, kind: 'video' } : null;
}

const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** What extension/meta.js published for a video: YouTube's own player data (videoDetails), the same on every layout. */
export function pageDetails(doc: Document, videoId: string): { title: string; channel: string; channelId: string; length: number; live: boolean } | null {
  try {
    const all = JSON.parse(doc.documentElement.getAttribute('data-tv-videos') || '{}') as Record<string, { title: string; channel: string; channelId: string; length: number; live: boolean }>;
    return all[videoId] ?? null;
  } catch { return null; }
}

/**
 * Title, channel and channel id for a video, from the best source that has them: the player data (meta.js), then what the page shows,
 * then the player's media session; empty strings when a part is not known yet (the tracker fills it in when it arrives).
 */
export function readMeta(doc: Document, videoId = ''): { title: string; channel: string; channelId: string | null; length: number | null; live: boolean; avatar: string | null } {
  const page = videoId ? pageDetails(doc, videoId) : null;
  const ms = (doc.defaultView?.navigator as Navigator | undefined)?.mediaSession?.metadata;
  // the DOM, desktop first and then the mobile site; best guesses, which is why the player data comes first
  const title = page?.title || text(doc.querySelector('ytd-watch-metadata h1, ytm-slim-video-metadata-section-renderer h2, .slim-video-information-title')) || ms?.title || '';
  const owner = doc.querySelector('ytd-watch-metadata #owner ytd-channel-name a, #owner ytd-channel-name a, ytd-reel-video-renderer[is-active] #channel-name a, ytm-slim-owner-renderer a[href*="/channel/"], ytm-slim-owner-renderer a[href^="/@"]');
  const channel = page?.channel || text(owner) || ms?.artist || '';
  const href = owner?.getAttribute('href') ?? '';
  const channelId = page?.channelId || /\/channel\/(UC[\w-]{22})/.exec(href)?.[1] || null;
  // the channel's picture, from the owner block only (a comment's or a suggestion's picture would be the wrong channel)
  let avatar: string | null = null;
  // first the picture YouTube's data gives for this channel id (meta.js data-tv-avatars), then the owner block on the page
  if (channelId) { try { avatar = safeAvatar(String((JSON.parse(doc.documentElement.getAttribute('data-tv-avatars') || '{}') as Record<string, unknown>)[channelId] || '')); } catch { /* ignore */ } }
  if (!avatar) for (const img of doc.querySelectorAll('yt-reel-channel-bar-view-model img, yt-decorated-avatar-view-model img, ytm-slim-owner-renderer img, yt-compact-channel-bar-view-model img, yt-channel-bar-header-view-model img, ytd-watch-metadata #owner img, ytd-reel-video-renderer[is-active] #channel-info img, ytm-reel-player-header-renderer img')) {
    avatar = safeAvatar((img as HTMLImageElement).currentSrc || (img as HTMLImageElement).src); if (avatar) break;
  }
  return { title, channel, channelId, length: page?.length || null, live: !!page?.live, avatar };
}

export function start(doc: Document, send: (w: Watch) => void, device: string | null = null): { sync: () => void; stop: () => void; tracker: PlayTracker } {
  const win = doc.defaultView!;
  const tracker = new PlayTracker({ now: () => Date.now(), device, onWatch: send });
  const video = (): HTMLVideoElement | null => activeVideo(doc);
  // an ad playing in the player (desktop and mobile classes), or a sponsored Short in the Shorts feed (owner, round 13: ads were counted)
  const AD_PLAYER = '.html5-video-player.ad-showing, #movie_player.ad-showing, .html5-video-player.ad-interrupting, .ytp-ad-player-overlay, .ytp-ad-player-overlay-layout, .ytp-ad-preview-container, .ytm-ad-progress-bar';
  const AD_SHORT = 'ad-badge-view-model, ytm-ad-badge-renderer, .ad-badge, ytm-ad-slot-renderer, ad-slot-renderer, ytm-reel-player-ad-overlay-renderer, reel-player-ad-overlay, [aria-label="Sponsored"], [aria-label="Ad"]';
  const isAd = (): boolean => {
    if (doc.querySelector(AD_PLAYER)) return true;
    if (!/^\/shorts\//.test(win.location.pathname)) return false;
    const v = video(); if (!v) return false;
    // the Short on screen: the nearest reel container around the playing video
    const reel = v.closest('shorts-video, ytm-reel-item-renderer, ytd-reel-video-renderer, .reel-player-overlay-renderer, [class*="reel-video"], [class*="carousel-item"]') ?? v.parentElement?.parentElement?.parentElement;
    return !!reel?.querySelector(AD_SHORT);
  };

  const sync = () => {
    const v = video(), cur = videoFromUrl(win.location.href);
    if (!cur) { tracker.leave(); return; }
    const m = readMeta(doc, cur.videoId), playerLen = v && Number.isFinite(v.duration) && v.duration > 0 && v.duration < 86_400 ? v.duration : null;
    const info: VideoInfo = { videoId: cur.videoId, kind: m.live && cur.kind === 'video' ? 'live' : cur.kind, title: m.title, channel: m.channel, channelId: m.channelId, length: playerLen ?? m.length, avatar: m.avatar };
    tracker.load(info);
    tracker.update(info);
    tracker.setAd(isAd(), v?.currentTime ?? 0);
    // Reconcile with what the element is really doing. The script can attach after playback started (install, reload, a slow page), and
    // then the `playing` event was never seen; without this that whole watch would count as zero.
    if (v) {
      if (!v.paused && !v.ended && v.readyState >= 3) tracker.playing(v.currentTime);
      else tracker.paused(v.currentTime);
    }
  };

  const onEvent = (e: Event) => {
    // not `instanceof HTMLVideoElement`: in a content script's isolated world that can be a different constructor than the page's
    const v = e.target as HTMLVideoElement | null;
    if (!v || v.tagName !== 'VIDEO') return;
    sync();
    switch (e.type) {
      case 'playing': tracker.playing(v.currentTime); break;
      case 'pause': case 'waiting': tracker.paused(v.currentTime); break;
      case 'ended': tracker.ended(v.currentTime); break;
      case 'timeupdate': case 'seeked': tracker.progress(v.currentTime); break;
    }
  };
  const types = ['playing', 'pause', 'waiting', 'ended', 'timeupdate', 'seeked'];
  for (const t of types) doc.addEventListener(t, onEvent, true);
  // Every second: reconcile with the page. Every 3rd second: send the watch so far, so it appears in the stats while the video is still playing.
  let ticks = 0, lastSent = '';
  const timer = win.setInterval(() => {
    sync();
    if (++ticks % 3 !== 0) return;
    const w = tracker.snapshot();
    if (w && `${w.id}:${w.ms}` !== lastSent) { lastSent = `${w.id}:${w.ms}`; send(w); }
  }, 1000);
  const bye = () => tracker.leave();
  win.addEventListener('pagehide', bye);
  win.addEventListener('beforeunload', bye);
  doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'hidden') { /* keep the watch: a hidden tab can still play */ } });
  return { sync, tracker, stop: () => { for (const t of types) doc.removeEventListener(t, onEvent, true); win.clearInterval(timer); win.removeEventListener('pagehide', bye); win.removeEventListener('beforeunload', bye); tracker.leave(); } };
}

// the extension entry: only when running as a content script (not when imported by tests)
if (typeof document !== 'undefined' && (globalThis as unknown as { __TV_TEST__?: boolean }).__TV_TEST__ !== true && api?.runtime?.sendMessage) {
  // when this script started (host.ts reports it: a video screen that never came up because this had not run yet shows as -1)
  (window as unknown as { __tvContent?: number }).__tvContent = performance.now();
  const pending: Watch[] = [];
  const flush = async () => {
    while (pending.length) {
      try { await api.runtime.sendMessage({ type: 'watch', watch: pending[0] }); pending.shift(); } catch { return; } // extension reloaded: keep it for the next try
    }
  };
  let account = '';
  const desk = globalThis as unknown as { __tvNew?: boolean; __tvDeskWatched?: (w: Watch) => void };
  const send = (w: Watch) => { const one = account ? { ...w, account } : w; pending.push(one); void flush(); desk.__tvDeskWatched?.(one); };
  if (embed) { const hush = () => { for (const v of document.querySelectorAll('video')) if (!v.muted) v.muted = true; }; document.addEventListener('play', hush, true); document.addEventListener('volumechange', hush, true); hush(); wearLook(); } // the player screen turns the sound on when a video starts silent: a preview stays quiet
  else if (tvOff) { void Promise.resolve(api.runtime.sendMessage({ type: 'cover', on: false })).catch(() => undefined); offButton(); } // ?tv=off: nothing restyled, only our button; its network rules go, the history is still recorded
  else if (desk.__tvNew) offButton(); // the new viewer draws the page itself: nothing of the old one's is put on it
  else wearLook();
  api.runtime.onMessage?.addListener(((m: unknown, _s: unknown, answer: (v: unknown) => void) => { if ((m as { type?: string } | null)?.type === 'tv-off?') answer(tvOff); }) as (m: unknown) => void);
  if (!embed) Promise.resolve(api.runtime.sendMessage({ type: 'device' })).then((r) => { account = (r as { account?: string } | undefined)?.account ?? ''; start(document, send, (r as { device?: string } | undefined)?.device ?? null); }).catch(() => start(document, send, null));
}

function wearLook(): void {
  // The app's look on YouTube (theme colours and captions, set in TurboViewer's settings); read again whenever this tab comes back.
  let lastLook: Look = normalizeLook(null);
  // the own player and Shorts screens on a computer (desktop-own.ts) are decided first: applyLook then picks the page script that matches
  const look = () => Promise.resolve(api.runtime.sendMessage({ type: 'look' })).then((l) => { (window as unknown as { __tvLookAt?: number }).__tvLookAt = performance.now(); lastLook = normalizeLook(l ?? null); desktopOwn(lastLook); applyLook({ ...lastLook, page: 'off' }); /* a computer's YouTube pages are never recoloured */ }).catch(() => undefined);
  watchDesktopOwn(() => lastLook);
  // the quality row in YouTube's own player menu (quality-menu.ts) keeps its choice as the default, like TurboViewer's settings
  (window as unknown as { __tvSaveQuality?: (q: string) => void }).__tvSaveQuality = (q) => { void Promise.resolve(api.runtime.sendMessage({ type: 'set-quality', q })).catch(() => undefined); };
  void look();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void look(); });
  api.runtime.onMessage?.addListener((m) => { if ((m as { type?: string } | null)?.type === 'look-changed') void look(); });
  offButton();
}

function offButton(): void {
  addMastheadButton(document, () => { void Promise.resolve(api.runtime.sendMessage({ type: 'open-stats' })).catch(() => undefined); });
}

/** The app's round badge in one colour (extension/icons/icon-mono.svg, put in by scripts/build.mjs; user's pick, 29 Dec). It takes YouTube's text colour. */
declare const __TV_EMBLEM__: string;

/** A TurboViewer button in youtube.com's top bar, next to the account button: opens (or switches to) the stats tab. */
function addMastheadButton(doc: Document, open: () => void): void {
  if (location.hostname !== 'www.youtube.com') return;
  const put = () => {
    const end = doc.querySelector('ytd-masthead #end');
    if (!end || doc.getElementById('tv-masthead')) return;
    const b = doc.createElement('button');
    b.id = 'tv-masthead'; b.type = 'button'; b.title = 'TurboViewer: your stats'; b.setAttribute('aria-label', 'Open TurboViewer');
    b.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;margin:0 4px;border:0;border-radius:9999px;background:transparent;color:var(--yt-sys-color-baseline--text-primary, var(--yt-spec-text-primary, #888));cursor:pointer';
    b.innerHTML = typeof __TV_EMBLEM__ === 'string' ? __TV_EMBLEM__ : '';
    b.firstElementChild?.setAttribute('width', '32'); b.firstElementChild?.setAttribute('height', '32'); b.firstElementChild?.setAttribute('aria-hidden', 'true');
    b.addEventListener('click', open);
    end.insertBefore(b, end.firstChild);
  };
  put();
  new MutationObserver(put).observe(doc.documentElement, { childList: true, subtree: true });
}
