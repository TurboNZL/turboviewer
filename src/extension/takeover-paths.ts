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

