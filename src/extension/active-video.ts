/**
 * The video the person is looking at. A Shorts page keeps the neighbouring Shorts loaded as extra <video> elements, so
 * `querySelector('video')` can return one of those (paused, off screen). Acting on it (starting it, reading its state, recording it)
 * fights YouTube, which pauses it again: that was the Short that paused and restarted over and over.
 * The one that covers most of the window wins; a playing one beats a paused one when they tie.
 */
export function activeVideo(doc: Document = document): HTMLVideoElement | null {
  const all = [...doc.querySelectorAll('video')] as HTMLVideoElement[];
  if (all.length < 2) return all[0] ?? null;
  const w = doc.defaultView?.innerWidth ?? 0, h = doc.defaultView?.innerHeight ?? 0;
  let best: HTMLVideoElement | null = null, bestScore = -1;
  for (const v of all) {
    const r = v.getBoundingClientRect();
    const area = Math.max(0, Math.min(r.right, w) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, h) - Math.max(r.top, 0));
    const score = area + (!v.paused && !v.ended ? 1 : 0);
    if (score > bestScore) { best = v; bestScore = score; }
  }
  return best;
}
