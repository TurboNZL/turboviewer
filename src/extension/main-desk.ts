/**
 * Runs in youtube.com's own page world (extension, www.youtube.com, after meta.js). The Android app runs all its page scripts in that world; the
 * extension's run in an isolated one, which cannot see what meta.js hands out there. This passes three things across, as plain text events:
 *  - 'tv-feed': the cards of the watch page's "up next" list (feed-collect.ts over the page's own data), for TurboViewer's player screen;
 *  - 'tv-seq': the ids of the Shorts YouTube lines up next, for next/previous on TurboViewer's Shorts screen;
 *  - <html data-tv-lastplay / data-tv-lastpause>: which script last started or paused a video (function and file names only), so a video that starts or
 *    stops by itself can be traced in the diagnostics report (owner, round 19: "pausing the desktop player unpauses automatically").
 */
import { parseFeed } from '../core/feed.ts';
import { parseNotifications } from '../core/notifications.ts';
import { startFeeds } from './feed-collect.ts';
import { sequenceIds } from './shorts-page.ts';
import { startCallTrace } from './call-trace.ts';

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

  // Home too (round 22, owner: "I got no recommendations even though I'm logged in"): the page under TurboViewer's Home is youtube.com/ itself, signed in,
  // so its own suggestions are taken from it instead of a second request from the extension (which some browsers send without the sign-in)
  let homeJson = '', homeToken = '', moreBusy = false;
  startFeeds(window, (page, json) => { if (page === 'watch') fire('tv-feed', json); else if (page === 'home') { homeJson = json; fire('tv-home', json); } return true; });
  // (2026-12-15) Load more while a video plays (the corner player): YouTube's Home is not the page underneath then, so the next part is asked for with
  // the last continuation token Home gave, through YouTube's own browse call, and added to the cards the frame already has
  document.addEventListener('tv-home-more', () => {
    try {
      if (location.pathname === '/' || !homeToken || !homeJson) { (w as { __tvFeedMore?: () => boolean }).__tvFeedMore?.(); return; }
      if (moreBusy) return; moreBusy = true;
      void signedJson('/youtubei/v1/browse', { continuation: homeToken }, true).then((r) => {
        moreBusy = false;
        const p = r.json ? parseFeed(r.json) : null;
        homeToken = r.json ? lastToken(r.json) : '';
        if (!p || !p.cards.length) return;
        const o = JSON.parse(homeJson) as { cards?: { id?: string }[]; more?: boolean };
        const have = new Set((o.cards ?? []).map((c) => c.id));
        o.cards = [...(o.cards ?? []), ...p.cards.filter((c) => !have.has(c.id))]; o.more = !!homeToken;
        homeJson = JSON.stringify(o); fire('tv-home', homeJson);
      });
    } catch { moreBusy = false; }
  });
  // Only the watch page's lists are wanted here: every other response YouTube parses (Home, the guide, settings in storage) is let through untouched,
  // so this world does no extra work on them (round 20: the desktop page was slower to start with every parsed object walked).
  const feedSeen = (w as { __tvFeedSeen?: (o: unknown, s: string) => void }).__tvFeedSeen;
  if (feedSeen) (w as { __tvFeedSeen?: (o: unknown, s: string) => void }).__tvFeedSeen = (o, s) => {
    const x = o as { contents?: { twoColumnWatchNextResults?: unknown }; onResponseReceivedEndpoints?: unknown } | null;
    const id = (x as { endpoint?: { browseEndpoint?: { browseId?: unknown } } } | null)?.endpoint?.browseEndpoint?.browseId;
    if (location.pathname === '/' || id === 'FEwhat_to_watch') { const t = lastToken(o); if (t) homeToken = t; }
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

  // A card's "Save to Watch later" on TurboViewer's Home (round 20, owner: "videos don't have their ellipse button context menus"): the same call YouTube's own
  // menu makes, signed the way YouTube's page signs its calls (SAPISIDHASH from the page's own cookie), from this page only, for one video id at a time.
  document.addEventListener('tv-act', (e) => {
    let m: { a?: string; id?: string; n?: number; token?: string; q?: string } = {};
    try { m = JSON.parse(String((e as CustomEvent).detail || '{}')) as typeof m; } catch { return; }
    const n = Number(m.n) || 0, done = (why: string) => fire('tv-act-done', JSON.stringify({ n, ok: !why, why }));
    const okId = typeof m.id === 'string' && /^[\w-]{6,20}$/.test(m.id);
    if (m.a === 'wl' && okId) void signedCall('/youtubei/v1/browse/edit_playlist', { playlistId: 'WL', actions: [{ addedVideoId: m.id, action: 'ACTION_ADD_VIDEO' }] }).then(done);
    // round 23: "Not interested" on a video is a dislike (owner); on a Short, and "Don't recommend channel", YouTube's own feedback token from the card
    else if (m.a === 'dislike' && okId) void signedCall('/youtubei/v1/like/dislike', { target: { videoId: m.id } }).then(done);
    // round 23: Watch later, Liked videos or another list as TurboViewer's own screen: the first page of its videos
    else if (m.a === 'list' && typeof m.id === 'string' && /^[\w-]{2,64}$/.test(m.id)) void signedJson('/youtubei/v1/browse', { browseId: 'VL' + m.id }).then((r) => {
      const p = r.json ? parseFeed(r.json) : null, head = r.json ? listTitle(r.json) : '';
      fire('tv-act-done', JSON.stringify({ n, ok: !!p, why: r.why, cards: p ? p.cards.filter((c) => c.kind !== 'playlist').slice(0, 200) : [], title: head }));
    });
    // (2026-12-15, owner: "do notifications") the bell's list, YouTube's own call; 'not signed in' tells the frame to offer sign-in
    // (2026-12-15) search results as our own list; signed when signed in (your own results), plain otherwise
    else if (m.a === 'search' && typeof m.q === 'string' && m.q.trim() && m.q.length <= 200) void signedJson('/youtubei/v1/search', { query: m.q }, true).then((r) => {
      const p = r.json ? parseFeed(r.json) : null;
      fire('tv-act-done', JSON.stringify({ n, ok: !!p, why: r.why, cards: p ? p.cards.filter((c) => c.kind !== 'playlist').slice(0, 200) : [], title: '' }));
    });
    // (16 Dec, owner) YouTube's own watch history, merged into TurboViewer's History tab
    else if (m.a === 'yhist') void signedJson('/youtubei/v1/browse', { browseId: 'FEhistory' }).then((r) => {
      const p = r.json ? parseFeed(r.json) : null;
      fire('tv-act-done', JSON.stringify({ n, ok: !!p, why: r.why, cards: p ? p.cards.filter((c) => c.kind !== 'playlist').slice(0, 300) : [] }));
    });
    else if (m.a === 'notes') void signedJson('/youtubei/v1/notification/get_notification_menu', { notificationsMenuRequestType: 'NOTIFICATIONS_MENU_REQUEST_TYPE_INBOX' }).then((r) => {
      const notes = r.json ? parseNotifications(r.json) : [];
      fire('tv-act-done', JSON.stringify({ n, ok: !!r.json, why: r.why, notes }));
    });
    // (16 Dec) a notification marked read: the request YouTube sends when one is opened (token from the notification itself, core/notifications.ts)
    else if (m.a === 'noteRead' && typeof m.token === 'string' && /^[A-Za-z0-9_\-=%+/]{20,4000}$/.test(m.token)) void signedCall('/youtubei/v1/notification/record_interactions', { serializedRecordNotificationInteractionsRequest: m.token }).then(done);
    else if (m.a === 'fb' && typeof m.token === 'string' && /^[A-Za-z0-9_\-=%+/]{20,2000}$/.test(m.token)) void signedCall('/youtubei/v1/feedback', { feedbackTokens: [m.token], isFeedbackTokenUnencrypted: false, shouldMerge: false }).then(done);
  });

  const mark = (k: string) => { try { document.documentElement.setAttribute(k, JSON.stringify({ at: Date.now(), by: caller() })); } catch { /* ignore */ } };
  const P = HTMLMediaElement.prototype, play = P.play, pause = P.pause;
  P.play = function (this: HTMLMediaElement) { mark('data-tv-lastplay'); return play.call(this); };
  P.pause = function (this: HTMLMediaElement) { mark('data-tv-lastpause'); return pause.call(this); };
}

/** The last "load more" token in a feed response (continuationItemRenderer > continuationEndpoint > continuationCommand > token), or ''. */
function lastToken(j: unknown): string {
  let out = '', budget = 20000;
  const walk = (v: unknown): void => {
    if (!v || typeof v !== 'object' || --budget < 0) return;
    if (Array.isArray(v)) { for (const x of v) walk(x); return; }
    const t = (v as { continuationItemRenderer?: { continuationEndpoint?: { continuationCommand?: { token?: unknown } } } }).continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
    if (typeof t === 'string' && /^[\w%=-]{10,2000}$/.test(t)) out = t;
    for (const x of Object.values(v)) walk(x);
  };
  walk(j);
  return out;
}

/** A playlist page's own title (its header), or ''. */
function listTitle(j: unknown): string {
  let out = '', budget = 3000;
  const walk = (v: unknown, d: number): void => {
    if (out || budget-- <= 0 || d > 14 || !v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    for (const k of ['playlistHeaderRenderer', 'pageHeaderRenderer']) { const h = o[k] as Record<string, unknown> | undefined; const t = h && (h.title as Record<string, unknown> | undefined); const s = typeof h?.pageTitle === 'string' ? h.pageTitle : t && typeof t.simpleText === 'string' ? t.simpleText : ''; if (s) { out = s.slice(0, 120); return; } }
    for (const k in o) if (k !== 'contents' || d < 3) walk(o[k], d + 1);
  };
  walk(j, 0);
  return out;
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
/** One of YouTube's own signed-in calls (Watch later, dislike, feedback, a playlist); its answer, or a short reason (a word, for the page to show). */
async function signedJson(path: string, body: Record<string, unknown>, anon = false): Promise<{ json?: unknown; why: string }> {
  try {
    const cfg = (window as unknown as { ytcfg?: { get: (k: string) => unknown } }).ytcfg;
    const ctx = cfg?.get('INNERTUBE_CONTEXT');
    if (!ctx) return { why: 'not ready' };
    const auth = await authHeader();
    if (!auth && !anon) return { why: 'not signed in' };
    const headers: Record<string, string> = {
      'content-type': 'application/json', ...(auth ? { authorization: auth } : {}), 'x-origin': 'https://www.youtube.com',
      'x-goog-authuser': String(cfg!.get('SESSION_INDEX') ?? '0'),
      'x-youtube-client-name': String(cfg!.get('INNERTUBE_CONTEXT_CLIENT_NAME') ?? '1'), 'x-youtube-client-version': String(cfg!.get('INNERTUBE_CONTEXT_CLIENT_VERSION') ?? ''),
    };
    const page = cfg!.get('DELEGATED_SESSION_ID'); if (typeof page === 'string' && page) headers['x-goog-pageid'] = page;
    const r = await fetch(path + '?prettyPrint=false', { method: 'POST', credentials: 'include', headers, body: JSON.stringify({ context: ctx, ...body }) });
    if (!r.ok) return { why: `refused ${r.status}` };
    return { json: await r.json(), why: '' };
  } catch { return { why: 'failed' }; }
}
async function signedCall(path: string, body: Record<string, unknown>): Promise<string> {
  const r = await signedJson(path, body);
  if (r.why) return r.why;
  const st = (r.json as { status?: string } | null)?.status;
  return st === undefined || st === 'STATUS_SUCCEEDED' ? '' : 'refused';
}
