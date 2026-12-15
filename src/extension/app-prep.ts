/**
 * (2026-12-15, the desktop rebuild) The first part of app.js, run before the stats page and the player screens (see app.ts): it fills TurboViewer's own
 * <body> in youtube.com's document (host.ts made it) and makes the player and Shorts screens as shadow roots in that body, ready for YouTube's real
 * <video> (desktop-own.ts moves it into their `video` slot). Then it fills in the few extension calls a content script does not have (the updater
 * helper, reload, the badge, permissions), each passed to the background.
 */
import { scopeCss, scopeDocCss } from './css-scope.ts';
import type { UiHost } from './ui-root.ts';

declare const __STATS_BODY__: string, __WATCH_BODY__: string, __SHORTS_BODY__: string, __WATCH_CSS__: string, __SHORTS_CSS__: string;

type Port = { postMessage: (m: unknown) => void; disconnect: () => void; onMessage: { addListener: (f: (m: unknown) => void) => void }; onDisconnect: { addListener: (f: () => void) => void } };
type Runtime = { getURL: (p: string) => string; sendMessage: (m: unknown) => Promise<unknown>; connect: (o: { name: string }) => Port; connectNative?: (h: string) => Port; reload?: () => void; lastError?: { message?: string } };
type Chrome = { runtime: Runtime; action?: unknown; permissions?: unknown };
const chromeApi = (globalThis as unknown as { chrome: Chrome }).chrome;
const rt = chromeApi.runtime;
const w = window as unknown as { __tvUiHosts?: Record<string, UiHost>; __tvBody?: HTMLElement };
const d = document, html = d.documentElement;
const ourBody = w.__tvBody ?? d.body;
const url = (p: string) => rt.getURL(p);

// ---- custom elements in this world ---------------------------------------------------------------------------------------------------------------
// A content script's world has no custom elements registry (`window.customElements` is null in Chrome's isolated worlds), and the engine's theme picker
// is one (`<turbo-themes-picker>`): `start({ picker: true })` called `customElements.get` on null, threw, and app.js never started (owner, 2026-12-15:
// "it used the extension page"). This small registry upgrades our own elements by hand: the class's constructor runs with a stand-in for HTMLElement
// that hands back the element already in the page (so its fields land on it), then the element takes the class's prototype and gets its callbacks.
(() => {
  const win = window as unknown as { customElements?: unknown };
  if (win.customElements) return;
  type Ce = HTMLElement & { connectedCallback?: () => void; disconnectedCallback?: () => void; __tvCe?: boolean; __tvOn?: boolean };
  const defs = new Map<string, CustomElementConstructor>();
  const upgrade = (el: Ce): void => {
    const C = defs.get(el.localName);
    if (!C || el.__tvCe) return;
    el.__tvCe = true;
    const base = Object.getPrototypeOf(C) as object;
    try {
      Object.setPrototypeOf(C, function standIn() { return el; });
      Reflect.construct(C, []);
    } catch (e) { console.warn('[TurboViewer] element', el.localName, e); } finally { Object.setPrototypeOf(C, base); }
    Object.setPrototypeOf(el, C.prototype);
    if (el.isConnected) { el.__tvOn = true; try { el.connectedCallback?.(); } catch (e) { console.warn('[TurboViewer] element', el.localName, e); } }
  };
  // connected and disconnected follow where the element is when the batch is read (a move inside one batch changes nothing, as on the web)
  const scan = (n: Node): void => {
    if (n.nodeType !== 1) return; // not instanceof: a content script's world can disagree about page nodes' classes
    for (const el of [n as Element, ...(n as Element).querySelectorAll('*')] as Ce[]) {
      if (!defs.has(el.localName)) continue;
      if (!el.__tvCe) { if (el.isConnected) upgrade(el); continue; }
      if (el.isConnected && !el.__tvOn) { el.__tvOn = true; try { el.connectedCallback?.(); } catch { /* ignore */ } }
      else if (!el.isConnected && el.__tvOn) { el.__tvOn = false; try { el.disconnectedCallback?.(); } catch { /* ignore */ } }
    }
  };
  const registry = {
    get: (name: string) => defs.get(name),
    define: (name: string, C: CustomElementConstructor) => { if (defs.has(name)) return; defs.set(name, C); for (const el of document.querySelectorAll<Ce>(name)) upgrade(el); },
    whenDefined: async (name: string) => defs.get(name),
    upgrade: (n: Node) => scan(n),
  };
  try { Object.defineProperty(window, 'customElements', { value: registry, configurable: true }); } catch (e) { console.warn('[TurboViewer] registry', e); return; }
  new MutationObserver((recs) => {
    if (!defs.size) return;
    for (const r of recs) { for (const n of r.removedNodes) scan(n); for (const n of r.addedNodes) scan(n); }
  }).observe(ourBody, { childList: true, subtree: true });
})();

// ---- the stats page ------------------------------------------------------------------------------------------------------------------------------------
ourBody.innerHTML = __STATS_BODY__.replace(/\b(src|href)="(icons\/[^"]+)"/g, (_m, a: string, p: string) => `${a}="${url(p)}"`);

// ---- the player and Shorts screens -------------------------------------------------------------------------------------------------------------------
const hostCss = d.createElement('style');
hostCss.id = 'tv-ui-host-css';
hostCss.textContent = ''
  + 'body#tv-body>.tv-ui-host{position:fixed;inset:0;z-index:2147482000;display:block;background:var(--bg,#0f0f0f);color:var(--fg,#eee);contain:strict}'
  + 'body#tv-body>.tv-ui-host[hidden]{display:none}'
  // the real video, moved in from YouTube's player (desktop-own.ts): it fills its slot whatever YouTube writes on it
  + '.tv-ui-host>video{position:absolute!important;inset:0!important;left:0!important;top:0!important;width:100%!important;height:100%!important;transform:none!important;object-fit:contain!important;margin:0!important;max-width:none!important;max-height:none!important;display:block!important;visibility:visible!important;opacity:1!important;background:#000}'
  + '#tv-shorts-host>video{object-fit:cover!important}'
  // YouTube's captions, moved in with the video, inside a box that carries the player's class so YouTube's caption rules still apply
  + '.tv-ui-host>.tv-cc{position:absolute!important;inset:0!important;pointer-events:none;background:transparent!important;overflow:hidden}';
(d.head ?? html).appendChild(hostCss);

const SHELL: Record<string, string> = {
  watch: ':host{all:initial}.tv-root{position:absolute;inset:0;overflow:hidden;display:block}.tv-body{position:absolute;inset:0;margin:0}'
    + 'slot[name=video],slot[name=cc]{position:absolute;inset:0;display:block}slot[name=cc]{pointer-events:none;z-index:1}',
  // the Short is a 9:16 box in the middle of the window (it used to be a frame of that size)
  shorts: ':host{all:initial}.tv-root{position:absolute;top:24px;bottom:24px;left:50%;transform:translateX(-50%);aspect-ratio:9/16;max-width:calc(100% - 24px);overflow:hidden;border-radius:16px;display:block}.tv-body{position:absolute;inset:0;margin:0}'
    + 'slot[name=video]{position:absolute;inset:0;display:block}'
    + '.tv-back{all:unset;position:fixed;top:16px;left:16px;z-index:5;cursor:pointer;padding:9px 16px;border-radius:999px;background:rgba(255,255,255,.12);color:#fff;font:15px system-ui,sans-serif}',
};

function makeHost(kind: 'watch' | 'shorts', markup: string, css: string): UiHost {
  const host = d.createElement('div');
  host.id = `tv-${kind}-host`; host.className = 'tv-ui-host'; host.hidden = true;
  const shadow = host.attachShadow({ mode: 'open' });
  const shell = d.createElement('style'); shell.textContent = SHELL[kind];
  const page = d.createElement('style'); page.textContent = scopeCss(css); // the engine's base.css and the screen's own sheet, html/body made .tv-root/.tv-body
  const root = d.createElement('div'); root.className = 'tv-root';
  const body = d.createElement('div'); body.className = 'tv-body';
  body.innerHTML = markup.replace(/\b(src|href)="(icons\/[^"]+)"/g, (_m, a: string, p: string) => `${a}="${url(p)}"`);
  root.appendChild(body);
  shadow.append(shell, page, root);
  if (kind === 'watch') {
    const vid = shadow.getElementById('vid');
    const v = d.createElement('slot'); v.name = 'video';
    const cc = d.createElement('slot'); cc.name = 'cc';
    vid?.prepend(v, cc);
  } else {
    const stage = shadow.getElementById('stage');
    const v = d.createElement('slot'); v.name = 'video';
    stage?.prepend(v);
    const back = d.createElement('button'); back.type = 'button'; back.className = 'tv-back'; back.textContent = '‹ Back';
    back.addEventListener('click', () => (window as unknown as { __tvDeskUi?: (k: string, m: unknown) => void }).__tvDeskUi?.('shorts', { t: 'cmd', j: '{"a":"back"}' }));
    shadow.prepend(back);
  }
  ourBody.appendChild(host);
  return { host, shadow, root, body };
}
const hosts = { watch: makeHost('watch', __WATCH_BODY__, __WATCH_CSS__), shorts: makeHost('shorts', __SHORTS_BODY__, __SHORTS_CSS__) };
w.__tvUiHosts = hosts;

// ---- the engine's look in the screens -------------------------------------------------------------------------------------------------------------
// The engine (run by the stats page) puts its tokens and data-* attributes on <html> and its style sheets in <head>. Inside a shadow root `html` is
// `.tv-root`, so the attributes and tokens are copied onto each `.tv-root` and the sheets are copied in, scoped. The document's copy is scoped to our
// body too (the engine's own sheet is switched off), so YouTube's own pages look as YouTube made them when they show.
const mirrorRoot = (): void => {
  const tokens = Array.from({ length: html.style.length }, (_x, i) => html.style.item(i)).filter((p) => p.startsWith('--')).map((p) => `${p}:${html.style.getPropertyValue(p)}`).join(';');
  for (const h of Object.values(hosts)) {
    for (const a of [...h.root.attributes]) if (a.name.startsWith('data-') && !html.hasAttribute(a.name)) h.root.removeAttribute(a.name);
    for (const a of [...html.attributes]) if (a.name.startsWith('data-') && !a.name.startsWith('data-tv-')) h.root.setAttribute(a.name, a.value);
    if (h.root.dataset.tvTokens !== tokens) { h.root.dataset.tvTokens = tokens; h.root.style.cssText = tokens; }
  }
};
new MutationObserver(mirrorRoot).observe(html, { attributes: true });
mirrorRoot();

const THEME_IDS = ['turbothemes-css', 'turbothemes-packs-css'];
const copies = new Map<string, string>();
const mirrorSheets = (): void => {
  for (const id of THEME_IDS) {
    const el = d.head?.querySelector<HTMLStyleElement>(`style#${id}`);
    const raw = el?.textContent ?? '';
    if (el && el.media !== 'not all') el.media = 'not all';
    if (copies.get(id) === raw) continue;
    copies.set(id, raw);
    let doc = d.getElementById(`${id}-doc`) as HTMLStyleElement | null;
    if (!doc) { doc = d.createElement('style'); doc.id = `${id}-doc`; (d.head ?? html).appendChild(doc); }
    doc.textContent = raw ? scopeDocCss(raw) : '';
    for (const h of Object.values(hosts)) {
      let s = h.shadow.querySelector<HTMLStyleElement>(`style[data-tv-sheet="${id}"]`);
      if (!s) { s = d.createElement('style'); s.dataset.tvSheet = id; h.shadow.insertBefore(s, h.shadow.firstChild!.nextSibling); }
      s.textContent = raw ? scopeCss(raw) : '';
    }
  }
};
if (d.head) new MutationObserver(mirrorSheets).observe(d.head, { childList: true, subtree: true, characterData: true });
mirrorSheets();

// ---- extension calls a content script does not have, passed to the background ----------------------------------------------------------------------
try {
  // the updater helper (native messaging): the background holds the real port and passes messages both ways
  rt.connectNative = (h: string): Port => rt.connect({ name: 'native:' + h });
  rt.reload = () => { void rt.sendMessage({ type: 'reload' }).catch(() => { /* reloading */ }); };
  chromeApi.action = {
    setBadgeText: (o: { text: string }) => { void rt.sendMessage({ type: 'badge', text: o.text }).catch(() => { /* asleep */ }); },
    setBadgeBackgroundColor: (o: { color: string }) => { void rt.sendMessage({ type: 'badge', color: o.color }).catch(() => { /* asleep */ }); },
  };
  // permissions: a check is answered by the background; a request needs an extension page (the browser asks there), opened on Data
  chromeApi.permissions = {
    contains: async (p: unknown) => !!(await rt.sendMessage({ type: 'perm-has', p }).catch(() => false)),
    request: async (p: unknown) => {
      if (await rt.sendMessage({ type: 'perm-has', p }).catch(() => false)) return true;
      void rt.sendMessage({ type: 'open-ext', tab: 'data' }).catch(() => { /* asleep */ });
      return false;
    },
  };
} catch (e) { console.warn('[TurboViewer] polyfills', e); }
