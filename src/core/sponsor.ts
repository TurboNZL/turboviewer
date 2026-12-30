/** SponsorBlock (sponsor.ajay.app): the parts of a video that viewers have marked as a paid promotion. It is asked by the first four characters of
 * the id's SHA-256, so the service is never told which video is watched: it answers for every video sharing them, and ours is picked out here. */
export interface Segment { start: number; end: number; length: number }
export const SPONSOR_API = 'https://sponsor.ajay.app/api/skipSegments/';
export const sponsorUrl = (hash: string): string => `${SPONSOR_API}${hash.slice(0, 4)}?categories=${encodeURIComponent('["sponsor"]')}&actionTypes=${encodeURIComponent('["skip"]')}`;

export function segmentsOf(answer: unknown, videoId: string): Segment[] {
  if (!Array.isArray(answer)) return [];
  const mine = (answer as { videoID?: unknown; segments?: unknown }[]).find((v) => v?.videoID === videoId)?.segments;
  if (!Array.isArray(mine)) return [];
  return (mine as { segment?: unknown; category?: unknown; actionType?: unknown; videoDuration?: unknown }[]).flatMap((s) => {
    const [start, end] = Array.isArray(s?.segment) ? (s.segment as unknown[]).map(Number) : [];
    if (s.category !== 'sponsor' || (s.actionType ?? 'skip') !== 'skip' || !(start! >= 0 && end! - start! >= 1)) return [];
    return [{ start: start!, end: end!, length: Number(s.videoDuration) || 0 }];
  });
}

/** The segment playing at `t`, unless it was skipped already (going back into one plays it) or was marked on a different cut of the video. */
export function segmentAt(list: Segment[], t: number, duration: number, done: ReadonlySet<Segment>): Segment | null {
  return list.find((s) => !done.has(s) && t >= s.start && t < s.end - 0.5 && !(s.length && duration && Math.abs(s.length - duration) > 2)) ?? null;
}
