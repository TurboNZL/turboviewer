/**
 * Read-only Twitch chat client: Twitch's public chat over its IRC WebSocket with the anonymous read-only login (no account, nothing sent but the
 * channel name), and the channel's and the global 7TV emotes from 7TV's public API. Parsing is in src/core/twitch-chat.ts.
 */
import { chatMessage, parseIrc, sevenTvEmotes, type ChatMessage } from '../core/twitch-chat.ts';

export interface ChatHandle { stop: () => void }

export function openChat(login: string, on: { message: (m: ChatMessage) => void; status: (s: string) => void }): ChatHandle {
  const seven = new Map<string, string>();
  let ws: WebSocket | null = null, stopped = false, tries = 0, room = '';
  const addSet = (j: unknown) => { for (const [k, v] of sevenTvEmotes(j)) seven.set(k, v); };
  void fetch('https://7tv.io/v3/emote-sets/global').then((r) => (r.ok ? r.json() : null)).then(addSet).catch(() => {});
  const connect = () => {
    if (stopped) return;
    on.status(tries ? 'Reconnecting…' : 'Connecting…');
    ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
    ws.onopen = () => {
      tries = 0;
      ws!.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      ws!.send('PASS SCHMOOPIIE');
      ws!.send(`NICK justinfan${10000 + Math.floor(Math.random() * 80000)}`);
      ws!.send(`JOIN #${login}`);
    };
    ws.onmessage = (e) => {
      for (const raw of String(e.data).split('\r\n')) {
        const l = parseIrc(raw); if (!l) continue;
        if (l.command === 'PING') { ws?.send(`PONG :${l.params[0] ?? 'tmi.twitch.tv'}`); continue; }
        if (l.command === 'JOIN') { on.status(`Reading #${login}`); continue; }
        if (l.command === 'ROOMSTATE' && l.tags['room-id'] && l.tags['room-id'] !== room && /^\d{1,20}$/.test(l.tags['room-id'])) {
          room = l.tags['room-id'];
          void fetch(`https://7tv.io/v3/users/twitch/${room}`).then((r) => (r.ok ? r.json() : null)).then(addSet).catch(() => {});
          continue;
        }
        if (l.command === 'RECONNECT') { ws?.close(); continue; }
        const m = chatMessage(l, seven);
        if (m) on.message(m);
      }
    };
    ws.onclose = () => {
      if (stopped) return;
      tries++;
      setTimeout(connect, Math.min(30_000, 1000 * 2 ** Math.min(tries, 5)));
    };
  };
  connect();
  return { stop: () => { stopped = true; ws?.close(); on.status(''); } };
}
