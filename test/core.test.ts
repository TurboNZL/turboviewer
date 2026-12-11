import { describe, expect, it } from 'vitest';
import { PlayTracker, type VideoInfo } from '../src/core/tracker.ts';
import { dropTakeoutTwins, parseTakeout } from '../src/core/takeout.ts';
import { computeStats, timeSeries } from '../src/core/stats.ts';
import { computeInsights } from '../src/core/insights.ts';
import { makeBackup, mergeWatches, parseBackup, seal, unseal } from '../src/core/backup.ts';
import { DEFAULT_FILTER, filterWatches } from '../src/core/filter.ts';
import { completion, type Watch } from '../src/core/model.ts';

const info = (id: string, extra: Partial<VideoInfo> = {}): VideoInfo => ({ videoId: id, kind: 'video', title: `Title ${id}`, channel: 'Chan', channelId: 'UC' + 'a'.repeat(22), length: 600, ...extra });

function rig() {
  let t = 1_700_000_000_000;
  const out: Watch[] = [];
  const tr = new PlayTracker({ now: () => t, device: 'laptop', onWatch: (w) => out.push(w) });
  return { tr, out, adv: (ms: number) => { t += ms; }, at: () => t };
}

describe('PlayTracker', () => {
  it('counts only the time the video is playing', () => {
    const { tr, out, adv } = rig();
    tr.load(info('aaaaaaaaaaa')); tr.playing(0); adv(60_000); tr.paused(60);
    adv(300_000); // paused for five minutes: not watched
    tr.playing(60); adv(30_000); tr.leave();
    expect(out).toHaveLength(1);
    expect(out[0].ms).toBe(90_000);
    expect(out[0].exact).toBe(true);
    expect(out[0].reached).toBe(60);
    expect(out[0].device).toBe('laptop');
  });

  it('ends a watch when another video loads and starts a fresh one', () => {
    const { tr, out, adv } = rig();
    tr.load(info('aaaaaaaaaaa')); tr.playing(0); adv(20_000);
    tr.load(info('bbbbbbbbbbb')); tr.playing(0); adv(40_000); tr.leave();
    expect(out.map((w) => [w.videoId, w.ms])).toEqual([['aaaaaaaaaaa', 20_000], ['bbbbbbbbbbb', 40_000]]);
    expect(new Set(out.map((w) => w.id)).size).toBe(2);
  });

  it('does not count an ad as watching, and a replay after the end is a new watch', () => {
    const { tr, out, adv } = rig();
    tr.load(info('aaaaaaaaaaa'));
    tr.setAd(true); tr.playing(0); adv(15_000); // pre-roll: the clock must not run
    tr.setAd(false); tr.playing(0); adv(30_000); tr.ended(30);
    tr.playing(0); adv(10_000); tr.leave();
    expect(out.map((w) => w.ms)).toEqual([30_000, 10_000]);
  });

  it('drops watches that were opened and left at once, and fills in late titles', () => {
    const { tr, out, adv } = rig();
    tr.load(info('aaaaaaaaaaa')); tr.playing(0); adv(400); tr.leave();
    expect(out).toHaveLength(0);
    tr.load(info('bbbbbbbbbbb', { title: '', channel: '' })); tr.playing(0); adv(5_000);
    tr.update({ title: 'Late title', channel: 'Late channel' }); tr.leave();
    expect(out[0].title).toBe('Late title');
    expect(out[0].channel).toBe('Late channel');
  });

  it('sends progress snapshots with the same id as the final watch, so a watch shows up while it plays', () => {
    const { tr, out, adv } = rig();
    tr.load(info('aaaaaaaaaaa'));
    expect(tr.snapshot()).toBeNull(); // nothing played yet
    tr.playing(0); adv(5_000);
    const a = tr.snapshot()!;
    expect(a.ms).toBe(5_000); expect(a.exact).toBe(true);
    adv(5_000);
    const b = tr.snapshot()!;
    expect(b.id).toBe(a.id); expect(b.ms).toBe(10_000);
    tr.leave();
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe(a.id); expect(out[0].ms).toBe(10_000);
    // a replay of the same video is a different watch
    tr.load(info('aaaaaaaaaaa')); tr.playing(0); adv(2_000);
    expect(tr.snapshot()!.id).not.toBe(a.id);
  });

  it('does not record a video that never played', () => {
    const { tr, out, adv } = rig();
    tr.load(info('aaaaaaaaaaa')); adv(60_000); tr.leave();
    expect(out).toHaveLength(0);
  });
});

const entry = (id: string, time: string, extra: object = {}) => ({ header: 'YouTube', title: `Watched Video ${id}`, titleUrl: `https://www.youtube.com/watch?v=${id}`, subtitles: [{ name: 'Some Channel', url: 'https://www.youtube.com/channel/UC' + 'x'.repeat(22) }], time, products: ['YouTube'], ...extra });

describe('Takeout import', () => {
  it('reads videos, shorts and live, and drops ads, posts and removed videos', () => {
    const r = parseTakeout([
      entry('aaaaaaaaaaa', '2024-03-01T10:00:00.000Z'),
      entry('bbbbbbbbbbb', '2024-03-01T11:00:00.000Z', { titleUrl: 'https://www.youtube.com/shorts/bbbbbbbbbbb' }),
      entry('ccccccccccc', '2024-03-01T12:00:00.000Z', { details: [{ name: 'From Google Ads' }] }),
      { header: 'YouTube', title: 'Watched a video that has been removed', time: '2024-03-01T13:00:00.000Z' },
      { header: 'YouTube', title: 'Viewed https://www.youtube.com/post/x', titleUrl: 'https://www.youtube.com/post/x', time: '2024-03-01T14:00:00.000Z' },
    ]);
    expect(r.watches.map((w) => [w.videoId, w.kind])).toEqual([['aaaaaaaaaaa', 'video'], ['bbbbbbbbbbb', 'short']]);
    expect(r.skipped).toEqual({ ads: 1, noVideo: 1, other: 1 });
    expect(r.watches[0]).toMatchObject({ exact: false, ms: 0, source: 'takeout', title: 'Video aaaaaaaaaaa', channel: 'Some Channel' });
    expect(r.watches[0].channelId).toMatch(/^UCx+$/);
  });

  it('rejects things that are not a watch history and is idempotent by id', () => {
    expect(() => parseTakeout({ nope: true })).toThrow(/not a Takeout/);
    const a = parseTakeout([entry('aaaaaaaaaaa', '2024-03-01T10:00:00.000Z')]).watches;
    expect(mergeWatches(a, a).added).toBe(0);
  });

  it('drops a Takeout watch the extension already recorded', () => {
    const tk = parseTakeout([entry('aaaaaaaaaaa', '2024-03-01T10:00:00.000Z')]).watches;
    const ex: Watch = { ...tk[0], id: 'ex-1', ts: Date.parse('2024-03-01T10:08:00.000Z'), ms: 480_000, exact: true, source: 'extension' };
    expect(dropTakeoutTwins([...tk, ex]).map((w) => w.id)).toEqual(['ex-1']);
    const other = { ...tk[0], id: 'tk-other', ts: Date.parse('2024-03-05T10:00:00.000Z') };
    expect(dropTakeoutTwins([...tk, ex, other]).map((w) => w.id).sort()).toEqual(['ex-1', 'tk-other']);
  });
});

const mk = (i: number, o: Partial<Watch> = {}): Watch => ({ id: `w${i}`, ts: 0, ms: 600_000, exact: true, videoId: `v${String(i).padStart(10, '0')}`, title: `V${i}`, channel: 'A', channelId: null, kind: 'video', length: 600, reached: 600, source: 'extension', device: 'laptop', ...o });
const local = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();

describe('stats', () => {
  const now = local(2026, 6, 10);
  const all = [
    mk(1, { ts: local(2026, 6, 8, 23), channel: 'A' }), mk(2, { ts: local(2026, 6, 9, 9), channel: 'A' }), mk(3, { ts: local(2026, 6, 10, 9), channel: 'B', ms: 60_000 }),
    mk(4, { ts: local(2026, 6, 10, 10), channel: 'B', exact: false, ms: 0, source: 'takeout' }),
  ];
  const s = computeStats(all, {}, { now, minMs: 30_000 });

  it('counts exact time only from exact watches but counts every watch as a play', () => {
    expect(s.plays).toBe(4); expect(s.exactPlays).toBe(3); expect(s.estimatedPlays).toBe(1);
    expect(s.ms).toBe(600_000 + 600_000 + 60_000);
    expect(s.distinctChannels).toBe(2);
  });
  it('finds streaks and the running streak', () => {
    expect(s.longestStreak.days).toBe(3); expect(s.currentStreak).toBe(3);
  });
  it('applies the minimum length to exact watches only', () => {
    expect(computeStats(all, {}, { now, minMs: 120_000 }).plays).toBe(3);
  });
  it('builds an unbroken series', () => {
    const t = timeSeries(s, {}, now);
    expect(t.unit).toBe('day'); expect(t.points.map((p) => p.value)).toEqual([600_000, 600_000, 60_000]);
  });
  it('reports a session of back-to-back watches', () => {
    expect(s.sessions.count).toBeGreaterThanOrEqual(2);
  });
});

describe('insights', () => {
  it('says nothing about a tiny history and stays honest with a small one', () => {
    expect(computeInsights([mk(1)], {}, { now: Date.now() })).toEqual([]);
    const small = Array.from({ length: 6 }, (_, i) => mk(i, { ts: local(2026, 1, 1 + i) }));
    const ids = computeInsights(small, {}, { now: local(2026, 2, 1) }).map((i) => i.id);
    expect(ids).not.toContain('completion'); // needs 20 measured watches
    expect(ids).toContain('first');
  });

  it('finds the rewatch, the abandoned channel and the shorts share in a bigger history', () => {
    const w: Watch[] = [];
    for (let i = 0; i < 30; i++) w.push(mk(i, { ts: local(2025, 1, 1 + (i % 28), 10 + (i % 3)), channel: i % 2 ? 'Finished' : 'Dropped', ms: i % 2 ? 600_000 : 30_000, reached: i % 2 ? 600 : 30 }));
    for (let i = 0; i < 4; i++) w.push(mk(100 + i, { ts: local(2025, 2, 1 + i), videoId: 'repeatvideo', title: 'The Repeat', channel: 'Finished' }));
    for (let i = 0; i < 10; i++) w.push(mk(200 + i, { ts: local(2025, 3, 1 + i), kind: 'short', ms: 20_000, channel: 'Shorty' }));
    const ins = computeInsights(w, {}, { now: local(2026, 6, 1) });
    const byId = new Map(ins.map((i) => [i.id, i]));
    expect(byId.get('rewatch')?.text).toContain('The Repeat');
    expect(byId.get('completion-channels')?.text).toMatch(/Finished.*Dropped/);
    expect(byId.get('shorts')).toBeTruthy();
    expect(byId.get('ghosts')?.text).toBeTruthy();
    for (const i of ins) { expect(i.text.length).toBeGreaterThan(10); expect(i.text).not.toMatch(/NaN|undefined|Infinity/); }
  });
});

describe('completion', () => {
  it('is unknown for estimated, live, and length-less watches', () => {
    expect(completion(mk(1))).toBe(1);
    expect(completion(mk(1, { exact: false }))).toBeNull();
    expect(completion(mk(1, { kind: 'live' }))).toBeNull();
    expect(completion(mk(1, { length: null }))).toBeNull();
    expect(completion(mk(1, { reached: 150 }))).toBe(0.25);
  });
});

describe('filters', () => {
  const w = [mk(1, { ts: local(2026, 6, 6, 23), kind: 'short' }), mk(2, { ts: local(2026, 6, 8, 9), title: 'Rust talk' })];
  it('narrows by kind, day part, weekend and text', () => {
    expect(filterWatches(w, { ...DEFAULT_FILTER, kind: 'short' })).toHaveLength(1);
    expect(filterWatches(w, { ...DEFAULT_FILTER, dayPart: 'night' })).toHaveLength(1);
    expect(filterWatches(w, { ...DEFAULT_FILTER, days: 'weekdays' }).map((x) => x.id)).toEqual(['w2']);
    expect(filterWatches(w, { ...DEFAULT_FILTER, text: 'rust' })).toHaveLength(1);
    expect(filterWatches(w, { ...DEFAULT_FILTER, range: 'custom', from: '2026-06-08', to: '2026-06-08' }).map((x) => x.id)).toEqual(['w2']);
  });
});

describe('backup', () => {
  const w = [mk(1, { ts: 5 }), mk(2, { ts: 3 })];
  it('round-trips, refuses newer or foreign files, and merges idempotently', async () => {
    const b = makeBackup(w, 1);
    expect(b.watches.map((x) => x.id)).toEqual(['w2', 'w1']);
    expect(parseBackup(JSON.parse(JSON.stringify(b))).watches).toHaveLength(2);
    expect(() => parseBackup({ ...b, version: 99 })).toThrow(/newer/);
    expect(() => parseBackup({ hello: 1 })).toThrow(/not a TurboViewer/);
    const m = mergeWatches(w, [mk(2, { ts: 3 }), mk(3, { ts: 4 })]);
    expect(m.added).toBe(1); expect(m.merged.map((x) => x.id)).toEqual(['w2', 'w3', 'w1']);
    const sealed = await seal(b, 'correct horse');
    expect(JSON.stringify(sealed)).not.toContain('Title');
    expect(parseBackup(await unseal(sealed, 'correct horse')).watches).toHaveLength(2);
    await expect(unseal(sealed, 'wrong')).rejects.toThrow(/Wrong passphrase/);
  });
});

import { groupImports, importIdFor, removeImport, upsertImport, visibleWatches } from '../src/core/imports.ts';

describe('imports grouped by file', () => {
  const file = (name: string, size: number, ids: string[]) => { const importId = importIdFor(name, size); return { importId, watches: ids.map((i, n) => mk(n, { id: i, exact: false, ms: 0, source: 'takeout', importId, ts: 1000 + n })) }; };
  it('gives the same file the same id, groups what each file holds, and removes one file only', () => {
    expect(importIdFor('watch-history.json', 10)).toBe(importIdFor('watch-history.json', 10));
    expect(importIdFor('watch-history.json', 10)).not.toBe(importIdFor('watch-history.json', 11));
    const a = file('a.json', 5, ['t1', 't2']), b = file('b.json', 6, ['t3']);
    const ext = mk(9, { id: 'e1' });
    let infos = upsertImport(upsertImport([], { id: a.importId, name: 'a.json', at: 2, kind: 'takeout' }), { id: b.importId, name: 'b.json', at: 3, kind: 'takeout' });
    const all = [...a.watches, ...b.watches, ext];
    const g = groupImports(all, infos);
    expect(g.map((x) => [x.name, x.count])).toEqual([['Recorded on this device', 1], ['b.json', 1], ['a.json', 2]]); // what was recorded first, then files newest first
    const r = removeImport(all, infos, a.importId);
    expect(r.removed).toBe(2); expect(r.watches.map((w) => w.id).sort()).toEqual(['e1', 't3']); expect(r.infos).toHaveLength(1);
    infos = infos.map((i) => (i.id === b.importId ? { ...i, hidden: true } : i));
    expect(visibleWatches(all, infos).map((w) => w.id).sort()).toEqual(['e1', 't1', 't2']);
    // importing the same file again keeps it hidden and does not duplicate the record
    const again = upsertImport(infos, { id: b.importId, name: 'b.json', at: 9, kind: 'takeout' });
    expect(again).toHaveLength(2); expect(again.find((i) => i.id === b.importId)?.hidden).toBe(true);
  });

  it('backups carry the imported files (v2) and v1 backups still load', () => {
    const f = file('a.json', 5, ['t1']);
    const info = { id: f.importId, name: 'a.json', at: 2, kind: 'takeout' as const };
    const out = parseBackup(JSON.parse(JSON.stringify(makeBackup(f.watches, 1, [info]))));
    expect(out.imports).toEqual([info]); expect(out.watches[0].importId).toBe(f.importId);
    expect(parseBackup({ format: 'turboviewer-backup', version: 1, exportedAt: 1, watches: f.watches }).imports).toEqual([]);
  });
});
