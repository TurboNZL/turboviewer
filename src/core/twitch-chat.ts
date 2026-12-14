/**
 * Read-only Twitch chat (docs/twitch-plan.md, chat): parsing of Twitch's IRC lines (with tags) into messages split into text and emotes,
 * Twitch's own emotes from the `emotes` tag and 7TV emotes by word. Pure, no network: the client is src/extension/twitch-chat.ts.
 */
export type ChatPart = { t: 'text'; v: string } | { t: 'emote'; name: string; url: string };
export interface ChatMessage { id: string; user: string; color: string; parts: ChatPart[]; action: boolean }
export interface IrcLine { tags: Record<string, string>; prefix: string; command: string; params: string[] }

const unescapeTag = (v: string) => v.replace(/\\(.)/g, (_, c: string) => (c === 's' ? ' ' : c === ':' ? ';' : c === 'n' ? '\n' : c === 'r' ? '\r' : c));

export function parseIrc(line: string): IrcLine | null {
  let rest = line.replace(/\r?\n$/, '');
  if (!rest) return null;
  const tags: Record<string, string> = {};
  if (rest.startsWith('@')) {
    const sp = rest.indexOf(' '); if (sp < 0) return null;
    for (const kv of rest.slice(1, sp).split(';')) { const eq = kv.indexOf('='); if (eq > 0) tags[kv.slice(0, eq)] = unescapeTag(kv.slice(eq + 1)); else if (kv) tags[kv] = ''; }
    rest = rest.slice(sp + 1);
  }
  let prefix = '';
  if (rest.startsWith(':')) { const sp = rest.indexOf(' '); if (sp < 0) return null; prefix = rest.slice(1, sp); rest = rest.slice(sp + 1); }
  const params: string[] = [];
  const trail = rest.indexOf(' :');
  const head = trail >= 0 ? rest.slice(0, trail) : rest;
  const words = head.split(' ').filter(Boolean);
  const command = words.shift() ?? '';
  params.push(...words);
  if (trail >= 0) params.push(rest.slice(trail + 2));
  return command ? { tags, prefix, command, params } : null;
}

const SAFE_COLOR = /^#[0-9a-f]{6}$/i;
export const twitchEmoteUrl = (id: string) => /^[\w-]{1,64}$/.test(id) ? `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/1.0` : '';

/** A chat message from a PRIVMSG line; null for anything else. `seven` maps a 7TV emote name to its picture address. */
export function chatMessage(l: IrcLine, seven: Map<string, string> = new Map()): ChatMessage | null {
  if (l.command !== 'PRIVMSG') return null;
  let text = l.params[1] ?? '', action = false;
  const act = /^\u0001ACTION (.*)\u0001$/.exec(text);
  if (act) { text = act[1]!; action = true; }
  const user = (l.tags['display-name'] || l.prefix.split('!')[0] || 'someone').slice(0, 40);
  const color = SAFE_COLOR.test(l.tags.color ?? '') ? l.tags.color! : '';
  // Twitch's emotes: "id:start-end,start-end/id2:…", positions in code points
  const chars = [...text], marks: { from: number; to: number; id: string }[] = [];
  for (const e of (l.tags.emotes ?? '').split('/')) {
    const [id, ranges] = e.split(':'); if (!id || !ranges) continue;
    for (const r of ranges.split(',')) { const [a, b] = r.split('-').map(Number); if (Number.isInteger(a) && Number.isInteger(b) && a! <= b! && b! < chars.length) marks.push({ from: a!, to: b!, id }); }
  }
  marks.sort((x, y) => x.from - y.from);
  const parts: ChatPart[] = [];
  const pushText = (s: string) => {
    if (!s) return;
    // 7TV emotes are whole words
    for (const tok of s.split(/(\s+)/)) {
      const url = seven.get(tok);
      if (url) parts.push({ t: 'emote', name: tok, url });
      else { const last = parts[parts.length - 1]; if (last?.t === 'text') last.v += tok; else if (tok) parts.push({ t: 'text', v: tok }); }
    }
  };
  let at = 0;
  for (const m of marks) {
    if (m.from < at) continue;
    pushText(chars.slice(at, m.from).join(''));
    const url = twitchEmoteUrl(m.id), name = chars.slice(m.from, m.to + 1).join('');
    if (url) parts.push({ t: 'emote', name, url }); else pushText(name);
    at = m.to + 1;
  }
  pushText(chars.slice(at).join(''));
  return { id: l.tags.id || `${Date.now()}-${Math.random()}`, user, color, parts, action };
}

/** 7TV's emote set (the `emote_set` of a user answer, or a set itself) as name -> picture address (1x webp, cdn.7tv.app only). */
export function sevenTvEmotes(json: unknown): Map<string, string> {
  const out = new Map<string, string>();
  const set = (json as { emote_set?: unknown })?.emote_set ?? json;
  const list = (set as { emotes?: unknown })?.emotes;
  if (!Array.isArray(list)) return out;
  for (const e of list as { name?: unknown; data?: { host?: { url?: unknown } } }[]) {
    const name = typeof e?.name === 'string' ? e.name : '', host = typeof e?.data?.host?.url === 'string' ? e.data.host.url : '';
    if (!name || name.length > 60 || !/^\/\/cdn\.7tv\.app\/emote\/[\w-]+$/.test(host)) continue;
    out.set(name, `https:${host}/1x.webp`);
  }
  return out;
}

/** A Twitch login from what the person typed (name, @name or a channel address); null when it is not one. */
export function twitchLogin(v: string): string | null {
  const s = v.trim().replace(/^@/, '').replace(/^https?:\/\/(www\.|m\.)?twitch\.tv\//i, '').split(/[/?#]/)[0]!.toLowerCase();
  return /^[a-z0-9_]{3,25}$/.test(s) ? s : null;
}
