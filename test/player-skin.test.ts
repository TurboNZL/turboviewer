import { describe, it, expect } from 'vitest';
import { fmtTime, nextSpeed } from '../src/extension/player-skin.ts';
import { normalizeLook } from '../src/core/look.ts';
describe('player skin helpers', () => {
  it('formats time', () => { expect(fmtTime(65)).toBe('1:05'); expect(fmtTime(3725)).toBe('1:02:05'); expect(fmtTime(NaN)).toBe('0:00'); expect(fmtTime(Infinity)).toBe('0:00'); expect(fmtTime(-3)).toBe('0:00'); });
  it('cycles speeds', () => { expect(nextSpeed(1)).toBe(1.25); expect(nextSpeed(2)).toBe(0.75); expect(nextSpeed(3)).toBe(1); });
  it('the player setting is on unless switched off (round 18)', () => { expect(normalizeLook(null).ownPlayer).toBe(true); expect(normalizeLook({ ownPlayer: 'yes' }).ownPlayer).toBe(true); expect(normalizeLook({ ownPlayer: false }).ownPlayer).toBe(true); expect(normalizeLook({ ownPlayer: false, playerChosen: true }).ownPlayer).toBe(false); });
});
