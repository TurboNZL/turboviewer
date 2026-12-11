import { describe, expect, it } from 'vitest';
import { buildParity, parityLines } from '../src/core/parity.ts';
import { parseTakeout, takeoutShape, urlShape } from '../src/core/takeout.ts';
import { synth } from './fixtures/synth.mjs';
import type { Watch } from '../src/core/model.ts';

describe('sanitised parity report', () => {
  const { exact, takeoutEntries, now } = synth({ exactDays: 60, takeoutDays: 120 });
  // let the import overlap the recorded period, as a real Takeout does: the same watches, stamped with their start
  const overlapEntries = (exact as Watch[]).slice(-40).map((w) => ({ header: 'YouTube', title: `Watched ${w.title}`, titleUrl: `https://www.youtube.com/watch?v=${w.videoId}`, subtitles: [{ name: w.channel, url: `https://www.youtube.com/channel/${w.channelId}` }], time: new Date(w.ts - w.ms - 30_000).toISOString(), products: ['YouTube'] }));
  const entries = [...takeoutEntries, ...overlapEntries];
  const all = [...(exact as Watch[]), ...parseTakeout(entries, 'import', 'imp-1').watches];
  const p = buildParity(all, [takeoutShape(entries)]);
  const text = parityLines(p).join('\n');

  it('matches recorded watches with their imported twins and says how far apart their times are', () => {
    expect(p.overlapDays).toBeGreaterThan(0);
    expect(p.pairs.matched).toBeGreaterThan(30);
    expect(p.pairs.deltaMinutes['-2..2']).toBeGreaterThan(30);
    expect(p.pairs.sameChannel).toBe(p.pairs.matched);
  });
  it('contains no title, channel, id or date from the history', () => {
    for (const w of all.slice(0, 400)) {
      expect(text).not.toContain(w.title); expect(text).not.toContain(w.videoId); expect(text).not.toContain(w.channel);
      if (w.channelId) expect(text).not.toContain(w.channelId);
    }
    expect(text).not.toMatch(/\b20\d\d-\d\d-\d\d/); expect(text).not.toMatch(/UC[\w-]{22}/);
    expect(text).toContain('Watched ×'); expect(text).toContain('youtube.com/watch?v');
  });
  it('shapes links without ids and handles', () => {
    expect(urlShape('https://www.youtube.com/channel/UC' + 'a'.repeat(22))).toBe('youtube.com/channel/<id>');
    expect(urlShape('https://www.youtube.com/@someone/videos')).toBe('youtube.com/@<handle>/videos');
    expect(urlShape('https://www.youtube.com/watch?v=abcdefghijk&t=5')).toBe('youtube.com/watch?t&v');
    expect(urlShape(undefined)).toBe('none');
  });
});
