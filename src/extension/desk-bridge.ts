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
    cmd: (j: string) => send({ t: 'cmd', j }), ready: () => send({ t: 'ready' }), appearance: () => '', share: (id: string) => copyLink(id),
  };
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent) return;
    const d = e.data as { tvDesk?: unknown; fn?: unknown; arg?: unknown } | null;
    if (!d || d.tvDesk !== 1 || typeof d.fn !== 'string' || !/^__tv[A-Za-z]+$/.test(d.fn)) return;
    const f = (window as unknown as Record<string, unknown>)[d.fn];
    if (typeof f === 'function') (f as (a: unknown) => void)(d.arg);
  });
}

/** Share on a computer: the link is copied here, inside the frame the click happened in (the page around it may not write to the clipboard: it has no focus and no click), with a short note. */
function copyLink(id: string): void {
  if (!/^[\w-]{6,20}$/.test(id)) return;
  const url = (location.pathname.includes('shorts') ? 'https://youtube.com/shorts/' : 'https://youtu.be/') + id;
  const note = (msg: string) => {
    let t = document.getElementById('tw-copied');
    if (!t) { t = document.createElement('div'); t.id = 'tw-copied'; t.className = 'card'; t.setAttribute('role', 'status'); t.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);padding:10px 16px;z-index:9;font-size:14px;pointer-events:none;transition:opacity .2s'; document.body.appendChild(t); }
    t.textContent = msg; t.style.opacity = '1'; clearTimeout(Number(t.dataset.timer)); t.dataset.timer = String(setTimeout(() => { t!.style.opacity = '0'; }, 1800));
  };
  const old = () => { const a = document.createElement('textarea'); a.value = url; a.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* none */ } a.remove(); note(ok ? 'Link copied' : url); };
  try { const p = navigator.clipboard?.writeText(url); if (p) p.then(() => note('Link copied'), old); else old(); } catch { old(); }
}
