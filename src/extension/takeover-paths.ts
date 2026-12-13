/** Which youtube.com addresses the extension takes over (takeover.ts); pure, for tests. */
export const takenPath = (path: string): boolean => path === '/' || path === '/feed/you' || path === '/feed/you/';
/** Which TurboViewer screen a youtube.com address opens: Home for /, You (or a tab named by `tvtab`) for /feed/you. */
export function tabFor(path: string, search: string): string | null {
  const q = new URLSearchParams(search);
  if (q.get('tv') === 'off' || !takenPath(path)) return null;
  if (path === '/') return 'home';
  const t = q.get('tvtab') ?? '';
  return /^[a-z]{2,12}$/.test(t) ? t : 'you';
}


/** Addresses the page inside may send YouTube to: YouTube's own pages only (a video, a Short, a feed, results, a channel, a playlist). */
export const goPath = (p: unknown): p is string =>
  typeof p === 'string' && p.length < 300 && /^\/(?!\/)[\w\-./?=&%@+~:,]*$/.test(p); // a path on youtube.com itself (never another site, never a script address)
