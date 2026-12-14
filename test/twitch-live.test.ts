import { describe, expect, it } from 'vitest';
import { freshLive, liveNow, parseFollows, liveQuery, parseLive, watchedLogins } from '../src/core/twitch-live.ts';

describe('twitch live', () => {
  it('asks only for real logins', () => {
    const q = JSON.parse(liveQuery(['Alice_1', 'bob', 'bad name!', 'bob'], 5)).query as string;
    expect(q).toContain('users(logins: ["alice_1","bob"])');
    expect(q).toContain('streams(first: 5)');
    expect(JSON.parse(liveQuery([], 0)).query).toBe('query {  }');
  });
  it('reads users and streams, live first, no repeats, Twitch pictures only', () => {
    const r = parseLive({ data: {
      users: [
        { login: 'bob', displayName: 'Bob', profileImageURL: 'https://static-cdn.jtvnw.net/u/b.png', stream: null },
        { login: 'alice_1', displayName: 'Alice', profileImageURL: 'https://evil.example/a.png', stream: { title: 'Hi', viewersCount: 12, previewImageURL: 'https://static-cdn.jtvnw.net/p/a.jpg', game: { name: 'Chess' } } },
      ],
      streams: { edges: [{ node: { title: 'T', viewersCount: 900, game: null, broadcaster: { login: 'alice_1' } } }, { node: { title: 'U', viewersCount: 50, broadcaster: { login: 'carol', displayName: 'Carol' } } }] },
    } });
    expect(r.mine.map((x) => [x.login, x.live])).toEqual([['alice_1', true], ['bob', false]]);
    expect(r.mine[0]).toMatchObject({ name: 'Alice', game: 'Chess', viewers: 12, pic: '', preview: 'https://static-cdn.jtvnw.net/p/a.jpg' });
    expect(r.top.map((x) => x.login)).toEqual(['carol']);
    expect(parseLive(null)).toEqual({ mine: [], top: [] });
  });
  it('lists the channels watched, most first', () => {
    expect(watchedLogins([
      { platform: 'twitch', videoId: 'tw:bob', channelId: 'tw:bob', ms: 1000 },
      { platform: 'twitch', videoId: 'tw:v12345', channelId: 'tw:alice_1', ms: 7.2e6 },
      { videoId: 'abcdefghijk', channelId: 'UCx' },
    ])).toEqual(['alice_1', 'bob']);
  });
});

describe('go-live alerts', () => {
  const j = { data: { users: [
    { login: 'alice', displayName: 'Alice', stream: { id: '123', title: 'hello', game: { name: 'Chess' } } },
    { login: 'bob', displayName: 'Bob', stream: null },
    { login: 'Bad Name', stream: { id: '9' } },
    { login: 'carol', stream: { id: 'not-a-number' } },
  ] } };
  it('reads live streams with their ids only', () => {
    expect(liveNow(j)).toEqual([{ login: 'alice', name: 'Alice', id: '123', title: 'hello', game: 'Chess' }]);
    expect(liveNow(null)).toEqual([]);
  });
  it('announces a stream once, and a new stream of the same channel again', () => {
    const now = liveNow(j);
    expect(freshLive(now, []).fresh.map((l) => l.login)).toEqual(['alice']);
    expect(freshLive(now, ['alice:123']).fresh).toEqual([]);
    expect(freshLive(now, ['alice:100']).fresh.map((l) => l.id)).toEqual(['123']);
    expect(freshLive(now, []).keys).toEqual(['alice:123']);
  });
});

describe('followed channels', () => {
  it('reads the follows list, live ones first', () => {
    const j = { data: { currentUser: { follows: { edges: [{ node: { login: 'bob', displayName: 'Bob', stream: null } }, { node: { login: 'alice', stream: { title: 't', viewersCount: 5 } } }, { node: { login: 'Not Valid' } }] } } } };
    expect(parseFollows(j)?.map((r) => [r.login, r.live])).toEqual([['alice', true], ['bob', false]]);
    expect(parseFollows({ data: { currentUser: null } })).toBeNull();
    expect(parseFollows(null)).toBeNull();
  });
});
