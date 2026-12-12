/**
 * youtube.com's Home and You are TurboViewer's (owner, round 12: "I want the youtube.com page to be replaced by the extension page").
 * At document start on www.youtube.com/ and /feed/you this stops YouTube's page and shows the extension's page in its place, full window,
 * so the address stays youtube.com. Every other page (a video, a channel, search) stays YouTube's. `?tv=off` keeps YouTube's own Home.
 * When YouTube's own navigation goes back to Home (its logo), the tab reloads so this runs again.
 */
import { tabFor } from './takeover-paths.ts';

type Rt = { runtime: { getURL: (p: string) => string; onMessage?: { addListener: (f: (m: unknown) => void) => void } } };
const api = ((globalThis as unknown as { browser?: Rt }).browser ?? (globalThis as unknown as { chrome: Rt }).chrome);

function take(tab: string): void {
  try { window.stop(); } catch { /* already stopped */ }
  const d = document, root = d.documentElement;
  root.replaceChildren();
  const head = d.createElement('head'), body = d.createElement('body');
  const title = d.createElement('title'); title.textContent = 'TurboViewer';
  const style = d.createElement('style');
  style.textContent = 'html,body{margin:0;height:100%;background:#111;overflow:hidden}iframe#tv-takeover{position:fixed;inset:0;width:100%;height:100%;border:0;display:block}';
  head.append(title, style);
  const frame = d.createElement('iframe');
  frame.id = 'tv-takeover';
  frame.src = api.runtime.getURL(`stats.html?tab=${encodeURIComponent(tab)}&framed=1`);
  frame.allow = 'clipboard-write; fullscreen';
  body.append(frame);
  root.append(head, body);
  frame.focus();
}

const first = tabFor(location.pathname, location.search);
if (first) take(first);
else {
  // YouTube moves between pages without loading a new document: when it lands on Home or You, load that address for real so the page above takes it
  let last = location.pathname;
  setInterval(() => {
    if (location.pathname === last) return;
    last = location.pathname;
    if (tabFor(location.pathname, location.search)) location.reload();
  }, 300);
}
