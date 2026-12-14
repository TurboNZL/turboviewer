import { describe, expect, it } from 'vitest';
import { chatMessage, parseIrc, sevenTvEmotes, twitchLogin } from '../src/core/twitch-chat.ts';

describe('Twitch chat', () => {
  it('parses a tagged PRIVMSG with Twitch and 7TV emotes', () => {
    const l = parseIrc('@color=#FF0000;display-name=Alice;emotes=25:6-10;id=m1 :alice!alice@alice.tmi.twitch.tv PRIVMSG #bob :hello Kappa nice catJAM\r\n')!;
    expect(l.command).toBe('PRIVMSG');
    expect(l.params).toEqual(['#bob', 'hello Kappa nice catJAM']);
    const m = chatMessage(l, new Map([['catJAM', 'https://cdn.7tv.app/emote/x/1x.webp']]))!;
    expect(m.user).toBe('Alice');
    expect(m.color).toBe('#FF0000');
    expect(m.parts).toEqual([
      { t: 'text', v: 'hello ' },
      { t: 'emote', name: 'Kappa', url: 'https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/1.0' },
      { t: 'text', v: ' nice ' },
      { t: 'emote', name: 'catJAM', url: 'https://cdn.7tv.app/emote/x/1x.webp' },
    ]);
  });
  it('handles actions, escaped tags, bad colours and non-messages', () => {
    const l = parseIrc('@color=red;display-name=Bob\\sB :bob!b@b PRIVMSG #x :\u0001ACTION waves\u0001')!;
    const m = chatMessage(l)!;
    expect(m).toMatchObject({ user: 'Bob B', color: '', action: true, parts: [{ t: 'text', v: 'waves' }] });
    expect(chatMessage(parseIrc('PING :tmi.twitch.tv')!)).toBeNull();
    expect(parseIrc('PING :tmi.twitch.tv')).toMatchObject({ command: 'PING', params: ['tmi.twitch.tv'] });
  });
  it('reads a 7TV set and keeps only its own CDN', () => {
    const map = sevenTvEmotes({ emote_set: { emotes: [{ name: 'a', data: { host: { url: '//cdn.7tv.app/emote/01AB' } } }, { name: 'b', data: { host: { url: '//evil.example/emote/1' } } }] } });
    expect([...map]).toEqual([['a', 'https://cdn.7tv.app/emote/01AB/1x.webp']]);
    expect(sevenTvEmotes(null).size).toBe(0);
  });
  it('reads a login from what was typed', () => {
    expect(twitchLogin('https://www.twitch.tv/Alice_1/videos')).toBe('alice_1');
    expect(twitchLogin('@bob')).toBe('bob');
    expect(twitchLogin('no way')).toBeNull();
  });
});
