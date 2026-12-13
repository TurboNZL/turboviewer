/**
 * youtube.com's Home and You are TurboViewer's (owner, round 12: "I want the youtube.com page to be replaced by the extension page").
 * At document start on www.youtube.com/ and /feed/you this stops YouTube's page and shows the extension's page in its place, full window,
 * so the address stays youtube.com. Every other page (a video, a channel, search) stays YouTube's. `?tv=off` keeps YouTube's own Home.
 * When YouTube's own navigation goes back to Home (its logo), the tab reloads so this runs again.
 */
import { tabFor } from './takeover-paths.ts';

type Rt = { runtime: { getURL: (p: string) => string; sendMessage?: (m: unknown) => unknown; onMessage?: { addListener: (f: (m: unknown) => void) => void } } };
const api = ((globalThis as unknown as { browser?: Rt }).browser ?? (globalThis as unknown as { chrome: Rt }).chrome);

function take(tab: string): void {
  try { window.stop(); } catch { /* already stopped */ }
  // round 13: with YouTube's half-loaded document kept (stop + replaceChildren), the browser laid the frame out but never painted it (owner: the frame's
  // page was there with visible styles, yet nothing showed and nothing could be picked in DevTools). A fresh empty document has nothing holding rendering back.
  try { document.open(); document.close(); } catch { /* keep the old document and empty it below */ }
  const d = document, root = d.documentElement;
  root.replaceChildren();
  for (const a of [...root.attributes]) root.removeAttribute(a.name);
  const head = d.createElement('head'), body = d.createElement('body');
  const title = d.createElement('title'); title.textContent = 'TurboViewer';
  const style = d.createElement('style');
  style.textContent = 'html,body{margin:0;height:100%;background:#111;overflow:hidden}iframe#tv-takeover{position:fixed;inset:0;width:100%;height:100%;border:0;display:block}';
  head.append(title, style);
  const frame = d.createElement('iframe');
  frame.id = 'tv-takeover';
  frame.src = api.runtime.getURL(`stats.html?tab=${encodeURIComponent(tab)}&framed=1`);
  frame.allow = 'clipboard-write; fullscreen';
  // a note under the frame: hidden once the page inside says it loaded, shown with the reason (and a way to YouTube's own page) when it does not
  const note = d.createElement('div');
  note.setAttribute('style', 'position:fixed;left:16px;right:16px;bottom:16px;z-index:2;padding:12px 16px;border-radius:12px;background:#222;color:#eee;font:14px system-ui,sans-serif;display:none');
  let stage = 'not started';
  // what this page and the frame saw, kept by the background for the next diagnostics report (round 13: the page stayed blank with no error)
  const t0 = Date.now(), stages: string[] = []; let loads = 0, frameProbe: Record<string, unknown>[] = [];
  const word = (v: string) => v.replace(/[^\w .>-]/g, ' ').slice(0, 60);
  frame.addEventListener('load', () => { loads++; });
  const report = (when: string) => {
    try {
      const r = frame.getBoundingClientRect(), cs = getComputedStyle(frame);
      const own = { e: 'takeover', when, ms: Date.now() - t0, stage: word(stage), stages: word(stages.join(' > ')), loads, inPage: frame.isConnected, w: Math.round(r.width), h: Math.round(r.height), display: cs.display, visibility: cs.visibility, opacity: Number(cs.opacity), bodyKids: d.body ? d.body.children.length : -1, headKids: d.head ? d.head.children.length : -1, frames: d.querySelectorAll('iframe').length, iw: innerWidth, ih: innerHeight, path: location.pathname === '/' ? 'home' : 'you' };
      Promise.resolve(api.runtime.sendMessage?.({ type: 'frame-probe', probe: [own, ...frameProbe].slice(0, 30) })).catch(() => { /* background asleep: the next one */ });
    } catch { /* never break the page for a measurement */ }
  };
  setTimeout(() => report('6s'), 6_000); setTimeout(() => report('20s'), 20_000);
  const show = () => {
    note.textContent = '';
    const p = d.createElement('div'); p.textContent = `TurboViewer's page did not finish loading here (${stage}). `;
    const a = d.createElement('a'); a.href = `${location.pathname}?tv=off`; a.textContent = 'Open YouTube’s own page'; a.style.color = '#8cf';
    note.append(p, a); note.style.display = 'block';
  };
  window.addEventListener('message', (e) => {
    if (e.source !== frame.contentWindow) return;
    const nav = (e.data as { tvNav?: unknown } | null)?.tvNav;
    if (typeof nav === 'string' && /^[a-z]{2,12}$/.test(nav)) { // the page inside moved to another tab: the address follows, so a refresh opens the same tab
      try { history.replaceState(null, '', nav === 'home' ? '/' : nav === 'you' ? '/feed/you' : `/feed/you?tvtab=${nav}`); } catch { /* keep the address */ }
      return;
    }
    const pr = (e.data as { tvProbe?: unknown } | null)?.tvProbe;
    if (Array.isArray(pr)) { frameProbe = pr.filter((x) => x && typeof x === 'object').slice(0, 24) as Record<string, unknown>[]; return; }
    const m = (e.data as { tv?: unknown } | null)?.tv; if (typeof m !== 'string') return;
    stage = m.slice(0, 200); stages.push(word(m).slice(0, 20));
    if (stage === 'loaded') note.style.display = 'none'; else if (stage.startsWith('error')) show();
  });
  setTimeout(() => { if (stage !== 'loaded') show(); }, 12_000);
  body.append(frame, note);
  root.append(head, body);
  frame.focus();
  // if this page still does not paint (no animation frame comes while it is shown), open TurboViewer's own page in this tab instead of a blank one
  let painted = false;
  requestAnimationFrame(() => { painted = true; });
  setTimeout(() => {
    if (painted || d.visibilityState !== 'visible') return;
    stages.push('no paint');
    location.replace(api.runtime.getURL(`stats.html?tab=${encodeURIComponent(tab)}&direct=1`));
  }, 3_000);
}

const first = tabFor(location.pathname, location.search);
if (first) {
  // Reproduced in real Chromium (round 15): replacing the document BEFORE the parser has made a <body> leaves the tab laid out but never painted
  // (requestAnimationFrame never fires; the owner saw a blank page with a perfectly laid-out frame). Waiting for the body to exist makes the page paint.
  const go = (): void => { if (document.body) { obs.disconnect(); take(first); } };
  const obs = new MutationObserver(go);
  obs.observe(document, { childList: true, subtree: true });
  go();
} else {
  // YouTube moves between pages without loading a new document: when it lands on Home or You, load that address for real so the page above takes it
  let last = location.pathname;
  setInterval(() => {
    if (location.pathname === last) return;
    last = location.pathname;
    if (tabFor(location.pathname, location.search)) location.reload();
  }, 300);
}
