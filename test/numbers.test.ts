import { expect, test } from 'vitest';
import { shortCount } from '../src/core/numbers.ts';
import { dateWords } from '../src/core/dates.ts';
test('counts are cut, not rounded', () => {
  const all = { '405681': '405K', '1559043': '1.5M', '8586': '8.5K', '130123': '130K', '999': '999', '0': '0', '999999': '999K', '405,681 views': '405K views', '3,401 watching': '3.4K watching', '1000': '1K', '2100000000': '2.1B', '1.2M views': '1.2M views', '10M': '10M', 'No views': 'No views', '': '' };
  for (const [from, to] of Object.entries(all)) expect(shortCount(from)).toBe(to);
});
test('a day in words', () => { expect(dateWords('2026-12-23')).toBe('23 Dec 2026'); expect(dateWords('2026-03-01T10:00:00-08:00')).toBe('1 Mar 2026'); expect(dateWords('3 days ago')).toBe('3 days ago'); });
