/**
 * YouTube's notification menu (the bell) as TurboViewer's own list. The desktop asks YouTube's own `notification/get_notification_menu` call, signed by the
 * page (main-desk.ts); this turns its answer into plain rows. Shapes guessed from what YouTube's web page receives (`notificationRenderer`), unverified.
 */
export interface Note { text: string; when: string; path: string; thumb: string; avatar: string; read: boolean; hide?: string; hideRec?: string; rd?: string }

const TOKEN = /^[A-Za-z0-9_\-=%+/]{20,4000}$/;
/** (16 Dec, owner: no delete, no mark as read) What YouTube sends for a notification. (24 Dec, owner: marking as read did not reach YouTube) Its page script sends
 *  `recordClickEndpoint` when one is opened, which is what makes it read; the menu's "Hide this notification" is a request of the SAME kind with another
 *  token (or a feedback token), so each is taken from its own place, never the first one found. A missing token leaves that button out. */
function tokensOf(r: Record<string, unknown>): { hide?: string; hideRec?: string; rd?: string } {
  const first = (o: unknown, pick: (v: Record<string, unknown>) => unknown): string => {
    let out = '', budget = 3000;
    const walk = (x: unknown): void => {
      if (out || !x || typeof x !== 'object' || --budget < 0) return;
      if (Array.isArray(x)) { for (const y of x) walk(y); return; }
      const t = pick(x as Record<string, unknown>);
      if (typeof t === 'string' && TOKEN.test(t)) { out = t; return; }
      for (const y of Object.values(x)) walk(y);
    };
    walk(o); return out;
  };
  const rec = (v: Record<string, unknown>) => (v.recordNotificationInteractionsEndpoint as { serializedInteractionsRequest?: unknown } | undefined)?.serializedInteractionsRequest;
  const rd = first(r.recordClickEndpoint, rec), hide = first(r.contextualMenu, (v) => (v.feedbackEndpoint as { feedbackToken?: unknown } | undefined)?.feedbackToken), hideRec = hide ? '' : first(r.contextualMenu, rec);
  return { ...(hide ? { hide } : {}), ...(hideRec ? { hideRec } : {}), ...(rd ? { rd } : {}) };
}

const textOf = (t: unknown): string => {
  if (!t || typeof t !== 'object') return '';
  const o = t as { simpleText?: unknown; runs?: { text?: unknown }[]; content?: unknown };
  if (typeof o.simpleText === 'string') return o.simpleText;
  if (typeof o.content === 'string') return o.content;
  return Array.isArray(o.runs) ? o.runs.map((r) => (typeof r?.text === 'string' ? r.text : '')).join('') : '';
};
const picOf = (t: unknown, hosts: RegExp): string => {
  const list = (t as { thumbnails?: { url?: unknown }[] } | null)?.thumbnails;
  if (!Array.isArray(list)) return '';
  for (const x of [...list].reverse()) {
    let u = typeof x?.url === 'string' ? x.url : '';
    if (u.startsWith('//')) u = 'https:' + u;
    try { if (u && hosts.test(new URL(u).hostname)) return u; } catch { /* not an address */ }
  }
  return '';
};
const THUMB = /^(i\.ytimg\.com|i\d\.ytimg\.com)$/, FACE = /^(yt3\.ggpht\.com|yt3\.googleusercontent\.com)$/;

/** Where a notification leads, as a YouTube path: a video, a Short, a channel or a post. '' when it leads nowhere we know. */
function pathOf(ep: unknown): string {
  const e = ep as { watchEndpoint?: { videoId?: unknown }; reelWatchEndpoint?: { videoId?: unknown }; commandMetadata?: { webCommandMetadata?: { url?: unknown } } } | null;
  const id = e?.watchEndpoint?.videoId ?? e?.reelWatchEndpoint?.videoId;
  if (typeof id === 'string' && /^[\w-]{6,20}$/.test(id)) return (e?.reelWatchEndpoint ? '/shorts/' : '/watch?v=') + id;
  const u = e?.commandMetadata?.webCommandMetadata?.url;
  return typeof u === 'string' && /^\/(watch\?v=[\w-]{6,20}|shorts\/[\w-]{6,20}|@[\w.-]{1,60}|channel\/[\w-]{10,40}|post\/[\w-]{6,60})([&?][\w=&%.-]*)?$/.test(u) ? u : '';
}

export function parseNotifications(j: unknown): Note[] {
  const out: Note[] = [];
  let budget = 20000;
  const walk = (o: unknown): void => {
    if (!o || typeof o !== 'object' || --budget < 0 || out.length >= 60) return;
    if (Array.isArray(o)) { for (const x of o) walk(x); return; }
    const r = (o as { notificationRenderer?: Record<string, unknown> }).notificationRenderer;
    if (r && typeof r === 'object') {
      const text = textOf(r.shortMessage).trim().slice(0, 300);
      if (text) out.push({ text, when: textOf(r.sentTimeText).slice(0, 40), path: pathOf(r.navigationEndpoint), thumb: picOf(r.videoThumbnail, THUMB), avatar: picOf(r.thumbnail, FACE), read: r.read === true, ...tokensOf(r) });
      return;
    }
    for (const v of Object.values(o)) walk(v);
  };
  walk(j);
  return out;
}
