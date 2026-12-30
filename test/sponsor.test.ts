import { describe, expect, it } from 'vitest';
import { segmentAt, segmentsOf, sponsorUrl } from '../src/core/sponsor.ts';

const answer = [
  { videoID: 'otherVideo1', segments: [{ segment: [1, 9], category: 'sponsor', actionType: 'skip', videoDuration: 100 }] },
  { videoID: 'thisVideo11', segments: [{ segment: [10, 40], category: 'sponsor', actionType: 'skip', videoDuration: 100 }, { segment: [50, 60], category: 'intro', actionType: 'skip' }, { segment: [70, 70.2], category: 'sponsor' }] },
];

describe('SponsorBlock', () => {
  it('asks by the start of the hash only', () => expect(sponsorUrl('abcdef0123')).toContain('/skipSegments/abcd?'));
  it('keeps this video’s sponsor segments', () => {
    expect(segmentsOf(answer, 'thisVideo11')).toEqual([{ start: 10, end: 40, length: 100 }]);
    expect(segmentsOf(answer, 'unmarked111')).toEqual([]);
    expect(segmentsOf('Not Found', 'thisVideo11')).toEqual([]);
  });
  it('skips once, and not on a different cut of the video', () => {
    const list = segmentsOf(answer, 'thisVideo11');
    expect(segmentAt(list, 12, 100, new Set())).toBe(list[0]);
    expect(segmentAt(list, 9, 100, new Set())).toBeNull();
    expect(segmentAt(list, 12, 100, new Set(list))).toBeNull();
    expect(segmentAt(list, 12, 130, new Set())).toBeNull();
  });
});
