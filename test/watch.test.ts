import { describe, it, expect } from 'vitest';
import { clock, nextQuality, nextRate, QUALITY_NAMES } from '../src/core/watch.ts';
describe('player screen helpers', () => {
  it('writes time', () => { expect(clock(65)).toBe('1:05'); expect(clock(3725)).toBe('1:02:05'); expect(clock(NaN)).toBe('0:00'); expect(clock(-1)).toBe('0:00'); });
  it('cycles speed', () => { expect(nextRate(1)).toBe(1.25); expect(nextRate(2)).toBe(0.75); expect(nextRate(9)).toBe(1); });
  it('cycles quality through what the player offers, best first, then back to Auto', () => {
    const offered = ['large', 'hd1080', 'hd720'];
    expect(nextQuality('auto', offered)).toBe('hd1080'); expect(nextQuality('hd1080', offered)).toBe('hd720'); expect(nextQuality('hd720', offered)).toBe('large'); expect(nextQuality('large', offered)).toBe('auto');
    expect(nextQuality('auto', [])).toBe('auto'); expect(nextQuality('bogus', offered)).toBe('hd1080');
  });
  it('has a name for every level', () => { expect(QUALITY_NAMES.hd2160).toBe('4K'); });
});
