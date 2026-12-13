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

  // Home too (round 22, owner: "I got no recommendations even though I'm logged in"): the page under TurboViewer's Home is youtube.com/ itself, signed in,
  // so its own suggestions are taken from it instead of a second request from the extension (which some browsers send without the sign-in)
  startFeeds(window, (page, json) => { if (page === 'watch') fire('tv-feed', json); else if (page === 'home') fire('tv-home', json); return true; });
  document.addEventListener('tv-home-more', () => { try { (w as { __tvFeedMore?: () => boolean }).__tvFeedMore?.(); } catch { /* ignore */ } });
  // Only the watch page's lists are wanted here: every other response YouTube parses (Home, the guide, settings in storage) is let through untouched,
  // so this world does no extra work on them (round 20: the desktop page was slower to start with every parsed object walked).
  const feedSeen = (w as { __tvFeedSeen?: (o: unknown, s: string) => void }).__tvFeedSeen;
  if (feedSeen) (w as { __tvFeedSeen?: (o: unknown, s: string) => void }).__tvFeedSeen = (o, s) => {
    const x = o as { contents?: { twoColumnWatchNextResults?: unknown }; onResponseReceivedEndpoints?: unknown } | null;
    const id = (x as { endpoint?: { browseEndpoint?: { browseId?: unknown } } } | null)?.endpoint?.browseEndpoint?.browseId;
    if (/^\/(watch|$)/.test(location.pathname) || x?.contents?.twoColumnWatchNextResults || id === 'FEwhat_to_watch') feedSeen(o, s);
  };

  let lastSeq = '';
  w.__tvAnySeen = (o) => {
    // the order of Shorts only matters on a Shorts page (or for the response that lines them up)
    if (!/^\/shorts\//.test(location.pathname) && !Array.isArray((o as { entries?: unknown } | null)?.entries)) return;
    try {
      const ids = sequenceIds(o).slice(0, 60);
      const j = JSON.stringify(ids);
      if (ids.length && j !== lastSeq) { lastSeq = j; fire('tv-seq', j); }
    } catch { /* never break the page */ }
  };

  // A card's "Save to Watch later" on TurboViewer's Home (round 20, owner: "videos don't have their ellipse button context menus"): the same call YouTube's own
  // menu makes, signed the way YouTube's page signs its calls (SAPISIDHASH from the page's own cookie), from this page only, for one video id at a time.
  document.addEventListener('tv-act', (e) => {
    let m: { a?: string; id?: string; n?: number } = {};
    try { m = JSON.parse(String((e as CustomEvent).detail || '{}')) as typeof m; } catch { return; }
    if (m.a !== 'wl' || typeof m.id !== 'string' || !/^[\w-]{6,20}$/.test(m.id)) return;
    const n = Number(m.n) || 0;
    void saveToWatchLater(m.id).then((why) => fire('tv-act-done', JSON.stringify({ n, ok: !why, why })));
  });

  const mark = (k: string) => { try { document.documentElement.setAttribute(k, JSON.stringify({ at: Date.now(), by: caller() })); } catch { /* ignore */ } };
  const P = HTMLMediaElement.prototype, play = P.play, pause = P.pause;
  P.play = function (this: HTMLMediaElement) { mark('data-tv-lastplay'); return play.call(this); };
  P.pause = function (this: HTMLMediaElement) { mark('data-tv-lastpause'); return pause.call(this); };
}

async function authHeader(): Promise<string> {
  const jar = new Map(document.cookie.split(/;\s*/).map((c) => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)] as [string, string]; }));
  const sid = jar.get('SAPISID') || jar.get('__Secure-3PAPISID');
  if (!sid) return '';
  const ts = Math.floor(Date.now() / 1000), origin = 'https://www.youtube.com';
  const hash = async (v: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${ts} ${v} ${origin}`)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const h = await hash(sid);
  const p1 = jar.get('__Secure-1PAPISID'), p3 = jar.get('__Secure-3PAPISID');
  return `SAPISIDHASH ${ts}_${h}` + (p1 ? ` SAPISID1PHASH ${ts}_${await hash(p1)}` : '') + (p3 ? ` SAPISID3PHASH ${ts}_${await hash(p3)}` : '');
}
/** Adds a video to the signed-in account's Watch later list; '' when YouTube said it worked, otherwise a short reason (a word, for the page to show). */
async function saveToWatchLater(id: string): Promise<string> {
  try {
    const cfg = (window as unknown as { ytcfg?: { get: (k: string) => unknown } }).ytcfg;
    const ctx = cfg?.get('INNERTUBE_CONTEXT');
    if (!ctx) return 'not ready';
    const auth = await authHeader();
    if (!auth) return 'not signed in';
    const headers: Record<string, string> = {
      'content-type': 'application/json', authorization: auth, 'x-origin': 'https://www.youtube.com',
      'x-goog-authuser': String(cfg!.get('SESSION_INDEX') ?? '0'),
      'x-youtube-client-name': String(cfg!.get('INNERTUBE_CONTEXT_CLIENT_NAME') ?? '1'), 'x-youtube-client-version': String(cfg!.get('INNERTUBE_CONTEXT_CLIENT_VERSION') ?? ''),
    };
    const page = cfg!.get('DELEGATED_SESSION_ID'); if (typeof page === 'string' && page) headers['x-goog-pageid'] = page;
    const r = await fetch('/youtubei/v1/browse/edit_playlist?prettyPrint=false', { method: 'POST', credentials: 'include', headers, body: JSON.stringify({ context: ctx, playlistId: 'WL', actions: [{ addedVideoId: id, action: 'ACTION_ADD_VIDEO' }] }) });
    if (!r.ok) return `refused ${r.status}`;
    const j = await r.json() as { status?: string };
    return j.status === 'STATUS_SUCCEEDED' || j.status === undefined ? '' : 'refused';
  } catch { return 'failed'; }
}
