/**
 * The desktop version of the app's own screens (watch-ui, shorts-ui). They talk to a native bridge (`TVWatch` / `TVShorts`) and receive calls on
 * `window.__tv…`. On a computer they are shadow roots in youtube.com's own document (app.ts), so the bridge is a plain call into desktop-own.ts;
 * the older form (the page in an iframe, bridge = postMessage) is kept for pages opened that way.
 */
import { uiRoot } from './ui-root.ts';
/** (2026-12-15) On a computer the screens are shadow roots inside youtube.com's own document (app.ts); the iframe form below is kept only for pages opened that way. */
const hosted = (): boolean => !!(window as unknown as { __tvUiHosts?: unknown }).__tvUiHosts;
/** (2026-12-15) the Android app's YouTube view hosted the screens in its own document (2026-12-15); since 2026-12-16 the stats page hosts them (app-android.ts), but it is a phone: no computer layout, keys or mouse */
export const androidDoc = (): boolean => !!(window as unknown as { __tvAndroidDoc?: boolean }).__tvAndroidDoc;
export const isDesk = (): boolean => (hosted() && !androidDoc()) || (/[?&]desk=1\b/.test(location.search) && window.parent !== window);

export function installDeskBridge(name: 'TVWatch' | 'TVShorts'): void {
  if (!isDesk() && !(hosted() && androidDoc())) return;
  const kind = name === 'TVWatch' ? 'watch' : 'shorts';
  if (hosted()) {
    // the same window as desktop-own.ts (content.js): the screen's commands are a plain call, and its calls arrive as plain calls on window.__tv…
    const ui = uiRoot(kind);
    if (!androidDoc()) ui.root.classList.add('tw-desk');
    const to = (o: Record<string, unknown>) => { try { (window as unknown as { __tvDeskUi?: (k: string, o: Record<string, unknown>) => void }).__tvDeskUi?.(kind, o); } catch (e) { console.warn('[TurboViewer]', e); } };
    (window as unknown as Record<string, unknown>)[name] = { cmd: (j: string) => to({ t: 'cmd', j }), ready: () => { const r = ((window as unknown as { __tvUiReady?: Record<string, boolean> }).__tvUiReady ??= {}); r[kind] = true; to({ t: 'ready' }); }, appearance: () => '', share: (id: string) => { if (androidDoc()) to({ t: 'share', id }); else copyLink(id, ui.body); } };
    return;
  }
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
function copyLink(id: string, into: HTMLElement = document.body): void {
  if (!/^[\w-]{6,20}$/.test(id)) return;
  const url = (location.pathname.includes('shorts') ? 'https://youtube.com/shorts/' : 'https://youtu.be/') + id;
  const note = (msg: string) => {
    let t = into.querySelector<HTMLElement>('#tw-copied');
    if (!t) { t = document.createElement('div'); t.id = 'tw-copied'; t.className = 'card'; t.setAttribute('role', 'status'); t.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);padding:10px 16px;z-index:9;font-size:14px;pointer-events:none;transition:opacity .2s'; into.appendChild(t); }
    t.textContent = msg; t.style.opacity = '1'; clearTimeout(Number(t.dataset.timer)); t.dataset.timer = String(setTimeout(() => { t!.style.opacity = '0'; }, 1800));
  };
  const old = () => { const a = document.createElement('textarea'); a.value = url; a.style.cssText = 'position:fixed;opacity:0'; into.appendChild(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* none */ } a.remove(); note(ok ? 'Link copied' : url); };
  try { const p = navigator.clipboard?.writeText(url); if (p) p.then(() => note('Link copied'), old); else old(); } catch { old(); }
}
