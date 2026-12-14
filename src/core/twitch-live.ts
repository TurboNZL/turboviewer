/**
 * Which Twitch channels are live, for the Twitch screen (2026-12-15): the channels you watched on Twitch (from your own history, no sign-in) and the
 * streams Twitch shows everyone. Asked from Twitch's public GraphQL endpoint with the web client's public id, as twitch.tv itself does when signed out.
 * Shapes from Twitch's public schema; the answer is read defensively and unverified against the live service.
 */
export const TWITCH_GQL = 'https://gql.twitch.tv/gql';
export const TWITCH_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
export interface LiveRow { login: string; name: string; title: string; game: string; viewers: number; live: boolean; pic: string; preview: string }

const LOGIN = /^[a-z0-9_]{2,25}$/;
const FIELDS = 'login displayName profileImageURL(width: 70) stream { id title viewersCount previewImageURL(width: 320, height: 180) game { name } }';

/** The request body for these channels (logins checked, 100 at most) and, when `top`, the streams Twitch shows everyone. */
export function liveQuery(logins: string[], top = 0): string {
  const ls = [...new Set(logins.map((l) => l.toLowerCase()).filter((l) => LOGIN.test(l)))].slice(0, 100);
  const parts = [ls.length ? `users(logins: ${JSON.stringify(ls)}) { ${FIELDS} }` : '', top ? `streams(first: ${Math.min(30, Math.max(1, top | 0))}) { edges { node { title viewersCount previewImageURL(width: 320, height: 180) game { name } broadcaster { login displayName profileImageURL(width: 70) } } } }` : ''].filter(Boolean);
  return JSON.stringify({ query: `query { ${parts.join(' ')} }` });
}

const pic = (u: unknown): string => (typeof u === 'string' && /^https:\/\/static-cdn\.jtvnw\.net\/[\w./%-]+$/.test(u) ? u : '');
const str = (v: unknown, n: number): string => (typeof v === 'string' ? v.slice(0, n) : '');

/** The answer as rows: yours first (live ones on top, then the rest), then Twitch's own list without channels already in yours. */
const row = (u: Record<string, unknown> | undefined, s: Record<string, unknown> | null | undefined): LiveRow | null => {
  const login = str(u?.login, 25).toLowerCase();
  if (!LOGIN.test(login)) return null;
  return { login, name: str(u?.displayName, 40) || login, title: str(s?.title, 200), game: str((s?.game as { name?: unknown } | null)?.name, 80), viewers: typeof s?.viewersCount === 'number' ? s.viewersCount : 0, live: !!s, pic: pic(u?.profileImageURL), preview: pic(s?.previewImageURL) };
};
export function parseLive(j: unknown): { mine: LiveRow[]; top: LiveRow[] } {
  const d = (j as { data?: { users?: unknown[]; streams?: { edges?: { node?: unknown }[] } } } | null)?.data;
  const mine = (Array.isArray(d?.users) ? d!.users : []).map((u) => row(u as Record<string, unknown>, (u as { stream?: Record<string, unknown> | null } | null)?.stream)).filter((x): x is LiveRow => !!x)
    .sort((a, b) => Number(b.live) - Number(a.live) || b.viewers - a.viewers);
  const have = new Set(mine.map((m) => m.login));
  const top = (Array.isArray(d?.streams?.edges) ? d!.streams!.edges! : []).map((e) => { const n = e?.node as Record<string, unknown> | undefined; return row(n?.broadcaster as Record<string, unknown> | undefined, n); })
    .filter((x): x is LiveRow => !!x && !have.has(x.login));
  return { mine, top };
}

/** The Twitch channels in a history (channel ids `tw:<login>`), most watched first. */
export function watchedLogins(watches: { platform?: string; videoId?: string | null; channelId?: string | null; ms?: number }[]): string[] {
  const count = new Map<string, number>();
  for (const w of watches) {
    const id = w.channelId?.startsWith('tw:') ? w.channelId : w.videoId?.startsWith('tw:') && !/^tw:[vc]\d|^tw:c/.test(w.videoId) ? w.videoId : '';
    const l = (id ?? '').slice(3).toLowerCase();
    if (LOGIN.test(l)) count.set(l, (count.get(l) ?? 0) + 1 + (w.ms ?? 0) / 3.6e6);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l);
}

/** Go-live alerts (2026-12-15): the streams live now among `users` in an answer to liveQuery, each with its stream id. */
export interface LiveNow { login: string; name: string; id: string; title: string; game: string }
export function liveNow(j: unknown): LiveNow[] {
  const users = (j as { data?: { users?: unknown[] } } | null)?.data?.users;
  if (!Array.isArray(users)) return [];
  const out: LiveNow[] = [];
  for (const u of users as ({ login?: unknown; displayName?: unknown; stream?: { id?: unknown; title?: unknown; game?: { name?: unknown } | null } | null } | null)[]) {
    const login = str(u?.login, 25).toLowerCase(), id = str(u?.stream?.id, 30);
    if (!LOGIN.test(login) || !/^\d+$/.test(id)) continue;
    out.push({ login, name: str(u?.displayName, 40) || login, id, title: str(u?.stream?.title, 140), game: str(u?.stream?.game?.name, 60) });
  }
  return out;
}
/** Which of `now` were not live at the last check (`before` holds login:streamId keys), and the keys to keep for the next check. */
export function freshLive(now: LiveNow[], before: string[]): { fresh: LiveNow[]; keys: string[] } {
  const had = new Set(before), keys = now.map((l) => `${l.login}:${l.id}`);
  return { fresh: now.filter((l) => !had.has(`${l.login}:${l.id}`)), keys };
}

/** The channels the signed-in person follows (the app asks with their own Twitch sign-in, MainActivity.twitchFollows), live ones first.
 *  null when the answer is not a follows list (signed out, or Twitch refused). */
export function parseFollows(j: unknown): LiveRow[] | null {
  const edges = (j as { data?: { currentUser?: { follows?: { edges?: unknown[] } } | null } } | null)?.data?.currentUser?.follows?.edges;
  if (!Array.isArray(edges)) return null;
  return edges.map((e) => { const n = (e as { node?: Record<string, unknown> } | null)?.node; return row(n, n?.stream as Record<string, unknown> | null | undefined); })
    .filter((x): x is LiveRow => !!x).sort((a, b) => Number(b.live) - Number(a.live) || b.viewers - a.viewers);
}
