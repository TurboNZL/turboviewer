/**
 * Runs in youtube.com's own page world (extension, www.youtube.com, after meta.js). The Android app runs all its page scripts in that world; the
 * extension's run in an isolated one, which cannot see what meta.js hands out there. This passes three things across, as plain text events:
 *  - 'tv-feed': the cards of the watch page's "up next" list (feed-collect.ts over the page's own data), for TurboViewer's player screen;
 *  - 'tv-seq': the ids of the Shorts YouTube lines up next, for next/previous on TurboViewer's Shorts screen;
 *  - <html data-tv-lastplay / data-tv-lastpause>: which script last started or paused a video (function and file names only), so a video that starts or
 *    stops by itself can be traced in the diagnostics report (owner, round 19: "pausing the desktop player unpauses automatically").
 */
import { startActs } from './yt-acts.ts';
import { startFeeds } from './feed-collect.ts';
import { sequenceIds } from './shorts-page.ts';
import { startCallTrace } from './call-trace.ts';
import { findCommentsToken } from '../core/comments.ts';
import { tvOff } from './tv-off.ts';

const w = window as unknown as Window & { __tvAnySeen?: (o: unknown) => void; __tvMainDesk?: boolean };

function caller(): string {
  // the first frame outside this file: "function@file:line", names only (no addresses, no query)
  const lines = String(new Error().stack || '').split('\n').slice(2);
  for (const l of lines) {
    if (/main-desk|chrome-extension:|moz-extension:/.test(l)) continue;
    const m = /at (?:async )?([\w.$<>]*)\s*\(?(?:[^()\s]*\/)?([\w.-]+?)(?:\?[^:)]*)?:(\d+):\d+\)?/.exec(l);
    if (m) return `${(m[1] || 'anon').slice(0, 40)}@${m[2]!.slice(0, 30)}:${m[3]}`;
  }
  return 'unknown';
}

if (!w.__tvMainDesk && location.hostname === 'www.youtube.com' && tvOff) {
  // ?tv=off: nothing of YouTube's is wrapped or read, but for the comment-call notes a recording needs (call-trace.ts), which only watch
  w.__tvMainDesk = true;
  w.__tvAnySeen = startCallTrace(w as never, (type, detail) => { try { document.dispatchEvent(new CustomEvent(type, { detail })); } catch { /* ignore */ } });
} else if (!w.__tvMainDesk && location.hostname === 'www.youtube.com') {
  w.__tvMainDesk = true;
  // (2026-12-15, the desktop rebuild) TurboViewer's page is now part of this document (host.ts), so a key pressed in it also reaches YouTube's own
  // shortcuts on the window and the document (space would play and pause twice, k/j/l would act twice). While TurboViewer is up (html.tv-host) a key
  // the person pressed is not passed to YouTube's own key listeners; keys our scripts send to YouTube on purpose (not trusted) still are.
  {
    const KEYS = new Set(['keydown', 'keyup', 'keypress']);
    const wrapped = new WeakMap<object, EventListener>();
    const proto = EventTarget.prototype, add = proto.addEventListener, remove = proto.removeEventListener;
    const gated = (t: unknown) => t === window || t === document || t === document.documentElement || t === document.body;
    proto.addEventListener = function (this: EventTarget, type: string, l: EventListenerOrEventListenerObject | null, o?: boolean | AddEventListenerOptions) {
      if (!l || !KEYS.has(type) || !gated(this)) return add.call(this, type, l, o);
      let f = wrapped.get(l);
      if (!f) {
        f = function (this: unknown, e: Event) {
          if (e.isTrusted && document.documentElement.classList.contains('tv-host')) return;
          return typeof l === 'function' ? l.call(this, e) : l.handleEvent(e);
        };
        wrapped.set(l, f);
      }
      return add.call(this, type, f, o);
    };
    proto.removeEventListener = function (this: EventTarget, type: string, l: EventListenerOrEventListenerObject | null, o?: boolean | EventListenerOptions) {
      return remove.call(this, type, (l && KEYS.has(type) && wrapped.get(l)) || l, o);
    };
  }
  const fire = (type: string, detail: string) => { try { document.dispatchEvent(new CustomEvent(type, { detail })); } catch { /* ignore */ } };

  // (30 Dec) The video page's own data already says where its comments start: published for the watch screen (which cannot see this world), so it
  // does not ask YouTube for the whole answer again just to find that out.
  const commentsAt = (o: unknown) => {
    // a move inside YouTube's site answers with the player and the page data together, in a list
    if (Array.isArray(o)) { for (const x of o.slice(0, 6)) commentsAt(x); return; }
    const inner = (o as { watchNextResponse?: unknown; response?: unknown } | null)?.watchNextResponse ?? (o as { response?: unknown } | null)?.response;
    if (inner) { commentsAt(inner); return; }
    try {
      const x = o as { contents?: { twoColumnWatchNextResults?: unknown }; currentVideoEndpoint?: { watchEndpoint?: { videoId?: string } } } | null;
      const id = x?.currentVideoEndpoint?.watchEndpoint?.videoId;
      if (!id || !x?.contents?.twoColumnWatchNextResults) return;
      const token = findCommentsToken(x);
      if (token) document.documentElement.setAttribute('data-tv-ctoken', JSON.stringify([id, token]));
    } catch { /* never break the page */ }
  };
  document.documentElement?.setAttribute('data-tv-ctoken', '[]'); // says it is being looked for
  document.addEventListener('DOMContentLoaded', () => commentsAt((window as { ytInitialData?: unknown }).ytInitialData));

  // Home too (round 22, owner: "I got no recommendations even though I'm logged in"): the page under TurboViewer's Home is youtube.com/ itself, signed in,
  // so its own suggestions are taken from it instead of a second request from the extension (which some browsers send without the sign-in)
  startFeeds(window, (page, json) => { if (page === 'watch') fire('tv-feed', json); else if (page === 'home') fire('tv-home', json); return true; });
  // Home's Load more (24 Dec): asked for with YouTube's own continuation (feed-collect.ts). Scrolling its page did nothing here, because that list is
  // hidden under TurboViewer, and while a video played nothing was asked at all unless Home had already loaded a second part by itself.
  document.addEventListener('tv-home-more', () => { void window.__tvFeedNext?.('home'); });
  // Only the watch page's lists are wanted here: every other response YouTube parses (Home, the guide, settings in storage) is let through untouched,
  // so this world does no extra work on them (round 20: the desktop page was slower to start with every parsed object walked).
  const feedSeen = (w as { __tvFeedSeen?: (o: unknown, s: string) => void }).__tvFeedSeen;
  if (feedSeen) (w as { __tvFeedSeen?: (o: unknown, s: string) => void }).__tvFeedSeen = (o, s) => {
    commentsAt(o);
    const x = o as { contents?: { twoColumnWatchNextResults?: unknown }; onResponseReceivedEndpoints?: unknown } | null;
    const id = (x as { endpoint?: { browseEndpoint?: { browseId?: unknown } } } | null)?.endpoint?.browseEndpoint?.browseId;
    if (/^\/(watch|$)/.test(location.pathname) || x?.contents?.twoColumnWatchNextResults || id === 'FEwhat_to_watch') feedSeen(o, s);
  };

  let lastSeq = '';
  const traceSeen = startCallTrace(w as never, fire); // YouTube's own comment like / reply calls, as key names only (call-trace.ts)
  w.__tvAnySeen = (o) => {
    traceSeen(o);
    // the order of Shorts only matters on a Shorts page (or for the response that lines them up)
    if (!/^\/shorts\//.test(location.pathname) && !Array.isArray((o as { entries?: unknown } | null)?.entries)) return;
    try {
      const ids = sequenceIds(o).slice(0, 60);
      const j = JSON.stringify(ids);
      if (ids.length && j !== lastSeq) { lastSeq = j; fire('tv-seq', j); }
    } catch { /* never break the page */ }
  };

  startActs(fire); // Watch later, notifications, search… (yt-acts.ts)

  const mark = (k: string) => { try { document.documentElement.setAttribute(k, JSON.stringify({ at: Date.now(), by: caller() })); } catch { /* ignore */ } };
  const P = HTMLMediaElement.prototype, play = P.play, pause = P.pause;
  P.play = function (this: HTMLMediaElement) { mark('data-tv-lastplay'); return play.call(this); };
  P.pause = function (this: HTMLMediaElement) { mark('data-tv-lastpause'); return pause.call(this); };
}
