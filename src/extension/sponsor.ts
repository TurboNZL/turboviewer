import { segmentAt, segmentsOf, sponsorUrl, type Segment } from '../core/sponsor.ts';
import { playerVideo } from './active-video.ts';
import { playerCall } from './player-api.ts';

/** Skips sponsor segments on a watch page, when the person has switched it on. Nothing is asked of anyone while it is off. */
let timer = 0, id = '', list: Segment[] = [], done = new Set<Segment>();

async function load(want: string): Promise<void> {
  try {
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(want))), (b) => b.toString(16).padStart(2, '0')).join('');
    const res = await fetch(sponsorUrl(hash), { credentials: 'omit', referrerPolicy: 'no-referrer' });
    const found = res.ok ? segmentsOf(await res.json(), want) : []; // 404: nothing marked
    if (want === id) list = found;
  } catch { /* offline or the service is down: the video plays as it is */ }
}

function tick(doc: Document): void {
  const at = doc.defaultView?.location;
  const now = at && /^\/watch/.test(at.pathname) ? /[?&]v=([\w-]{6,20})/.exec(at.search)?.[1] ?? '' : '';
  if (now !== id) { id = now; list = []; done = new Set(); if (now) void load(now); }
  if (!list.length || doc.querySelector('.html5-video-player.ad-showing')) return;
  const v = playerVideo(doc);
  if (!v || v.paused) return;
  const s = segmentAt(list, v.currentTime, Number.isFinite(v.duration) ? v.duration : 0, done);
  if (!s) return;
  done.add(s);
  const to = Number.isFinite(v.duration) ? Math.min(s.end, v.duration) : s.end;
  playerCall(doc, 'seekTo', to, 1); // YouTube's own seek fetches from there; moving the element behind its back can leave the picture waiting
  setTimeout(() => { if (v.currentTime < to - 2) { try { v.currentTime = to; } catch { /* not seekable yet */ } } }, 250);
}

export function applySponsor(on: boolean, doc: Document = document): void {
  if (on && !timer) timer = setInterval(() => tick(doc), 250) as unknown as number;
  if (!on && timer) { clearInterval(timer); timer = 0; id = ''; list = []; }
}
