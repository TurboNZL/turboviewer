/**
 * What TurboViewer's page asks of YouTube's page besides playing (Watch later, not interested, a list, search, history, notifications): YouTube's own signed
 * calls, made in its page world. The extension runs it from main-desk.ts, the app from content-android.ts (on YouTube's desktop page).
 */
import { nextToken, parseFeed } from '../core/feed.ts';
import { parseNotifications } from '../core/notifications.ts';
import { signedCall, signedJson } from './yt-call.ts';

/** The pages of YouTube's that TurboViewer shows as its own list: what your channels put out, your playlists, one channel. */
const PAGE = /^\/(feed\/(subscriptions|playlists)|channel\/UC[\w-]{20,24}|@[^/?#]{1,120}|c\/[^/?#]{1,120}|user\/[^/?#]{1,80})$/;

/** An ask, checked before it goes to YouTube's page; null when it is not one of ours. A new kind has to be listed here too. */
export function cleanAct(a: { on?: unknown; a?: unknown; id?: unknown; n?: unknown; token?: unknown; q?: unknown } | null | undefined): Record<string, unknown> | null {
  if (!a) return null;
  const n = Number(a.n) || 0, id = typeof a.id === 'string' ? a.id : '', token = typeof a.token === 'string' ? a.token : '';
  if ((a.a === 'wl' || a.a === 'dislike') && /^[\w-]{6,20}$/.test(id)) return { a: a.a, id, n };
  if (a.a === 'sub' && /^UC[\w-]{22}$/.test(id)) return { a: 'sub', id, on: a.on === true, n };
  if (a.a === 'search' && typeof a.q === 'string' && a.q.trim() && a.q.length <= 200) return { a: 'search', q: a.q, n };
  if (a.a === 'notes' || a.a === 'yhist') return { a: a.a, n };
  if (a.a === 'noteRead' && /^[A-Za-z0-9_\-=%+/]{20,4000}$/.test(token)) return { a: 'noteRead', token, n };
  if (a.a === 'list' && /^[\w-]{2,64}$/.test(id)) return { a: 'list', id, n };
  if (a.a === 'page' && PAGE.test(id)) return { a: 'page', id, n };
  if (a.a === 'more' && /^[\w-]{2,64}$|^\//.test(id) && id.length <= 200) return { a: 'more', id, n };
  if (a.a === 'fb' && /^[A-Za-z0-9_\-=%+/]{20,2000}$/.test(token)) return { a: 'fb', token, n };
  return null;
}
/** An answer from YouTube's page, checked before our page uses it. */
export function cleanDone(json: string): Record<string, unknown> {
  const r = JSON.parse(json || '{}') as { n?: number; ok?: boolean; why?: string; cards?: unknown; title?: unknown; more?: unknown; notes?: unknown };
  return { n: Number(r.n) || 0, ok: !!r.ok, why: String(r.why ?? '').slice(0, 40), ...(Array.isArray(r.cards) ? { cards: r.cards, title: String(r.title ?? '').slice(0, 120), more: r.more === true } : {}), ...(Array.isArray(r.notes) ? { notes: r.notes.slice(0, 60) } : {}) };
}

export function startActs(fire: (type: string, detail: string) => void): void {
  // the list on screen and the token YouTube gave for its next part (it never leaves this page)
  let next = { id: '', token: '' };
  const listed = (n: number, id: string, r: { json?: unknown; why: string }, title: string, playlists = false): void => {
    const p = r.json ? parseFeed(r.json) : null; next = { id, token: r.json ? nextToken(r.json) : '' };
    fire('tv-act-done', JSON.stringify({ n, ok: !!p, why: r.why, cards: p ? p.cards.filter((c) => playlists || c.kind !== 'playlist').slice(0, 200) : [], title, more: !!next.token }));
  };
  // A card's "Save to Watch later" on TurboViewer's Home (round 20, owner: "videos don't have their ellipse button context menus"): the same call YouTube's own
  // menu makes, signed the way YouTube's page signs its calls (SAPISIDHASH from the page's own cookie), from this page only, for one video id at a time.
  document.addEventListener('tv-act', (e) => {
    let m: { a?: string; id?: string; n?: number; token?: string; q?: string; on?: boolean } = {};
    try { m = JSON.parse(String((e as CustomEvent).detail || '{}')) as typeof m; } catch { return; }
    const n = Number(m.n) || 0, done = (why: string) => fire('tv-act-done', JSON.stringify({ n, ok: !why, why }));
    const okId = typeof m.id === 'string' && /^[\w-]{6,20}$/.test(m.id);
    if (m.a === 'wl' && okId) void signedCall('/youtubei/v1/browse/edit_playlist', { playlistId: 'WL', actions: [{ addedVideoId: m.id, action: 'ACTION_ADD_VIDEO' }] }).then(done);
    else if (m.a === 'sub' && /^UC[\w-]{22}$/.test(String(m.id))) void signedCall(`/youtubei/v1/subscription/${m.on === true ? 'subscribe' : 'unsubscribe'}`, { channelIds: [m.id] }).then(done);
    // round 23: "Not interested" on a video is a dislike (owner); on a Short, and "Don't recommend channel", YouTube's own feedback token from the card
    else if (m.a === 'dislike' && okId) void signedCall('/youtubei/v1/like/dislike', { target: { videoId: m.id } }).then(done);
    // round 23: Watch later, Liked videos or another list as TurboViewer's own screen: the first page of its videos
    else if (m.a === 'list' && typeof m.id === 'string' && /^[\w-]{2,64}$/.test(m.id)) { const id = m.id; void signedJson('/youtubei/v1/browse', { browseId: 'VL' + id }).then((r) => listed(n, id, r, r.json ? listTitle(r.json) : '')); }
    // Subscriptions, Playlists and a channel's newest videos, the same way
    else if (m.a === 'page' && typeof m.id === 'string' && PAGE.test(m.id)) { const id = m.id; void page(id).then((r) => listed(n, id, r, id.startsWith('/feed/') ? '' : r.json ? listTitle(r.json) : '', id === '/feed/playlists')); }
    else if (m.a === 'more' && typeof m.id === 'string') { const id = m.id; if (next.id !== id || !next.token) done('no more'); else void signedJson('/youtubei/v1/browse', { continuation: next.token }, true).then((r) => { if (next.id === id && r.json) listed(n, id, r, '', id === '/feed/playlists'); else done(r.why || 'no more'); }); }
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
}

/** What YouTube sends for one of those pages. A channel opens on its videos, newest first; a name (@..., /c/...) is turned into its id by YouTube. */
async function page(path: string): Promise<{ json?: unknown; why: string }> {
  const own = /^\/feed\/(\w+)$/.exec(path)?.[1];
  if (own) return signedJson('/youtubei/v1/browse', { browseId: own === 'playlists' ? 'FEplaylist_aggregation' : 'FEsubscriptions' });
  let id = /^\/channel\/([\w-]+)$/.exec(path)?.[1] ?? '';
  if (!id) {
    const r = await signedJson('/youtubei/v1/navigation/resolve_url', { url: 'https://www.youtube.com' + path }, true);
    id = String((r.json as { endpoint?: { browseEndpoint?: { browseId?: unknown } } } | undefined)?.endpoint?.browseEndpoint?.browseId ?? '');
    if (!/^UC[\w-]{20,24}$/.test(id)) return { why: r.why || 'not found' };
  }
  return signedJson('/youtubei/v1/browse', { browseId: id, params: 'EgZ2aWRlb3PyBgQKAjoA' }, true);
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
