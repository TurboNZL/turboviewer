import { describe, expect, it } from 'vitest';
import { healChannels, countUnknown } from '../src/core/heal.ts';
import { channelKey, computeStats } from '../src/core/stats.ts';
import { LEGACY_ID, groupImports, upsertImport, visibleWatches, removeImport } from '../src/core/imports.ts';
import type { Watch } from '../src/core/model.ts';

const w = (id: string, videoId: string, channel: string, channelId: string | null, extra: Partial<Watch> = {}): Watch => ({ id, ts: 1_700_000_000_000, ms: 60_000, exact: true, videoId, title: 't', channel, channelId, kind: 'video', length: null, reached: null, source: 'extension', device: null, ...extra });
const apply = (all: Watch[]) => { const f = healChannels(all); return all.map((x) => f.find((o) => o.id === x.id) ?? x); };

describe('healing unknown channels', () => {
  it('an Unknown channel watch takes its channel from another watch of the same video', () => {
    const id = 'UC' + 'a'.repeat(22);
    const fixed = healChannels([w('a', 'v1', 'Unknown channel', null), w('b', 'v1', 'Some Channel', id)]);
    expect(fixed).toHaveLength(1);
    expect(fixed[0]).toMatchObject({ id: 'a', channel: 'Some Channel', channelId: id });
  });
  it('a name seen with an id once gets that id; no guess when two ids share the name', () => {
    const id = 'UC' + 'b'.repeat(22);
    expect(healChannels([w('a', 'v1', 'Name', null), w('b', 'v2', 'Name', id)]).map((x) => [x.id, x.channelId])).toEqual([['a', id]]);
    expect(healChannels([w('a', 'v1', 'Name', null), w('b', 'v2', 'Name', id), w('c', 'v3', 'name', 'UC' + 'c'.repeat(22))])).toHaveLength(0);
  });
  it('nothing to learn: unknown stays unknown, and healing twice changes nothing more', () => {
    const all = [w('a', 'v1', 'Unknown channel', null), w('b', 'v2', 'X', null)];
    expect(healChannels(all)).toHaveLength(0);
    expect(countUnknown(all)).toBe(1);
    const more = apply([...all, w('c', 'v1', 'Real', 'UC' + 'd'.repeat(22))]);
    expect(healChannels(more)).toHaveLength(0);
    expect(countUnknown(more)).toBe(0);
  });
  it('after healing, the stats count one channel instead of a name bucket and an id bucket', () => {
    const id = 'UC' + 'e'.repeat(22), all = [w('a', 'v1', 'Chan', null), w('b', 'v2', 'Chan', id)];
    expect(channelKey(all[0]!)).not.toBe(channelKey(all[1]!));
    expect(computeStats(apply(all)).distinctChannels).toBe(1);
  });
});

describe('imports from before files were tracked', () => {
  it('are listed as one group that can be assigned, hidden and removed', () => {
    const old = [w('t1', 'v1', 'A', null, { source: 'takeout', exact: false, ms: 0 }), w('t2', 'v2', 'A', null, { source: 'takeout', exact: false, ms: 0 })], rec = w('r1', 'v3', 'B', null);
    const all = [...old, rec];
    expect(groupImports(all, []).map((g) => [g.kind, g.count])).toEqual([['recorded', 1], ['earlier', 2]]);
    const infos = upsertImport([], { id: LEGACY_ID, name: 'Earlier imports', at: 0, kind: 'takeout', hidden: true });
    expect(visibleWatches(all, infos).map((x) => x.id)).toEqual(['r1']);
    expect(removeImport(all, infos, LEGACY_ID).removed).toBe(2);
  });
  it('a group with no file record shows the profile its watches carry', () => {
    const g = groupImports([w('t1', 'v1', 'A', null, { source: 'takeout', exact: false, account: 'Work' })], []);
    expect(g[0]!.account).toBe('Work');
  });
});
