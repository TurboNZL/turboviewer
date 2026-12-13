import { describe, expect, it } from 'vitest';
import { applyShortAnswers, idsToCheck } from '../src/core/shorts-repair.ts';
import type { Watch } from '../src/core/model.ts';

const w = (id: string, over: Partial<Watch> = {}): Watch => ({ id: 'w' + id, videoId: id, title: 't', channel: 'c', kind: 'video', source: 'takeout', ts: 1, ...over }) as Watch;

describe('shorts repair', () => {
  it('asks once per imported video id that has no answer', () => {
    const all = [w('aaaaaaaaaaa'), w('aaaaaaaaaaa', { ts: 2 }), w('bbbbbbbbbbb'), w('ccccccccccc', { source: 'extension' }), w('ddddddddddd', { kind: 'short' })];
    expect(idsToCheck(all, { bbbbbbbbbbb: false })).toEqual(['aaaaaaaaaaa']);
  });
  it('marks only imported videos whose id is a Short', () => {
    const all = [w('aaaaaaaaaaa'), w('bbbbbbbbbbb')];
    expect(applyShortAnswers(all, { aaaaaaaaaaa: true, bbbbbbbbbbb: false }).map((x) => [x.videoId, x.kind])).toEqual([['aaaaaaaaaaa', 'short']]);
  });
});
