/**
 * Runs in youtube.com's own page world (extension, www.youtube.com, after meta.js). The Android app runs all its page scripts in that world; the
 * extension's run in an isolated one, which cannot see what meta.js hands out there. This passes three things across, as plain text events:
 *  - 'tv-feed': the cards of the watch page's "up next" list (feed-collect.ts over the page's own data), for TurboViewer's player screen;
 *  - 'tv-seq': the ids of the Shorts YouTube lines up next, for next/previous on TurboViewer's Shorts screen;
 *  - <html data-tv-lastplay / data-tv-lastpause>: which script last started or paused a video (function and file names only), so a video that starts or
 *    stops by itself can be traced in the diagnostics report (owner, round 19: "pausing the desktop player unpauses automatically").
 */
import { startFeeds } from './feed-collect.ts';
import { sequenceIds } from './shorts-page.ts';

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

if (!w.__tvMainDesk && location.hostname === 'www.youtube.com') {
  w.__tvMainDesk = true;
  const fire = (type: string, detail: string) => { try { document.dispatchEvent(new CustomEvent(type, { detail })); } catch { /* ignore */ } };

  startFeeds(window, (page, json) => { if (page === 'watch') fire('tv-feed', json); return true; });

  let lastSeq = '';
  w.__tvAnySeen = (o) => {
    try {
      const ids = sequenceIds(o).slice(0, 60);
      const j = JSON.stringify(ids);
      if (ids.length && j !== lastSeq) { lastSeq = j; fire('tv-seq', j); }
    } catch { /* never break the page */ }
  };

  const mark = (k: string) => { try { document.documentElement.setAttribute(k, JSON.stringify({ at: Date.now(), by: caller() })); } catch { /* ignore */ } };
  const P = HTMLMediaElement.prototype, play = P.play, pause = P.pause;
  P.play = function (this: HTMLMediaElement) { mark('data-tv-lastplay'); return play.call(this); };
  P.pause = function (this: HTMLMediaElement) { mark('data-tv-lastpause'); return pause.call(this); };
}
