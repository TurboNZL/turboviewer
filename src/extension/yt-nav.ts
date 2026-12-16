/**
 * Moving YouTube's page to another address in the background (extension, youtube.com). YouTube is a single-page app: its own links change the page without
 * loading a new document. We ask it the same way (meta.js `__tvSpaNav`, a 'yt-navigate' event with the page's own endpoint shape); if the address has not
 * changed a moment later, the page is loaded the ordinary way. TurboViewer's own screens sit above YouTube's page and stay put either way: only the page
 * underneath changes. How each move went is kept for the diagnostics report (`navLog`).
 */
import { spaNavigate } from './player-api.ts';

// on the window: host.js and content.js are separate bundles in the same isolated world, and host.js sends the report
const lw = window as unknown as { __tvNavLog?: string[] };
export const navLog: string[] = (lw.__tvNavLog ??= []);
const same = (want: string): boolean => {
  const u = new URL(want, location.origin);
  if (u.pathname === '/shorts' && /^\/shorts\/[\w-]{6,20}$/.test(location.pathname)) return true; // any Short counts as the Shorts page
  return location.pathname === u.pathname && (u.searchParams.get('v') ?? '') === (new URLSearchParams(location.search).get('v') ?? '');
};

export function goTo(path: string, doc: Document = document): void {
  if (same(path)) return;
  const asked = spaNavigate(doc, path);
  const t0 = Date.now();
  if (!asked) { navLog.push('load'); location.assign(path); return; }
  const check = () => {
    if (same(path)) { navLog.push(`spa ${Date.now() - t0}ms`); return; }
    if (Date.now() - t0 > 1500) { navLog.push('spa-failed load'); location.assign(path); return; }
    setTimeout(check, 100);
  };
  setTimeout(check, 100);
  if (navLog.length > 20) navLog.splice(0, navLog.length - 20);
}
