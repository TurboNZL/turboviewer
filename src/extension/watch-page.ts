/**
 * The YouTube side of TurboViewer's own player screen (Android app; the screen itself is watch-ui.ts in a WebView over the video). YouTube keeps playing the
 * video; its own controls are hidden (html.tv-own-player, player-skin.ts OWN_PLAYER_CSS). This script tells the app the state of the video (time, paused,
 * speed, quality, captions, where the video sits) whenever it changes, and runs what the screen asks (`__tvWatchCmd`): play/pause, seek, skip, sound, speed,
 * quality, captions, full screen. Watch pages only; Shorts have their own pair (shorts-page.ts).
 */
import type { Look } from '../core/look.ts';
import { pickQuality } from '../core/look.ts';
import { activeVideo } from './active-video.ts';

type Api = HTMLElement & { getAvailableQualityLevels?: () => string[]; getPlaybackQuality?: () => string; setPlaybackQualityRange?: (a: string, b?: string) => void; setPlaybackQuality?: (q: string) => void; toggleSubtitles?: () => void; isSubtitlesOn?: () => boolean };
type W = Window & { TVBridge?: { watch?: (j: string) => void; event?: (j: string) => void }; __tvWatchCmd?: (j: string) => void };

let timer = 0, last = '', curLook: Look | null = null, wasOn = false;
const onWatch = (doc: Document) => /^\/watch/.test(doc.defaultView?.location.pathname ?? '');
const playerOf = (doc: Document) => doc.querySelector('#movie_player, .html5-video-player') as Api | null;
const idOf = (doc: Document) => /[?&]v=([\w-]{6,20})/.exec(doc.defaultView?.location.search ?? '')?.[1] ?? '';

/** The state the screen draws (numbers, flags and quality names only). */
export function watchState(doc: Document): Record<string, unknown> {
  const v = activeVideo(doc), a = playerOf(doc);
  if (!v) return { on: false };
  const r = v.getBoundingClientRect();
  return {
    on: true, id: idOf(doc), t: Math.round(v.currentTime * 10) / 10, d: Number.isFinite(v.duration) ? Math.round(v.duration * 10) / 10 : 0, live: !Number.isFinite(v.duration),
    paused: v.paused, ended: v.ended, muted: v.muted || v.volume === 0, rate: v.playbackRate, q: a?.getPlaybackQuality?.() || 'auto', qs: a?.getAvailableQualityLevels?.() ?? [],
    cc: !!a?.isSubtitlesOn?.(), top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height),
  };
}

export function runWatchCommand(doc: Document, c: { a?: string; t?: number; d?: number; r?: number; q?: string }): void {
  const v = activeVideo(doc), a = playerOf(doc); if (!v) return;
  const num = (x: unknown, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : NaN);
  switch (c.a) {
    case 'toggle': v.paused ? void v.play() : v.pause(); break;
    case 'seek': { const t = num(c.t, 0, Number.isFinite(v.duration) ? v.duration : 1e9); if (!Number.isNaN(t)) v.currentTime = t; break; }
    case 'by': { const d = num(c.d, -600, 600); if (!Number.isNaN(d)) v.currentTime = Math.max(0, Math.min(Number.isFinite(v.duration) ? v.duration : 1e9, v.currentTime + d)); break; }
    case 'mute': v.muted = !v.muted; break;
    case 'rate': { const r = num(c.r, 0.25, 2); if (!Number.isNaN(r)) v.playbackRate = r; break; }
    case 'quality': {
      if (typeof c.q !== 'string') break;
      try { if (c.q === 'auto') a?.setPlaybackQualityRange?.('auto'); else { const q = pickQuality(c.q, a?.getAvailableQualityLevels?.() ?? []) ?? c.q; a?.setPlaybackQualityRange?.(q, q); a?.setPlaybackQuality?.(q); } } catch { /* not ready */ }
      break;
    }
    case 'cc': try { a?.toggleSubtitles?.(); } catch { /* none here */ } break;
    case 'full': { const el = a ?? v; if (doc.fullscreenElement) void doc.exitFullscreen?.(); else void el.requestFullscreen?.(); break; }
    default: break;
  }
  last = ''; // publish the new state at once
}

function pass(doc: Document): void {
  const w = doc.defaultView as W | null, root = doc.documentElement; if (!w || !root) return;
  const want = !!curLook?.ownPlayer && onWatch(doc);
  // in full screen YouTube's own controls are the only ones on screen (our screen is a separate view under it), so they come back there
  root.classList.toggle('tv-own-player', want && !doc.fullscreenElement);
  if (!want) { if (wasOn) { wasOn = false; last = ''; try { w.TVBridge?.watch?.('{"on":false}'); } catch { /* the app is gone */ } } return; }
  const j = JSON.stringify(watchState(doc));
  if (j !== last) { last = j; wasOn = true; try { w.TVBridge?.watch?.(j); } catch { /* the app is gone */ } }
}

/** Start or stop reporting for this page according to the look (cheap and idempotent). */
export function applyWatchPage(look: Look, doc: Document = document): void {
  curLook = look;
  const w = doc.defaultView as W | null; if (!w) return;
  w.__tvWatchCmd = (json) => { try { runWatchCommand(doc, JSON.parse(json) as never); } catch { /* ignore a bad command */ } };
  last = '';
  pass(doc);
  if (look.ownPlayer && !timer) timer = setInterval(() => pass(doc), 250) as unknown as number;
  if (!look.ownPlayer && timer) { clearInterval(timer); timer = 0; }
}
export function stopWatchPage(doc: Document = document): void {
  if (timer) { clearInterval(timer); timer = 0; }
  if (curLook) { curLook = { ...curLook, ownPlayer: false }; pass(doc); }
}
