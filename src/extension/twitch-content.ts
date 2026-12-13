/**
 * Runs on twitch.tv (docs/twitch-plan.md, phase 1): records what is watched there the way content.ts does on YouTube, with the same tracker, so live
 * streams, past streams and clips land in the same history with `platform: 'twitch'`. It reads the channel, title and category from the page (Twitch has
 * no player data like YouTube's; the selectors are guesses until the owner's first report) and counts no time while Twitch shows an ad.
 * It never changes the page and sends nothing anywhere but the extension's own background script.
 */
import { activeVideo } from './active-video.ts';
import { PlayTracker, type VideoInfo } from '../core/tracker.ts';
import { twitchFromUrl, TW, type TwitchPage } from '../core/twitch.ts';
import type { Watch } from '../core/model.ts';

type Api = { runtime: { sendMessage: (m: unknown) => Promise<unknown> | void } };
const api = ((globalThis as unknown as { browser?: Api }).browser ?? (globalThis as unknown as { chrome: Api }).chrome);
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
const meta = (doc: Document, p: string) => (doc.querySelector(`meta[property="${p}"], meta[name="${p}"]`)?.getAttribute('content') ?? '').trim();

/** Title, channel name, channel id and category of what plays, from the page; empty when not shown yet (the tracker fills them in later). */
export function readTwitch(doc: Document, page: TwitchPage): { title: string; channel: string; channelId: string | null; category: string } {
  const title = text(doc.querySelector('[data-a-target="stream-title"], [data-a-target="video-title"], [data-test-selector="stream-info-card-component__subtitle"]')) || text(doc.querySelector('h2[title]')) || '';
  const h1 = doc.querySelector('h1');
  const channel = text(h1) || meta(doc, 'og:title').replace(/\s*-\s*Twitch$/i, '') || page.login || '';
  let channelId = page.channelId;
  if (!channelId) {
    // past streams and clips: the channel link around the name
    const href = h1?.closest('a[href]')?.getAttribute('href') ?? doc.querySelector('a[data-a-target="watch-channel-link"], a[data-test-selector="clips-watch-full-button"]')?.getAttribute('href') ?? '';
    const login = /^\/([a-z0-9_]{3,25})(\/|$)/i.exec(href)?.[1];
    if (login) channelId = `${TW}${login.toLowerCase()}`;
  }
  const category = text(doc.querySelector('[data-a-target="stream-game-link"], a[data-a-target="video-info-game-boxart-link"]')).slice(0, 120);
  return { title: title || (page.kind === 'live' ? `${channel || page.login} live` : ''), channel, channelId, category };
}

/** Twitch marks an ad in its player with these (guesses; the stream itself carries the ad, so nothing removes it, it is only not counted). */
const AD = '[data-a-target="video-ad-label"], [data-a-target="video-ad-countdown"], [data-test-selector="sad-overlay"], .stream-display-ad__wrapper, [aria-label="Ad"]';

export function startTwitch(doc: Document, send: (w: Watch) => void, device: string | null = null): { sync: () => void; stop: () => void } {
  const win = doc.defaultView!;
  let category = '';
  const tracker = new PlayTracker({ now: () => Date.now(), device, onWatch: (w) => send({ ...w, platform: 'twitch', ...(category ? { category } : {}) }) });
  let last: TwitchPage | null = null;
  const sync = () => {
    const v = activeVideo(doc);
    let cur = twitchFromUrl(win.location.href);
    // Twitch keeps playing a stream in a small corner player while you browse other pages: it is still the same watch (not on the front page, which plays its own)
    if (!cur && last && v && !v.paused && win.location.pathname !== '/') cur = last;
    if (!cur) { tracker.leave(); last = null; return; }
    last = cur;
    const m = readTwitch(doc, cur);
    if (m.category) category = m.category;
    const len = cur.kind !== 'live' && v && Number.isFinite(v.duration) && v.duration > 0 && v.duration < 86_400 ? v.duration : null;
    const info: VideoInfo = { videoId: cur.videoId, kind: cur.kind, title: m.title, channel: m.channel, channelId: m.channelId, length: len };
    tracker.load(info);
    tracker.update(info);
    tracker.setAd(!!doc.querySelector(AD), v?.currentTime ?? 0);
    if (v) {
      if (!v.paused && !v.ended && v.readyState >= 3) tracker.playing(v.currentTime);
      else tracker.paused(v.currentTime);
    }
  };
  const onEvent = (e: Event) => {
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
  let ticks = 0, lastSent = '';
  const timer = win.setInterval(() => {
    sync();
    if (++ticks % 3 !== 0) return;
    const w = tracker.snapshot();
    if (w && `${w.id}:${w.ms}` !== lastSent) { lastSent = `${w.id}:${w.ms}`; send({ ...w, platform: 'twitch', ...(category ? { category } : {}) }); }
  }, 1000);
  const bye = () => tracker.leave();
  win.addEventListener('pagehide', bye);
  return { sync, stop: () => { for (const t of types) doc.removeEventListener(t, onEvent, true); win.clearInterval(timer); win.removeEventListener('pagehide', bye); tracker.leave(); } };
}

if (typeof document !== 'undefined' && (globalThis as unknown as { __TV_TEST__?: boolean }).__TV_TEST__ !== true && api?.runtime?.sendMessage) {
  const pending: Watch[] = [];
  const flush = async () => {
    while (pending.length) {
      try { await api.runtime.sendMessage({ type: 'watch', watch: pending[0] }); pending.shift(); } catch { return; }
    }
  };
  let account = '';
  const send = (w: Watch) => { pending.push(account ? { ...w, account } : w); void flush(); };
  Promise.resolve(api.runtime.sendMessage({ type: 'device' })).then((r) => { account = (r as { account?: string } | undefined)?.account ?? ''; startTwitch(document, send, (r as { device?: string } | undefined)?.device ?? null); }).catch(() => startTwitch(document, send, null));
}
