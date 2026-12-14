import { describe, expect, it } from 'vitest';
import { twitchFromUrl, twitchWatchUrl, isTwitch } from '../src/core/twitch.ts';
import { channelUrl, thumbUrl, watchUrl, type Watch } from '../src/core/model.ts';
import { DEFAULT_FILTER, applyFilter } from '../src/core/filter.ts';

describe('twitch: what a twitch.tv address plays', () => {
  it('reads live channels, past streams and clips', () => {
    expect(twitchFromUrl('https://www.twitch.tv/SomeOne')).toEqual({ videoId: 'tw:someone', kind: 'live', channelId: 'tw:someone', login: 'someone' });
    expect(twitchFromUrl('https://www.twitch.tv/videos/123456789')).toMatchObject({ videoId: 'tw:v123456789', kind: 'video', channelId: null });
    expect(twitchFromUrl('https://www.twitch.tv/someone/v/123456789')).toMatchObject({ videoId: 'tw:v123456789', channelId: 'tw:someone' });
    expect(twitchFromUrl('https://www.twitch.tv/someone/clip/Brave-Clip_ab12')).toMatchObject({ videoId: 'tw:cBrave-Clip_ab12', kind: 'short', channelId: 'tw:someone' });
    expect(twitchFromUrl('https://clips.twitch.tv/Brave-Clip_ab12')).toMatchObject({ videoId: 'tw:cBrave-Clip_ab12', kind: 'short' });
    expect(twitchFromUrl('https://m.twitch.tv/someone')).toMatchObject({ kind: 'live' });
  });
  it('ignores pages that play nothing and other sites', () => {
    for (const u of ['https://www.twitch.tv/', 'https://www.twitch.tv/directory', 'https://www.twitch.tv/directory/category/x', 'https://www.twitch.tv/settings/profile', 'https://www.twitch.tv/someone/about', 'https://www.twitch.tv/search?term=a', 'https://www.twitch.tv/videos/abc', 'https://evil.com/someone', 'https://twitch.tv.evil.com/someone', 'not a url']) expect(twitchFromUrl(u)).toBeNull();
  });
  it('builds addresses and gives no YouTube thumbnail', () => {
    expect(twitchWatchUrl('tw:someone')).toBe('https://www.twitch.tv/someone');
    expect(twitchWatchUrl('tw:v123')).toBe('https://www.twitch.tv/videos/123');
    expect(watchUrl({ videoId: 'tw:cAbc', kind: 'short' })).toBe('https://clips.twitch.tv/Abc');
    expect(channelUrl('tw:someone')).toBe('https://www.twitch.tv/someone');
    expect(channelUrl('UCabcdefghijklmnopqrstuv')).toBe('https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv');
    expect(thumbUrl('tw:someone')).toBe('');
    expect(thumbUrl('abcdefghijk')).toContain('i.ytimg.com');
  });
});

describe('platform filter', () => {
  const w = (id: string, platform?: 'twitch'): Watch => ({ id, ts: 1, ms: 60_000, exact: true, videoId: id, title: 't', channel: 'c', channelId: null, kind: 'video', length: null, reached: null, source: 'extension', device: null, ...(platform ? { platform } : {}) });
  const all = [w('abcdefghijk'), w('tw:someone', 'twitch')];
  it('keeps both, YouTube only (no field) or Twitch only', () => {
    expect(applyFilter(all, { ...DEFAULT_FILTER, platform: 'all' })).toHaveLength(2);
    expect(applyFilter(all, { ...DEFAULT_FILTER, platform: 'youtube' }).map((x) => x.id)).toEqual(['abcdefghijk']);
    expect(applyFilter(all, { ...DEFAULT_FILTER, platform: 'twitch' }).map((x) => x.id)).toEqual(['tw:someone']);
    expect(isTwitch(all[1]!)).toBe(true);
    // YouTube alone unless both are chosen (owner: joined only when asked), also for a filter saved before the platform existed
    expect(applyFilter(all, DEFAULT_FILTER).map((x) => x.id)).toEqual(['abcdefghijk']);
    const old = { ...DEFAULT_FILTER, kind: 'all' as const } as Partial<typeof DEFAULT_FILTER>; delete old.platform;
    expect(applyFilter(all, old as typeof DEFAULT_FILTER)).toHaveLength(1);
    expect(applyFilter(all, { ...DEFAULT_FILTER, platform: 'all' })).toHaveLength(2);
  });
});

import { computeStats } from '../src/core/stats.ts';
describe('Twitch categories', () => {
  it('counts watches per category, ignoring case and watches with none', () => {
    const base = { kind: 'live' as const, channel: 'alice', channelId: 'tw:alice', title: 't', length: null, exact: true, source: 'extension' as const, platform: 'twitch' as const };
    const ws = [
      { ...base, id: 'a', videoId: 'tw:alice', ts: 1, ms: 60_000, category: 'Chess' },
      { ...base, id: 'b', videoId: 'tw:alice', ts: 2, ms: 30_000, category: 'chess' },
      { ...base, id: 'c', videoId: 'tw:bob', ts: 3, ms: 10_000, category: 'Art' },
      { ...base, id: 'd', videoId: 'tw:bob', ts: 4, ms: 10_000 },
    ];
    const s = computeStats(ws as never, {}, { now: 10 });
    expect(s.topCategories.map((c) => [c.label, c.plays, c.ms])).toEqual([['Chess', 2, 90_000], ['Art', 1, 10_000]]);
  });
});
