/**
 * The desktop version of the app's own screens: watch-ui.html and shorts-ui.html are laid in an iframe over youtube.com's player (desktop-own.ts) instead of
 * in an Android WebView. They already talk to a native bridge (`TVWatch` / `TVShorts`) and receive calls on `window.__tv…`; in the iframe the bridge is
 * postMessage to the page around them and the calls arrive as messages. Nothing else changes in those pages.
 */
export const isDesk = (): boolean => /[?&]desk=1\b/.test(location.search) && window.parent !== window;

export function installDeskBridge(name: 'TVWatch' | 'TVShorts'): void {
  if (!isDesk()) return;
  document.documentElement.classList.add('tw-desk');
  const send = (o: Record<string, unknown>) => { try { window.parent.postMessage({ tvDeskUi: o }, '*'); } catch { /* the page is gone */ } };
  (window as unknown as Record<string, unknown>)[name] = {
    cmd: (j: string) => send({ t: 'cmd', j }), ready: () => send({ t: 'ready' }), appearance: () => '', share: (id: string) => send({ t: 'share', id }),
  };
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent) return;
    const d = e.data as { tvDesk?: unknown; fn?: unknown; arg?: unknown } | null;
    if (!d || d.tvDesk !== 1 || typeof d.fn !== 'string' || !/^__tv[A-Za-z]+$/.test(d.fn)) return;
    const f = (window as unknown as Record<string, unknown>)[d.fn];
    if (typeof f === 'function') (f as (a: unknown) => void)(d.arg);
  });
}
