/**
 * TurboViewer on youtube.com (extension). Round 18 (owner: "load in instantly and push the youtube background page down"; "I don't want the page to
 * refresh ... when I click on a video"):
 *  - YouTube's page is never stopped or replaced any more. At document start this lays TurboViewer's page (stats.html in a frame) over the whole window
 *    and hides YouTube's page under it, so TurboViewer shows as soon as the browser paints anything, while YouTube keeps loading underneath.
 *  - The frame stays for the life of the tab. Home and You (/, /feed/you) show it; a video or a Short hides it and shows TurboViewer's player screens
 *    (desktop-own.ts) over YouTube's player; other YouTube pages (search, a channel) show YouTube's own page until those are ours.
 *  - Opening a video from TurboViewer moves YouTube's page underneath with YouTube's own navigation (yt-nav.ts), so neither our page nor YouTube's
 *    document is loaded again; going back to Home shows the same frame at once.
 *  - `?tv=off` keeps YouTube's own pages in this tab. If TurboViewer's page has not started 4 s after it was first shown, the tab opens it on its own
 *    (stats.html?direct=1): the only automatic switch left (owner, round 17).
 */
import { goPath, tabFor } from './takeover-paths.ts';
import { goTo, navLog } from './yt-nav.ts';

type Rt = { runtime: { getURL: (p: string) => string; sendMessage?: (m: unknown) => unknown } };
const api = ((globalThis as unknown as { browser?: Rt }).browser ?? (globalThis as unknown as { chrome: Rt }).chrome);
const w = window as unknown as { __tvDeskWanted?: boolean; __tvDeskReady?: boolean; __tvTakeover?: boolean; __tvContent?: number; __tvLookAt?: number; __tvDeskInfo?: () => string; __tvQueue?: string[]; __tvMiniApp?: (on: boolean, keep?: boolean) => void; __tvDeskMiniExpand?: () => void };

const CSS = 'html.tv-cover{background:#0f0f0f!important;overflow:hidden!important}html.tv-cover>body{visibility:hidden!important}'
  + 'html>iframe#tv-app{position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483600;display:none;background:transparent}'
  + 'html.tv-cover.tv-app>iframe#tv-app{display:block}'
  + 'html.tv-lift:not(.tv-app)>iframe#tv-app{display:block;z-index:2147483647;clip-path:var(--tv-lift)}'
  // (2026-12-14, owner: the corner player was invisible, only its buttons showed) YouTube's player sits inside YouTube's own stacking layers, so no z-index
  // lifts it over this frame: the frame gets a hole where the corner player is (desktop-own.ts sets --tvp-*)
  + 'html.tv-desk-mini>iframe#tv-app{clip-path:polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,var(--tvp-l,0px) var(--tvp-t,0px),calc(var(--tvp-l,0px) + var(--tvp-w,0px)) var(--tvp-t,0px),calc(var(--tvp-l,0px) + var(--tvp-w,0px)) calc(var(--tvp-t,0px) + var(--tvp-h,0px)),var(--tvp-l,0px) calc(var(--tvp-t,0px) + var(--tvp-h,0px)),var(--tvp-l,0px) var(--tvp-t,0px))}'
  // while a video or a Short opens: TurboViewer's own loading screen, never YouTube's page (owner, round 20: "crashes and redirects to youtube.com")
  + 'html>#tv-wait{position:fixed;inset:0;z-index:2147483500;display:none;align-items:center;justify-content:center;flex-direction:column;gap:14px;background:#0f0f0f;color:#eee;font:15px system-ui,sans-serif;visibility:visible}'
  + 'html.tv-cover.tv-wait>#tv-wait{display:flex}#tv-wait i{width:34px;height:34px;border-radius:50%;border:3px solid rgba(255,255,255,.18);border-top-color:#fff;animation:tvspin .8s linear infinite}'
  + '#tv-wait p{margin:0;max-width:420px;text-align:center;line-height:1.4}#tv-wait p[hidden],#tv-wait span[hidden],#tv-wait button[hidden]{display:none}#tv-wait small{opacity:.75;max-width:460px;text-align:center}#tv-wait button{all:unset;cursor:pointer;padding:9px 16px;margin:0 6px;border-radius:999px;background:rgba(255,255,255,.12)}'
  + '@keyframes tvspin{to{transform:rotate(1turn)}}';

function start(): void {
  if (w.__tvTakeover) return;
  w.__tvTakeover = true;
  const d = document, root = d.documentElement;
  const style = d.createElement('style'); style.id = 'tv-takeover-css'; style.textContent = CSS;
  root.appendChild(style); // at document start there is no <head> yet; a child of <html> is kept when the parser makes head and body

  let lastShort = '';
  let frame: HTMLIFrameElement | null = null, stage = 'not started', frameTab = '', mode: 'app' | 'wait' | 'off' = 'off', waitSince = 0, lastPath = '';
  const t0 = Date.now(), stages: string[] = []; let frameProbe: Record<string, unknown>[] = [];
  const word = (v: string) => v.replace(/[^\w .>-]/g, ' ').slice(0, 60);

  const ensureFrame = (tab: string): HTMLIFrameElement => {
    if (frame) return frame;
    frame = d.createElement('iframe');
    frame.id = 'tv-app';
    frame.allow = 'autoplay; clipboard-write; fullscreen'; // autoplay: the muted previews on Home's cards (an embed inside this frame) need it passed down
    frame.src = api.runtime.getURL(`stats.html?tab=${encodeURIComponent(tab)}&framed=1`);
    frameTab = tab;
    root.appendChild(frame);
    return frame;
  };

  // TurboViewer's loading screen for a video or a Short; after a while it offers a reload or YouTube's own page, by the person's choice only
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
    if (show) {
      ensureFrame(frameTab || 'home');
      waitNoteTimer = window.setTimeout(() => {
        msg.hidden = false; row.hidden = false; stages.push('slow'); report('slow');
      }, 12_000);
    }
  };

  // (2026-12-15) tell the background while our screens cover the page, so it drops the pictures and logging nobody sees (session rules for this tab)
  let coverSent: boolean | null = null;
  const reportCover = (): void => {
    const on = mode !== 'off' || root.classList.contains('tv-desk-watch') || root.classList.contains('tv-desk-shorts');
    if (on === coverSent) return; coverSent = on;
    try { Promise.resolve(api.runtime.sendMessage?.({ type: 'cover', on })).catch(() => { coverSent = null; }); } catch { coverSent = null; }
  };
  new MutationObserver(reportCover).observe(root, { attributes: true, attributeFilter: ['class'] });

  let miniOn = false;
  const setMode = (m: typeof mode): void => {
    if (m === mode || (miniOn && m !== 'app')) return; // (round 23) the corner player keeps TurboViewer's page up until it is expanded or closed
    const was = mode; mode = m;
    root.classList.toggle('tv-cover', m !== 'off');
    root.classList.toggle('tv-app', m === 'app');
    root.classList.toggle('tv-wait', m === 'wait');
    waitScreen(m === 'wait');
    if (m === 'app') {
      // TurboViewer's Home or You over a video that was playing: it stops (owner: leaving a video stops it)
      if (was === 'off' && !miniOn) for (const v of d.querySelectorAll('video')) { try { if (!v.paused) v.pause(); } catch { /* ignore */ } }
      try { frame?.focus(); } catch { /* ignore */ }
      // back from a video or a Short: TurboViewer's page comes in the way the app's screens do (owner, round 19: no pop-in on desktop)
      if (was !== 'app' && frame) { try { frame.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' }); frame.contentWindow?.postMessage({ tvShown: 1 }, '*'); } catch { /* ignore */ } }
    }
    if (m === 'wait') waitSince = Date.now();
  };

  // (round 23) the corner player on a computer (desktop-own.ts): the video page stays underneath, TurboViewer's Home comes over it
  w.__tvMiniApp = (on: boolean, keep?: boolean): void => {
    miniOn = on;
    if (on) { const f = ensureFrame('home'); if (frameTab !== 'home' && stage !== 'not started') { frameTab = 'home'; f.contentWindow?.postMessage({ tvTab: 'home' }, '*'); } setMode('app'); }
    else if (!keep) setMode('off');
  };
  const apply = (): void => {
    const path = location.pathname, tab = tabFor(path, location.search);
    if (miniOn && /^\/watch/.test(path)) { lastPath = path; return; }
    if (tab) {
      ensureFrame(tab);
      // YouTube's own navigation (Back, its logo) came to another of our addresses: the page inside follows
      if (path !== lastPath && tab !== frameTab && stage !== 'not started') { frameTab = tab; frame!.contentWindow?.postMessage({ tvTab: tab }, '*'); }
      setMode('app');
    } else if (/^\/(watch|shorts(\/|$))/.test(path) && w.__tvDeskWanted !== false && !w.__tvDeskReady && (mode !== 'off' || path !== lastPath)) {
      // a video or a Short with TurboViewer's player: YouTube's page stays covered until our player screen is ready. It is never shown on its own any more
      // (round 20): after a while the loading screen offers a reload or YouTube's page, and the person picks.
      if (mode !== 'wait' && !(mode === 'off' && path === lastPath)) setMode('wait');
    } else setMode('off');
    if (/^\/shorts\/[\w-]{6,20}$/.test(path)) lastShort = path;
    lastPath = path;
  };

  window.addEventListener('message', (e) => {
    if (!frame || e.source !== frame.contentWindow) return;
    const m = e.data as { tv?: unknown; tvNav?: unknown; tvGo?: unknown; tvProbe?: unknown } | null;
    if (!m || typeof m !== 'object') return;
    if ((m as { tvKey?: unknown }).tvKey === 'i' && miniOn) { w.__tvDeskMiniExpand?.(); return; }
    if (typeof m.tvNav === 'string' && /^[a-z]{2,12}$/.test(m.tvNav)) { // the page inside moved to another tab: the address follows, so a refresh opens the same tab
      frameTab = m.tvNav;
      if (mode === 'app' && !miniOn) { try { history.replaceState(history.state, '', m.tvNav === 'home' ? '/' : m.tvNav === 'you' ? '/feed/you' : `/feed/you?tvtab=${m.tvNav}`); lastPath = location.pathname; } catch { /* keep the address */ } }
      return;
    }
    if (goPath(m.tvGo)) { // a card, a link or the Shorts tab: YouTube's page moves underneath, ours stays
      // the Shorts tab: back to the Short last shown in this tab, if any (YouTube's own move needs a Short's id; a bare /shorts loads a new page)
      const p = m.tvGo === '/shorts' && lastShort ? lastShort : m.tvGo || '/';
      // from the corner player: its screen is already up, so a video opens full in it at once (no loading screen)
      if (miniOn) { w.__tvDeskMiniExpand?.(); if (/^\/watch/.test(p)) { (w as { __tvDeskLoading?: (p: string) => void }).__tvDeskLoading?.(p); goTo(p); return; } }
      if (/^\/(watch|shorts)/.test(p) && w.__tvDeskWanted !== false) { w.__tvDeskReady = false; setMode('wait'); } else if (!tabFor(p.split('?')[0], '')) setMode('off');
      (w as { __tvDeskLoading?: (p: string) => void }).__tvDeskLoading?.(p);
      goTo(p);
      return;
    }
    // a card's menu (Home): "Save to Watch later" is YouTube's own call, made in YouTube's page world (main-desk.ts); the answer goes back to the frame
    const act = (m as { tvAct?: { a?: unknown; id?: unknown; n?: unknown; token?: unknown } }).tvAct;
    if (act && (act.a === 'wl' || act.a === 'dislike') && typeof act.id === 'string' && /^[\w-]{6,20}$/.test(act.id)) {
      d.dispatchEvent(new CustomEvent('tv-act', { detail: JSON.stringify({ a: act.a, id: act.id, n: Number(act.n) || 0 }) }));
      return;
    }
    const q = (act as { q?: unknown } | null)?.q;
    if (act && act.a === 'search' && typeof q === 'string' && q.trim() && q.length <= 200) { d.dispatchEvent(new CustomEvent('tv-act', { detail: JSON.stringify({ a: 'search', q, n: Number(act.n) || 0 }) })); return; }
    if (act && act.a === 'notes') { d.dispatchEvent(new CustomEvent('tv-act', { detail: JSON.stringify({ a: 'notes', n: Number(act.n) || 0 }) })); return; }
    if (act && act.a === 'list' && typeof act.id === 'string' && /^[\w-]{2,64}$/.test(act.id)) {
      d.dispatchEvent(new CustomEvent('tv-act', { detail: JSON.stringify({ a: 'list', id: act.id, n: Number(act.n) || 0 }) }));
      return;
    }
    if (act && act.a === 'fb' && typeof act.token === 'string' && /^[A-Za-z0-9_\-=%+/]{20,2000}$/.test(act.token)) {
      d.dispatchEvent(new CustomEvent('tv-act', { detail: JSON.stringify({ a: 'fb', token: act.token, n: Number(act.n) || 0 }) }));
      return;
    }
    // "Add to queue": TurboViewer's own queue for this tab; desktop-own.ts plays the next one when a video ends
    const qp = (m as { tvQueue?: unknown }).tvQueue;
    if (typeof qp === 'string' && /^\/watch\?v=[\w-]{6,20}$/.test(qp)) {
      const q = w.__tvQueue ??= [];
      if (!q.includes(qp)) q.push(qp); if (q.length > 50) q.shift();
      frame.contentWindow?.postMessage({ tvQueued: q.length }, '*');
      return;
    }
    if ((m as { tvHomeAsk?: unknown }).tvHomeAsk) { frame.contentWindow?.postMessage({ tvHome: home }, '*'); return; } // '' = none seen yet
    const lift = (m as { tvLift?: unknown }).tvLift;
    if (typeof lift === 'string') {
      if (/^(M-?\d{1,5} -?\d{1,5}h\d{1,5}v\d{1,5}h-\d{1,5}z){1,40}$/.test(lift)) { root.style.setProperty('--tv-lift', `path('${lift}')`); root.classList.add('tv-lift'); }
      else { root.classList.remove('tv-lift'); root.style.removeProperty('--tv-lift'); }
      return;
    }
    if ((m as { tvHomeMore?: unknown }).tvHomeMore) { d.dispatchEvent(new CustomEvent('tv-home-more')); return; }
    if (Array.isArray(m.tvProbe)) { frameProbe = m.tvProbe.filter((x) => x && typeof x === 'object').slice(0, 24) as Record<string, unknown>[]; return; }
    if (typeof m.tv === 'string') { stage = m.tv.slice(0, 200); stages.push(word(stage).slice(0, 20)); }
  });

  // YouTube's own Home suggestions, read in its page world (main-desk.ts) from the signed-in page under ours (round 22): TurboViewer's Home shows them
  let home = '', homeCards = -1, homeRn = '';
  d.addEventListener('tv-home', (e) => {
    const j = String((e as CustomEvent).detail || '');
    if (!j || j.length > 2_000_000 || j === home) return;
    home = j;
    try { const o = JSON.parse(j) as { cards?: unknown[]; rn?: unknown[] }; homeCards = Array.isArray(o.cards) ? o.cards.length : 0; homeRn = Array.isArray(o.rn) ? o.rn.filter((x) => typeof x === 'string').slice(0, 3).join(' ') : ''; } catch { /* ignore */ }
    frame?.contentWindow?.postMessage({ tvHome: j }, '*');
  });

  d.addEventListener('tv-act-done', (e) => {
    try {
      const r = JSON.parse(String((e as CustomEvent).detail || '{}')) as { n?: number; ok?: boolean; why?: string; cards?: unknown; title?: unknown; notes?: unknown };
      // a playlist's cards (round 23) go to the frame as they are; the page inside cleans them like Home's
      frame?.contentWindow?.postMessage({ tvActDone: { n: Number(r.n) || 0, ok: !!r.ok, why: String(r.why ?? '').slice(0, 40), ...(Array.isArray(r.cards) ? { cards: r.cards, title: String(r.title ?? '').slice(0, 120) } : {}), ...(Array.isArray(r.notes) ? { notes: r.notes.slice(0, 60) } : {}) } }, '*');
    } catch { /* ignore */ }
  });

  // what this page and the frame saw, kept by the background for the next diagnostics report
  function report(when: string): void {
    try {
      const r = frame?.getBoundingClientRect(), cs = frame ? getComputedStyle(frame) : null;
      const info = String(w.__tvDeskInfo?.() ?? '').split('|');
      const own = { e: 'takeover', when, ms: Date.now() - t0, mode, stage: word(stage), stages: word(stages.join(' > ')), navs: word(navLog.slice(-8).join(', ')), w: Math.round(r?.width ?? 0), h: Math.round(r?.height ?? 0), display: cs?.display ?? 'none', iw: innerWidth, ih: innerHeight, desk: String(w.__tvDeskWanted), ready: String(w.__tvDeskReady), content: w.__tvContent ? Math.round(w.__tvContent) : -1, look: w.__tvLookAt ? Math.round(w.__tvLookAt) : -1, desk2: word(info[0] ?? 'no screens script'), watchScreen: word(info[1] ?? ''), shortsScreen: word(info[2] ?? ''), waited: mode === 'wait' ? Date.now() - waitSince : 0, homeCards, homeRn: word(homeRn), path: location.pathname === '/' ? 'home' : location.pathname.split('/')[1]?.slice(0, 12) || 'other' };
      Promise.resolve(api.runtime.sendMessage?.({ type: 'frame-probe', probe: [own, ...frameProbe].slice(0, 30) })).catch(() => { /* background asleep: the next one */ });
    } catch { /* never break the page for a measurement */ }
  }
  setTimeout(() => report('6s'), 6_000); setTimeout(() => report('20s'), 20_000);

  // the page inside never started (seen once in Brave: a frame laid out but never drawn): open it in this tab on its own
  let shownAt = 0;
  setInterval(() => {
    if (mode !== 'app' || d.visibilityState !== 'visible') return;
    if (!shownAt) shownAt = Date.now();
    if (stage === 'not started' && Date.now() - shownAt > 4000) { stages.push('no start'); location.replace(api.runtime.getURL(`stats.html?tab=${encodeURIComponent(frameTab || 'home')}&direct=1`)); }
  }, 500);

  apply();
  setInterval(apply, 200);
  d.addEventListener('yt-navigate-finish', apply, true);
  window.addEventListener('popstate', () => setTimeout(apply, 0));
  // a video page opened directly: the frame is made a little after the page is up, so Home is there at once later
  window.addEventListener('load', () => setTimeout(() => { if (!frame && !/^\/shorts\//.test(location.pathname)) ensureFrame('home'); }, 2000));
}

const off = new URLSearchParams(location.search).get('tv') === 'off';
if (!off && window.top === window && location.hostname === 'www.youtube.com') start();
