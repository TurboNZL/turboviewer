import { describe, expect, it } from 'vitest';
import { applySaid, knownKind, readAnswer, toAsk } from '../src/core/kinds.ts';
import { mergeWatches } from '../src/core/backup.ts';
import type { Watch } from '../src/core/model.ts';

const w = (id: string, over: Partial<Watch> = {}): Watch => ({ id: 'w' + id + (over.ts ?? 1), videoId: id, title: 't', channel: 'c', channelId: null, kind: 'video', source: 'takeout', ts: 1, ms: 0, exact: false, length: null, reached: null, device: null, ...over });
const says = (over: object, shorts = false) => ({ playabilityStatus: { status: 'UNPLAYABLE' }, videoDetails: { videoId: 'aaaaaaaaaaa', lengthSeconds: '30', isLiveContent: false, channelId: 'UCx', author: 'Someone', ...over }, microformat: { playerMicroformatRenderer: { isShortsEligible: shorts } } });

describe('what an imported watch was', () => {
  it('is not called a video before YouTube was asked', () => {
    expect(knownKind(w('aaaaaaaaaaa'))).toBe('unchecked'); expect(knownKind(w('aaaaaaaaaaa', { source: 'extension' }))).toBe('video');
    expect(knownKind(w('aaaaaaaaaaa', { asked: 'video' }))).toBe('video'); expect(knownKind(w('aaaaaaaaaaa', { asked: 'gone' }))).toBe('gone');
  });
  it('is asked once per video, newest first, and never twice', () => {
    const all = [w('aaaaaaaaaaa'), w('aaaaaaaaaaa', { ts: 5 }), w('bbbbbbbbbbb', { ts: 3 }), w('ccccccccccc', { source: 'extension' }), w('ddddddddddd', { kind: 'short' }), w('eeeeeeeeeee', { asked: 'gone' }), w('fffffffffff', { source: 'extension', channel: 'Unknown channel' })];
    expect(toAsk(all)).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb', 'fffffffffff']);
    const said = { aaaaaaaaaaa: readAnswer(says({}))!, bbbbbbbbbbb: readAnswer({ playabilityStatus: { status: 'ERROR' } })!, fffffffffff: readAnswer(says({}))! }, by = new Map(applySaid(all, said).map((x) => [x.id, x]));
    expect(toAsk(all.map((x) => by.get(x.id) ?? x))).toEqual([]);
  });
  it('is read from the answer, and an answer about nothing is no answer', () => {
    expect(readAnswer(says({}, true))?.is).toBe('short'); expect(readAnswer(says({ isLiveContent: true }, true))).toMatchObject({ is: 'live', length: null }); expect(readAnswer(says({ lengthSeconds: '61' }))).toMatchObject({ is: 'video', length: 61 });
    expect(readAnswer({ playabilityStatus: { status: 'LOGIN_REQUIRED' } })).toBeNull(); expect(readAnswer('<html>')).toBeNull(); expect(readAnswer(null)).toBeNull();
  });
  it('never turns a length into time watched, and leaves what was recorded here alone', () => {
    const [a, b] = applySaid([w('aaaaaaaaaaa', { channel: 'Unknown channel' }), w('aaaaaaaaaaa', { source: 'extension', exact: true, ms: 5000, channel: 'Unknown channel', ts: 2 })], { aaaaaaaaaaa: readAnswer(says({}, true))! });
    expect(a).toMatchObject({ kind: 'short', length: 30, ms: 0, exact: false, channel: 'Someone', channelId: 'UCx' }); expect(b).toMatchObject({ kind: 'video', length: null, ms: 5000, channel: 'Someone' });
  });
  it('comes along from a device that asked already', () => {
    const { merged } = mergeWatches([w('aaaaaaaaaaa')], [w('aaaaaaaaaaa', { asked: 'live', kind: 'live' })]); expect(merged[0]).toMatchObject({ asked: 'live', kind: 'live' });
  });
});
