import { describe, expect, it } from 'vitest';
import { backendDate, backendMonth, fileDate, humanDate, humanMonth, monthKeyLabel } from '../src/core/dates.ts';

describe('TurboSuite dates', () => {
  const t = new Date(2026, 2, 1, 15, 4).getTime();
  it('people read "1 Mar 2026"', () => { expect(humanDate(t)).toBe('1 Mar 2026'); expect(humanMonth(t)).toBe('Mar 2026'); });
  it('the backend writes "2026/03/01"', () => { expect(backendDate(t)).toBe('2026/03/01'); expect(backendMonth(t)).toBe('2026/03'); });
  it('month keys read back as names, file names keep dashes', () => { expect(monthKeyLabel('2026/12')).toBe('Dec 2026'); expect(fileDate(t)).toBe('2026-03-01'); });
});
