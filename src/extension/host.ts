/**
 * TurboViewer on youtube.com, the desktop rebuild (2026-12-15, owner: "the youtube page loads ideally not physically behind the actual page, but is
 * completely hidden ... use it purely for oauth and passing through the content to the app"; "rip the element from the youtube.com page into the
 * turboviewer elements"; "it's not a fully functioning page with youtube just running like a background process").
 *
 * TurboViewer is no longer a frame laid over youtube.com. It IS the page in this tab:
 *  - YouTube's own <body> stays in the document (its scripts need it: sign-in, the player, its data) but is hidden and takes no input.
 *  - TurboViewer's page is a second <body id="tv-body"> beside it, made as soon as YouTube's exists (so `document.body` in YouTube's own world is
 *    still YouTube's). In this script's world (the extension's isolated world, shared with app.js and content.js) `document.body` and
 *    `document.getElementById` answer for TurboViewer's body first, so the stats page, the engine and the plugins run unchanged.
 *  - app.js (src/extension/app.ts) fills that body: the stats page, and the player and Shorts screens in shadow roots. desktop-own.ts moves YouTube's
 *    real <video> into them.
 *  - localStorage in this world is TurboViewer's own (kept in chrome.storage.local), never youtube.com's, so YouTube's scripts cannot read a token.
 * Modes: 'app' (Home, You, any of our tabs), 'wait' (a video or a Short until our screen is ready), 'off' (a YouTube page that is not ours yet, e.g. a
 * channel: YouTube's body shows and ours hides). `?tv=off` keeps YouTube's own pages in this tab.
 */
import { scopeDocCss } from './css-scope.ts';
import { goPath, tabFor } from './takeover-paths.ts';
import { goTo, navLog } from './yt-nav.ts';
import { cleanAct, cleanDone } from './yt-acts.ts';
import { tvOff } from './tv-off.ts';
import { embed, embedAppearance } from './embed.ts';

type Store = { get: (k: string | string[]) => Promise<Record<string, unknown>>; set: (o: Record<string, unknown>) => Promise<void> };
type Rt = { runtime: { getURL: (p: string) => string; sendMessage?: (m: unknown) => unknown }; storage?: { local?: Store } };
const api = ((globalThis as unknown as { browser?: Rt }).browser ?? (globalThis as unknown as { chrome: Rt }).chrome);
type W = {
  __tvDeskWanted?: boolean; __tvDeskReady?: boolean; __tvHostStarted?: boolean; __tvContent?: number; __tvLookAt?: number; __tvDeskInfo?: () => string;
  __tvQueue?: string[]; __tvMiniApp?: (on: boolean, keep?: boolean) => void; __tvDeskMiniExpand?: () => void; __tvDeskLoading?: (p: string) => void;
  __tvHost?: (m: Record<string, unknown>) => void; __tvFromHost?: ((d: unknown) => void)[]; __tvToApp?: (m: unknown) => void;
  __tvStartTab?: string; __tvBody?: HTMLElement; __tvAppStage?: string;
};
const w = window as unknown as W;

const HOST_CSS = ''
  // TurboViewer up: YouTube's body is laid out (its player and scripts keep working) but never seen and never touched
  + 'html.tv-host{font-size:16px!important;background:hsl(var(--bg,0 0% 6%))!important;overflow:auto!important}'
  + 'html.tv-host>body:not(#tv-body){visibility:hidden!important;position:fixed!important;inset:0!important;overflow:hidden!important;pointer-events:none!important;z-index:-1!important}'
  + 'html>body#tv-body{display:none;margin:0}html.tv-host>body#tv-body{display:block}'
  // (16 Dec) our body never scrolls by itself (YouTube's rules for <body> reach it too): the page scrolls, so the side bar stays put while it does (owner)
  + 'html.tv-host>body#tv-body{overflow:visible!important;contain:none!important;transform:none!important;height:auto!important;min-height:100vh}'
  // YouTube's own screens are never drawn while ours are up (nothing lazy-loads in them: no pictures, no comments)
  + 'html.tv-host :is(ytd-masthead,#masthead-container,#guide,tp-yt-app-drawer,ytd-mini-guide-renderer,ytd-browse,ytd-search,#secondary,ytd-comments,#chat-container,ytd-miniplayer,ytd-popup-container,tp-yt-iron-overlay-backdrop){display:none!important}'
  // a full-window screen (video, Shorts): our page does not scroll under it
  + 'html.tv-host.tv-screen{overflow:hidden!important}'
  // while a video or a Short opens: TurboViewer's own loading screen, never YouTube's page
  + 'html>#tv-wait{position:fixed;inset:0;z-index:2147483000;display:none;align-items:center;justify-content:center;flex-direction:column;gap:14px;background:hsl(var(--bg,0 0% 6%));color:hsl(var(--fg,0 0% 93%));font:15px system-ui,sans-serif}'
  + 'html.tv-host.tv-wait>#tv-wait{display:flex}#tv-wait i{width:34px;height:34px;border-radius:50%;border:3px solid rgba(255,255,255,.18);border-top-color:#fff;animation:tvspin .8s linear infinite}'
  + '#tv-wait p{margin:0;max-width:420px;text-align:center;line-height:1.4}#tv-wait p[hidden],#tv-wait span[hidden]{display:none}#tv-wait button{all:unset;cursor:pointer;padding:9px 16px;margin:0 6px;border-radius:999px;background:rgba(255,255,255,.12)}'
  + '@keyframes tvspin{to{transform:rotate(1turn)}}'
  // the feedback toolbar plugin is an ordinary layer of our page: above the player and Shorts screens (2147482000) and the corner player (2147482500)
  + 'body#tv-body .fb-ov{z-index:2147483050!important}body#tv-body :is(.fb-bar,.fb-note,.fb-pin,.fb-toast){z-index:2147483100!important}';

/** localStorage for this world: TurboViewer's own keys, kept by the extension (chrome.storage.local, key `tvls`), read once before the page starts. */
async function ownStorage(): Promise<void> {
  const local = api.storage?.local;
  const map = new Map<string, string>();
  if (local) {
    // the first time: the keys the extension page kept in its own localStorage (look, plugins, toolbar) are copied over by ls.html, a page of ours
    const first = await local.get(['tvls', 'tvlsMigrated']).catch(() => ({} as Record<string, unknown>));
    if (!first.tvlsMigrated) await new Promise<void>((done) => {
      const f = document.createElement('iframe');
      f.src = api.runtime.getURL('ls.html'); f.style.cssText = 'display:none';
      const t = setTimeout(() => { f.remove(); done(); }, 1500);
      addEventListener('message', function on(e) { if (e.source === f.contentWindow && e.data === 'tvls-ok') { clearTimeout(t); removeEventListener('message', on); f.remove(); done(); } });
      document.documentElement.appendChild(f);
    });
    const got = await local.get('tvls').catch(() => ({} as Record<string, unknown>));
    const kept = got.tvls as Record<string, unknown> | undefined;
    if (kept && typeof kept === 'object') for (const [k, v] of Object.entries(kept)) if (typeof v === 'string') map.set(k, v);
  }
  if (embed) map.set('turboviewer.appearance', embedAppearance(map.get('turboviewer.appearance') ?? null, embed)); // a preview: the note's look, and nothing it sets is kept
  let timer = 0;
  const save = () => {
    if (embed) return; clearTimeout(timer); timer = window.setTimeout(() => { void local?.set({ tvls: Object.fromEntries(map) }).catch(() => { /* full */ }); }, 300); };
  const store = {
    get length() { return map.size; },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(String(k)) ?? null,
    setItem: (k: string, v: string) => { map.set(String(k), String(v)); save(); },
    removeItem: (k: string) => { if (map.delete(String(k))) save(); },
    clear: () => { map.clear(); save(); },
  };
  try { Object.defineProperty(window, 'localStorage', { value: store, configurable: true }); } catch (e) { console.warn('[TurboViewer] own storage', e); }
}

function start(): void {
  if (w.__tvHostStarted) return;
  w.__tvHostStarted = true;
  const d = document, root = d.documentElement, t0 = Date.now();
  const style = d.createElement('style'); style.id = 'tv-host-css'; style.textContent = HOST_CSS;
  root.appendChild(style); // no <head> yet at document start; a child of <html> stays

  let mode: 'app' | 'wait' | 'off' = 'off', lastPath = '', lastShort = '', appTab = tabFor(location.pathname, location.search) ?? '', waitSince = 0, miniOn = false;
  const stages: string[] = [];
  let probe: Record<string, unknown>[] = [];
  const word = (v: string) => v.replace(/[^\w .>-]/g, ' ').slice(0, 60);
  const toApp = (m: unknown): void => { for (const f of w.__tvFromHost ?? []) { try { f(m); } catch (e) { console.warn('[TurboViewer]', e); } } };
  w.__tvToApp = toApp;
  w.__tvStartTab = appTab || 'home';

  // ---- TurboViewer's body, beside YouTube's --------------------------------------------------------------------------------------------------------
  const body = d.createElement('body'); body.id = 'tv-body';
  w.__tvBody = body;
  const realById = Document.prototype.getElementById;
  const place = (): boolean => {
    const yt = d.body; // still YouTube's: the getter below is installed after this
    if (!yt || body.isConnected) return body.isConnected;
    root.appendChild(body);
    try {
      Object.defineProperty(d, 'body', { get: () => body, configurable: true });
      Object.defineProperty(d, 'getElementById', { value: (id: string) => body.querySelector<HTMLElement>('#' + CSS.escape(String(id))) ?? realById.call(d, id), configurable: true });
    } catch (e) { console.warn('[TurboViewer] body', e); }
    return true;
  };
  const bodyReady = new Promise<void>((done) => {
    if (place()) { done(); return; }
    const mo = new MutationObserver(() => { if (place()) { mo.disconnect(); done(); } });
    mo.observe(root, { childList: true });
  });

  // TurboViewer's style sheet (the engine's base, motion and the stats page), read from the extension and limited to our body
  void fetch(api.runtime.getURL('stats.css')).then((r) => r.text()).then((css) => {
    const s = d.createElement('style'); s.id = 'tv-stats-css'; s.textContent = scopeDocCss(css);
    // (16 Dec) after <head>, in <html> itself: YouTube adds its own sheets to <head> as it runs, and their resets (h2 margins…) came after ours and won (owner: the headings lost their padding)
    // and before the look's own sheets when they are already there (ui-mirror.ts puts them in <html> too): the look has to come last to win
    root.insertBefore(s, [...root.children].find((e) => e.tagName === 'STYLE' && e.id.endsWith('-css-doc')) ?? null);
  }).catch((e: unknown) => { stages.push('no css'); console.warn('[TurboViewer] css', e); });

  // ---- the loading screen for a video or a Short ---------------------------------------------------------------------------------------------------
  let waitEl: HTMLElement | null = null, waitNoteTimer = 0;
  const waitScreen = (show: boolean): void => {
    if (!waitEl) {
      waitEl = d.createElement('div'); waitEl.id = 'tv-wait';
      const spin = d.createElement('i'), msg = d.createElement('p'), row = d.createElement('span');
      msg.textContent = 'TurboViewer’s player is taking longer than it should.'; msg.hidden = true; row.hidden = true;
      const again = d.createElement('button'); again.type = 'button'; again.textContent = 'Reload';
      again.addEventListener('click', () => location.reload());
      const yt = d.createElement('button'); yt.type = 'button'; yt.textContent = 'Show YouTube’s page';
      yt.addEventListener('click', () => { stages.push('yt chosen'); setMode('off'); });
      row.append(again, yt); waitEl.append(spin, msg, row);
      root.appendChild(waitEl);
    }
    clearTimeout(waitNoteTimer);
    const [, msg, row] = [...waitEl.children] as HTMLElement[];
    msg.hidden = true; row.hidden = true;
    if (show) waitNoteTimer = window.setTimeout(() => { msg.hidden = false; row.hidden = false; stages.push('slow'); report('slow'); }, 12_000);
  };

  // ---- modes -------------------------------------------------------------------------------------------------------------------------------------
  const screenUp = () => root.classList.contains('tv-desk-watch') || root.classList.contains('tv-desk-shorts') || root.classList.contains('tv-desk-mini');
  const hostOn = (): void => { root.classList.toggle('tv-host', mode !== 'off' || screenUp()); };
  // (user, 27 Dec and 1 Jan) A page of YouTube's own shows as YouTube made it: while our page is down, every sheet of ours and of the themes is
  // switched off (their rules are not all kept to our body: italic titles, capitals in text boxes, rounded thumbnails). By `media`, which stays
  // when a sheet's text is written again; a value of our own, so a sheet someone else keeps off ('not all', ui-mirror.ts) is not switched back on.
  const YIELDED = 'not all and (min-width:1px)';
  const yieldSheets = (): void => {
    const up = root.classList.contains('tv-host');
    for (const s of root.querySelectorAll<HTMLStyleElement>(':scope>style,:scope>head>style')) {
      if (s === style || !/^(tv-|turbothemes-)/.test(s.id)) continue;
      if (!up) { if (!s.media) s.media = YIELDED; } else if (s.media === YIELDED) s.removeAttribute('media');
    }
  };
  const sheetWatch = new MutationObserver(yieldSheets);
  sheetWatch.observe(root, { childList: true, attributes: true, attributeFilter: ['class'] });
  const watchHead = (): boolean => { if (!d.head) return false; sheetWatch.observe(d.head, { childList: true }); yieldSheets(); return true; };
  if (!watchHead()) { const early = new MutationObserver(() => { if (watchHead()) early.disconnect(); }); early.observe(root, { childList: true }); }
  // the background drops the pictures and logging nobody sees while TurboViewer is up (session rules for this tab)
  let coverSent: boolean | null = null, coverTries = 0;
  const reportCover = (): void => {
    const on = root.classList.contains('tv-host');
    if (on === coverSent) return; coverSent = on;
    // a message the background was not listening for yet is sent again: without this the blocking stayed off for the whole page
    const again = () => { coverSent = null; if (coverTries++ < 20) setTimeout(reportCover, 100); };
    try { Promise.resolve(api.runtime.sendMessage?.({ type: 'cover', on })).then((r) => { if ((r as { ok?: boolean } | undefined)?.ok) coverTries = 0; else again(); }, again); } catch { again(); }
  };
  new MutationObserver(() => { hostOn(); reportCover(); }).observe(root, { attributes: true, attributeFilter: ['class'] });

  const setMode = (m: typeof mode): void => {
    if (m === mode || (miniOn && m !== 'app')) return; // the corner player keeps TurboViewer's page up until it is expanded or closed
    const was = mode; mode = m;
    root.classList.toggle('tv-app', m === 'app');
    root.classList.toggle('tv-wait', m === 'wait');
    hostOn();
    waitScreen(m === 'wait');
    if (m === 'app' && was !== 'app') {
      if (was === 'off' && !miniOn) for (const v of d.querySelectorAll('video')) { try { if (!v.paused) v.pause(); } catch { /* ignore */ } }
      toApp({ tvShown: 1 });
    }
    if (m === 'wait') waitSince = Date.now();
  };
  const tellTab = (tab: string): void => { if (tab && tab !== appTab) { appTab = tab; toApp({ tvTab: tab }); } };

  w.__tvMiniApp = (on: boolean, keep?: boolean): void => {
    miniOn = on;
    if (on) { appTab = 'home'; toApp({ tvTab: 'home' }); setMode('app'); } // always: the page may be on a tab host.ts never heard of (Plugins) else if (!keep) setMode('off');
  };
  const apply = (): void => {
    const path = location.pathname, tab = tabFor(path, location.search);
    if (miniOn && /^\/watch/.test(path)) { lastPath = path; return; }
    if (tab) {
      if (path !== lastPath) tellTab(tab); // YouTube's own Back or its logo came to one of our addresses: our page follows
      setMode('app');
    } else if (/^\/(watch|shorts(\/|$))/.test(path) && w.__tvDeskWanted !== false && !w.__tvDeskReady && (mode !== 'off' || path !== lastPath)) {
      if (mode !== 'wait' && !(mode === 'off' && path === lastPath)) setMode('wait');
    } else setMode('off'); // a video or a Short with our screen up (desktop-own.ts keeps tv-host on), or a YouTube page that is not ours yet
    if (/^\/shorts\/[\w-]{6,20}$/.test(path)) lastShort = path;
    lastPath = path;
  };

  // ---- what our page asks of YouTube's (it used to be postMessage from a frame; now a call in the same world) -------------------------------------
  const act = (detail: Record<string, unknown>) => d.dispatchEvent(new CustomEvent('tv-act', { detail: JSON.stringify(detail) }));
  w.__tvHost = (m: Record<string, unknown>): void => {
    if (!m || typeof m !== 'object') return;
    if (m.tvKey === 'i' && miniOn) { w.__tvDeskMiniExpand?.(); return; }
    if (typeof m.tvNav === 'string' && /^[a-z]{2,12}$/.test(m.tvNav)) { // our page moved to another tab: the address follows, so a refresh opens it again
      appTab = m.tvNav;
      if (mode === 'app' && !miniOn) { try { history.replaceState(history.state, '', m.tvNav === 'home' ? '/' : m.tvNav === 'you' ? '/feed/you' : `/feed/you?tvtab=${m.tvNav}`); lastPath = location.pathname; } catch { /* keep the address */ } }
      return;
    }
    if (goPath(m.tvGo)) { // a card, a link or the Shorts tab: YouTube's page moves underneath with its own navigation, ours stays
      // a bare /shorts has no page of its own YouTube can move to without loading a new document (owner: Shorts from the corner player reloaded the page and the
      // video was gone): the last Short seen, else the first Short on YouTube's Home
      const p = m.tvGo === '/shorts' ? (lastShort || firstShort() || '/shorts') : m.tvGo || '/';
      if (miniOn) { w.__tvDeskMiniExpand?.(); if (/^\/watch/.test(p)) { w.__tvDeskLoading?.(p); goTo(p); return; } }
      if (/^\/(watch|shorts)/.test(p) && w.__tvDeskWanted !== false) { w.__tvDeskReady = false; setMode('wait'); } else if (!tabFor(p.split('?')[0], '')) setMode('off');
      w.__tvDeskLoading?.(p);
      goTo(p);
      return;
    }
    const a = m.tvAct as { a?: unknown; id?: unknown; n?: unknown; token?: unknown; q?: unknown } | undefined;
    if (a) {
      const ok = cleanAct(a); if (ok) act(ok);
      return;
    }
    if (typeof m.tvQueue === 'string' && /^\/watch\?v=[\w-]{6,20}$/.test(m.tvQueue)) {
      const q = w.__tvQueue ??= [];
      if (!q.includes(m.tvQueue)) q.push(m.tvQueue); if (q.length > 50) q.shift();
      toApp({ tvQueued: q.length });
      return;
    }
    if (m.tvHomeAsk) { toApp({ tvHome: home }); return; }
    if (m.tvHomeMore) { d.dispatchEvent(new CustomEvent('tv-home-more')); return; }
    if (Array.isArray(m.tvProbe)) { probe = m.tvProbe.filter((x) => x && typeof x === 'object').slice(0, 24) as Record<string, unknown>[]; return; }
    if (typeof m.tv === 'string') { w.__tvAppStage = m.tv.slice(0, 200); stages.push(word(m.tv).slice(0, 20)); }
  };

  // YouTube's own Home suggestions, read in its page world (main-desk.ts) from the signed-in page: TurboViewer's Home shows them
  let home = '', homeCards = -1, homeRn = '';
  function firstShort(): string {
    try { const c = (JSON.parse(home || '{}') as { cards?: { id?: unknown; kind?: unknown }[] }).cards?.find((x) => x?.kind === 'short' && typeof x.id === 'string' && /^[\w-]{6,20}$/.test(x.id)); return c ? '/shorts/' + String(c.id) : ''; } catch { return ''; }
  }
  d.addEventListener('tv-home', (e) => {
    const j = String((e as CustomEvent).detail || '');
    if (!j || j.length > 2_000_000 || j === home) return;
    home = j;
    try { const o = JSON.parse(j) as { cards?: unknown[]; rn?: unknown[] }; homeCards = Array.isArray(o.cards) ? o.cards.length : 0; homeRn = Array.isArray(o.rn) ? o.rn.filter((x) => typeof x === 'string').slice(0, 3).join(' ') : ''; } catch { /* ignore */ }
    toApp({ tvHome: j });
  });
  d.addEventListener('tv-act-done', (e) => {
    try {
      toApp({ tvActDone: cleanDone(String((e as CustomEvent).detail || '{}')) });
    } catch { /* ignore */ }
  });

  // ---- what this page saw, kept by the background for the next diagnostics report -----------------------------------------------------------------
  function report(when: string): void {
    try {
      const r = body.getBoundingClientRect();
      const info = String(w.__tvDeskInfo?.() ?? '').split('|');
      const own = { e: 'host', when, ms: Date.now() - t0, mode, stage: word(w.__tvAppStage ?? 'not started'), stages: word(stages.join(' > ')), navs: word(navLog.slice(-8).join(', ')), w: Math.round(r.width), h: Math.round(r.height), body: body.isConnected ? body.childElementCount : -1, iw: innerWidth, ih: innerHeight, desk: String(w.__tvDeskWanted), ready: String(w.__tvDeskReady), content: w.__tvContent ? Math.round(w.__tvContent) : -1, look: w.__tvLookAt ? Math.round(w.__tvLookAt) : -1, desk2: word(info[0] ?? 'no screens script'), watchScreen: word(info[1] ?? ''), shortsScreen: word(info[2] ?? ''), waited: mode === 'wait' ? Date.now() - waitSince : 0, homeCards, homeRn: word(homeRn), videos: d.querySelectorAll('video').length, path: location.pathname === '/' ? 'home' : location.pathname.split('/')[1]?.slice(0, 12) || 'other' };
      Promise.resolve(api.runtime.sendMessage?.({ type: 'frame-probe', probe: [own, ...probe].slice(0, 30) })).catch(() => { /* background asleep */ });
    } catch { /* never break the page for a measurement */ }
  }
  setTimeout(() => report('6s'), 6_000); setTimeout(() => report('20s'), 20_000);

  /** TurboViewer could not start on this page: say why, on our own page, and let the person choose (no silent switch to another page). */
  function failed(why: string): void {
    report('app failed');
    if (d.getElementById('tv-fail')) return;
    const box = d.createElement('div'); box.id = 'tv-fail';
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483200;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:#0f0f0f;color:#eee;font:15px system-ui,sans-serif;text-align:center;padding:24px';
    const h = d.createElement('p'); h.textContent = 'TurboViewer could not start on this page.'; h.style.cssText = 'margin:0;font-size:18px';
    const p = d.createElement('p'); p.textContent = why.slice(0, 300); p.style.cssText = 'margin:0;max-width:640px;opacity:.75;font:13px ui-monospace,monospace;word-break:break-word';
    const row = d.createElement('div');
    const btn = (label: string, f: () => void) => { const b = d.createElement('button'); b.type = 'button'; b.textContent = label; b.style.cssText = 'all:unset;cursor:pointer;padding:9px 16px;margin:0 6px;border-radius:999px;background:rgba(255,255,255,.14)'; b.addEventListener('click', f); row.appendChild(b); };
    btn('Reload', () => location.reload());
    btn('Open it as an extension page', () => location.assign(api.runtime.getURL(`stats.html?tab=${encodeURIComponent(appTab || 'home')}&direct=1`)));
    btn('Show YouTube’s page', () => { box.remove(); location.assign(location.pathname + (location.search ? location.search + '&' : '?') + 'tv=off'); });
    box.append(h, p, row);
    root.appendChild(box);
  }

  // ---- start TurboViewer's page ----------------------------------------------------------------------------------------------------------------------
  void Promise.all([ownStorage(), bodyReady]).then(() => {
    stages.push('body');
    return import(/* the extension's own module */ api.runtime.getURL('app.js'));
  }).catch((e: unknown) => {
    const why = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    stages.push('app failed ' + word(why).slice(0, 40)); console.error('[TurboViewer] app', e);
    failed(why);
  });

  // the page never started (nothing heard from it 10 s after it was shown): say so on the page. It used to open the extension page in this tab, which
  // hid the failure (owner, 2026-12-15: "it's no longer using youtube.com it used the extension page and clicking videos linked out to a new tab")
  let shownAt = 0;
  const noStart = setInterval(() => {
    if (w.__tvAppStage) { clearInterval(noStart); return; }
    if (mode !== 'app' || d.visibilityState !== 'visible') return;
    if (!shownAt) shownAt = Date.now();
    if (Date.now() - shownAt > 10_000) { clearInterval(noStart); stages.push('no start'); failed('the page did not start'); }
  }, 500);

  apply();
  setInterval(apply, 200);
  d.addEventListener('yt-navigate-finish', apply, true);
  window.addEventListener('popstate', () => setTimeout(apply, 0));
}

// desk.js (the new viewer, before this in the manifest) sets __tvNew when it has this tab: then only embedded players are ours here
if ((embed || (!tvOff && window.top === window && !(globalThis as unknown as { __tvNew?: boolean }).__tvNew)) && location.hostname === 'www.youtube.com') start();
