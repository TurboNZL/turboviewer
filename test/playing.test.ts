import { describe, expect, it } from 'vitest';
import { drawnFor, isLive, ShortsLine } from '../src/core/playing.ts';

describe('live or not', () => {
  it('is not live while the length is unknown', () => { expect(isLive(NaN, undefined)).toBe(false); expect(isLive(NaN, false)).toBe(false); });
  it('is live when YouTube says so, also with a length', () => { expect(isLive(50390.1, true)).toBe(true); expect(isLive(NaN, true)).toBe(true); expect(isLive(Infinity, undefined)).toBe(true); });
  it('a video is not', () => expect(isLive(634, false)).toBe(false));
});
describe('whose picture it is', () => { it('is the one it was drawn for', () => { expect(drawnFor('aaaaaa', 'bbbbbb')).toBe(false); expect(drawnFor('bbbbbb', 'bbbbbb')).toBe(true); expect(drawnFor('', 'bbbbbb')).toBe(true); }); });
describe('the line of Shorts', () => {
  const [a, b, c, d, e] = ['short-a', 'short-b', 'short-c', 'short-d', 'short-e'] as const;
  const line = () => { const l = new ShortsLine(); l.arrive(a); l.add([b, c, d, e]); return l; };
  it('goes on in YouTube\'s order', () => { const l = line(); expect(l.ahead()).toEqual([b, c, d]); expect(l.back()).toEqual([]); });
  it('down, up, down is the same Short again', () => { const l = line(); l.arrive(b); l.arrive(a); expect(l.ahead()).toEqual([b, c, d]); expect(l.back()).toEqual([]); l.arrive(b); expect(l.back()).toEqual([a]); expect(l.ahead(1)).toEqual([c]); });
  it('up twice and down twice', () => { const l = line(); for (const x of [b, c, b, a]) l.arrive(x); expect(l.ahead()).toEqual([b, c, d]); l.arrive(b); expect(l.back()).toEqual([a]); expect(l.ahead(2)).toEqual([c, d]); });
  it('another one opened from a list starts a new way on', () => { const l = line(); l.arrive(b); l.arrive(a); l.arrive('short-x'); expect(l.back()).toEqual([a]); expect(l.ahead(2)).toEqual([b, c]); });
  it('knows nothing ahead before YouTube says so', () => { const l = new ShortsLine(); l.arrive(a); expect(l.ahead()).toEqual([]); });
});
