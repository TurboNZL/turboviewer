import { describe, expect, it } from 'vitest';
import { deskPlayer, deskSide, deskSideLeft } from '../src/core/watch-layout.ts';

describe('desktop watch layout', () => {
  it('has no side bar on a narrow window', () => {
    expect(deskSide(900)).toBe(0);
    const p = deskPlayer(900, 800);
    expect(p.l + p.w / 2).toBeCloseTo(450, 0);
  });
  it('keeps the player left of the side bar on a wide window', () => {
    for (const [W, H] of [[1280, 720], [1920, 1080], [2560, 1440], [1000, 1200]]) {
      const p = deskPlayer(W, H), sl = deskSideLeft(W);
      expect(deskSide(W)).toBeGreaterThanOrEqual(340);
      expect(p.l + p.w).toBeLessThanOrEqual(sl - 24);
      expect(p.l).toBeGreaterThanOrEqual(24);
      expect(p.t + p.h).toBeLessThanOrEqual(H);
    }
  });
});
