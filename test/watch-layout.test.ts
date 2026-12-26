import { describe, expect, it } from 'vitest';
import { DESK_TOP, DOCK, RAIL, deskCorner, deskFrame, deskPlayer, deskSide, deskSideLeft } from '../src/core/watch-layout.ts';

const SIZES: [number, number][] = [[1280, 720], [1920, 1080], [2560, 1440], [1100, 1200], [900, 800], [600, 900]];
describe('desktop watch layout', () => {
  it('has no side bar on a narrow window', () => {
    expect(deskSide(900)).toBe(0);
    const p = deskPlayer(900, 800);
    expect(p.l + p.w / 2).toBeCloseTo(450, 0);
  });
  it('keeps the player clear of the rail, the dock, the search bar and Up next', () => {
    for (const nav of ['rail', 'dock'] as const) for (const [W, H] of SIZES) {
      const f = deskFrame(W, H, nav), p = deskPlayer(W, H, f);
      expect(p.l).toBeGreaterThanOrEqual(f.l || 24);
      expect(p.t).toBe(DESK_TOP);
      expect(p.t + p.h).toBeLessThanOrEqual(H - f.b);
      if (deskSide(W, f)) { expect(deskSide(W, f)).toBeGreaterThanOrEqual(340); expect(p.l + p.w).toBeLessThanOrEqual(deskSideLeft(W, f) - 24); }
      else expect(p.l + p.w).toBeLessThanOrEqual(W - 24);
    }
  });
  it('gives the rail a column and the dock a strip, and a narrow window the dock', () => {
    expect(deskFrame(1600, 900, 'rail')).toEqual({ l: RAIL, b: 0 });
    expect(deskFrame(1600, 900, 'dock')).toEqual({ l: 0, b: DOCK });
    expect(deskFrame(700, 900, 'rail')).toEqual({ l: 0, b: DOCK });
    expect(deskFrame(1600, 400, 'dock').b).toBe(0);
  });
  it('lifts the corner player over the dock only where they meet', () => {
    const at = (W: number, nav: 'rail' | 'dock') => { const c = deskCorner(W, 900, deskFrame(W, 900, nav)); return 900 - c.t - c.h; };
    expect(at(1000, 'dock')).toBe(100); expect(at(1600, 'dock')).toBe(20); expect(at(1000, 'rail')).toBe(20);
  });
});
