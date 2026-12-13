/**
 * TurboViewer's own player controls (round 15, opt-in "TurboViewer's player controls (preview)").
 *
 * YouTube still plays the video (sign-in, streams, ads and captions stay its job: its data is signed and cannot be played by anyone else).
 * What the person touches is ours: a controls bar written as web code and coloured by the engine theme (look.theme), laid over YouTube's own
 * player, whose chrome is hidden. It talks to the page's real `<video>` and to the player's own API (quality, captions), nothing else.
 * Watch pages only; Shorts have their own screen (shorts-page.ts).
 */
import type { Look } from '../core/look.ts';
import { QUALITIES, pickQuality } from '../core/look.ts';
import { activeVideo } from './active-video.ts';

/** 3725 -> "1:02:05", 65 -> "1:05" (NaN and Infinity, which a live stream reports, show "0:00" / "live"). */
export function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}
export const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
/** The next speed in the cycle (anything unknown goes to 1). */
export const nextSpeed = (cur: number): number => { const i = SPEEDS.indexOf(cur); return i < 0 ? 1 : SPEEDS[(i + 1) % SPEEDS.length]!; };

/** YouTube's own controls, made invisible (not removed: the layout, captions and its click handling stay as they are). */
export const OWN_PLAYER_CSS = 'html.tv-own-player .ytp-chrome-bottom,html.tv-own-player .ytp-chrome-top,html.tv-own-player .ytp-gradient-bottom,html.tv-own-player .ytp-gradient-top,html.tv-own-player .ytp-large-play-button,html.tv-own-player .ytp-pause-overlay,html.tv-own-player .ytp-ce-element,html.tv-own-player .player-controls-content,html.tv-own-player .player-controls-background,html.tv-own-player .ytp-endscreen-content,html.tv-own-player .ytp-unmute,html.tv-own-player .ytp-unmute-inner,html.tv-own-player .ytp-unmute-animated,html.tv-own-player .ytp-muted-autoplay-overlay,html.tv-own-player ytm-unmute-button-renderer,html.tv-own-player ytm-mobile-topbar-renderer,html.tv-own-player ytm-mobile-top-bar-renderer,html.tv-own-player ytm-header-bar,html.tv-own-player header.mobile-topbar-header,html.tv-own-player .mobile-topbar-header,html.tv-own-player #header-bar,html.tv-own-player .html5-video-player>:not(.html5-video-container):not(.ytp-caption-window-container):not(video){opacity:0!important;pointer-events:none!important}html.tv-own-player ytm-engagement-panel,html.tv-own-player #ytm-engagement-panel-container,html.tv-own-player bottom-sheet-container,html.tv-own-player .bottom-sheet-overlay,html.tv-own-player ytm-bottom-sheet-renderer,html.tv-own-player .engagement-panel-section-list-background,html.tv-own-player ytm-watch-flexy-companion{display:none!important}';

type Api = HTMLElement & { getAvailableQualityLevels?: () => string[]; getPlaybackQuality?: () => string; setPlaybackQualityRange?: (a: string, b?: string) => void; setPlaybackQuality?: (q: string) => void; toggleSubtitles?: () => void; isSubtitlesOn?: () => boolean };

const CSS = `:host{all:initial;position:fixed;left:0;top:0;width:100vw;height:56vw;z-index:2147483647;font:13px/1.2 system-ui,sans-serif;color:var(--fg);-webkit-tap-highlight-color:transparent;touch-action:manipulation}
.hit{position:absolute;inset:0;touch-action:none}
.mini{display:none}
:host(.mini) .bar{display:none}
:host(.mini) .mini{display:flex}
.mini{position:absolute;inset:0;align-items:center;justify-content:space-between;padding:0 6px;background:linear-gradient(to right,rgba(0,0,0,.55),transparent 45%,transparent 70%,rgba(0,0,0,.55));pointer-events:none}
.mini button{pointer-events:auto;min-width:48px;height:48px}
.bar{position:absolute;left:0;right:0;bottom:0;padding:28px 10px 8px;background:linear-gradient(to top,rgba(0,0,0,.72),transparent);display:flex;flex-direction:column;gap:2px;transition:opacity .18s;opacity:1}
:host(.idle) .bar{opacity:0;pointer-events:none}
.row{display:flex;align-items:center;gap:4px}.row.grow{flex:1}
button{all:unset;box-sizing:border-box;min-width:40px;height:40px;display:grid;place-items:center;border-radius:var(--r);cursor:pointer;color:var(--fg);font-weight:600;padding:0 6px}
button:active{background:rgba(255,255,255,.18)}button.on{color:var(--accent)}
button svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.time{min-width:0;white-space:nowrap;opacity:.9;font-variant-numeric:tabular-nums;padding:0 4px}
input[type=range]{-webkit-appearance:none;appearance:none;flex:1;min-width:0;height:24px;background:transparent;margin:0;cursor:pointer;touch-action:none}
input[type=range]::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:linear-gradient(to right,var(--accent) var(--p,0%),rgba(255,255,255,.35) var(--p,0%))}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:14px;margin-top:-5px;border-radius:50%;background:var(--accent)}
input[type=range]::-moz-range-track{height:4px;border-radius:2px;background:rgba(255,255,255,.35)}input[type=range]::-moz-range-progress{height:4px;background:var(--accent)}
input[type=range]::-moz-range-thumb{width:14px;height:14px;border:0;border-radius:50%;background:var(--accent)}`;
const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z" fill="currentColor"/></svg>', pause: '<svg viewBox="0 0 24 24"><path d="M7 4v16M17 4v16" stroke-width="3"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5"/></svg>', fwd: '<svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-3-6.7M21 4v5h-5"/></svg>',
  vol: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7"/></svg>', mute: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6"/></svg>',
  cc: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3"/></svg>', close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>', full: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
};

interface Skin { host: HTMLElement; root: ShadowRoot; box: HTMLElement; video: HTMLVideoElement; tick: () => void; stop: () => void }
let skin: Skin | null = null;
let timer = 0;
let cssEl: HTMLStyleElement | null = null;

const onWatch = (doc: Document) => /^\/watch/.test(doc.defaultView?.location.pathname ?? '');

function build(doc: Document, video: HTMLVideoElement, box: HTMLElement, look: Look): Skin {
  const host = doc.createElement('tv-player-skin'), root = host.attachShadow({ mode: 'open' });
  const t = look.theme;
  host.style.cssText = `--fg:${t?.fg ?? '#fff'};--accent:${t?.accent ?? '#ff4fb8'};--r:${t ? Math.min(t.ctlR, 20) : 8}px`;
  root.innerHTML = `<style>${CSS}</style><div class="hit"></div><div class="mini"><button id="mpp" aria-label="Play or pause"></button><button id="mx" aria-label="Close">${ICON.close}</button></div><div class="bar"><div class="row"><span class="time" id="cur">0:00</span><input type="range" id="seek" min="0" max="1000" value="0" aria-label="Seek"><span class="time" id="dur">0:00</span></div><div class="row"><button id="pp" aria-label="Play or pause"></button><button id="b10" aria-label="Back 10 seconds">${ICON.back}</button><button id="f10" aria-label="Forward 10 seconds">${ICON.fwd}</button><button id="mute" aria-label="Mute"></button><span class="row grow"></span><button id="spd" aria-label="Speed"></button><button id="q" aria-label="Quality"></button><button id="cc" aria-label="Captions">${ICON.cc}</button><button id="fs" aria-label="Full screen">${ICON.full}</button></div></div>`;
  const $ = <T extends HTMLElement>(id: string) => root.getElementById(id) as unknown as T;
  const api = () => (doc.querySelector('#movie_player, .html5-video-player') as Api | null);
  let hideAt = 0, dragging = false;
  const wake = () => { host.classList.remove('idle'); hideAt = Date.now() + 3200; };
  const stopEv = (e: Event) => e.stopPropagation(); // YouTube's own handlers (its tap-to-show-controls) must not also react
  for (const ev of ['click', 'dblclick', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'contextmenu']) host.addEventListener(ev, stopEv);
  host.addEventListener('pointermove', wake); host.addEventListener('pointerdown', wake);
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  $('seek').addEventListener('input', () => { dragging = true; wake(); const d = video.duration; if (Number.isFinite(d)) { video.currentTime = (Number($<HTMLInputElement>('seek').value) / 1000) * d; } });
  $('seek').addEventListener('change', () => { dragging = false; });
  root.querySelector('.hit')!.addEventListener('click', () => {
    if (coarse) { host.classList.contains('idle') ? wake() : host.classList.add('idle'); return; } // a tap shows or hides the bar; the mouse plays and pauses
    video.paused ? void video.play() : video.pause();
  });
  // swipe down on the video: the app shrinks it into the themed corner player (the app's `mini` call); in the corner, a tap brings it back
  const bridge = (doc.defaultView as (Window & { TVBridge?: { mini?: (c: string) => void } }) | null)?.TVBridge;
  const inMini = () => doc.documentElement.classList.contains('tv-mini');
  let sx = 0, sy = 0, st = 0, swiped = false;
  const hit = root.querySelector('.hit')!;
  let began = false;
  hit.addEventListener('pointerdown', (e) => { const pe = e as PointerEvent; sx = pe.clientX; sy = pe.clientY; st = Date.now(); swiped = false; began = true; });
  const finish = (e: Event) => { // the finger usually ends over the bar, not over the video layer: listen on the whole skin
    if (!began) return; began = false;
    const pe = e as PointerEvent, dx = pe.clientX - sx, dy = pe.clientY - sy;
    if (!inMini() && dy > 70 && Math.abs(dx) < dy * 0.7 && Date.now() - st < 900) { swiped = true; bridge?.mini?.('down'); }
  };
  root.addEventListener('pointerup', finish); root.addEventListener('pointercancel', () => { began = false; });
  hit.addEventListener('click', (e) => { if (swiped) { e.stopImmediatePropagation(); swiped = false; } else if (inMini()) { e.stopImmediatePropagation(); bridge?.mini?.('expand'); } }, true);
  $('mpp').addEventListener('click', () => { video.paused ? void video.play() : video.pause(); });
  $('mx').addEventListener('click', () => { bridge?.mini?.('close'); });
  $('pp').addEventListener('click', () => { wake(); video.paused ? void video.play() : video.pause(); });
  $('b10').addEventListener('click', () => { wake(); video.currentTime = Math.max(0, video.currentTime - 10); });
  $('f10').addEventListener('click', () => { wake(); video.currentTime = Math.min(Number.isFinite(video.duration) ? video.duration : Infinity, video.currentTime + 10); });
  $('mute').addEventListener('click', () => { wake(); video.muted = !video.muted; });
  $('spd').addEventListener('click', () => { wake(); video.playbackRate = nextSpeed(video.playbackRate); });
  $('cc').addEventListener('click', () => { wake(); try { api()?.toggleSubtitles?.(); } catch { /* the player has no captions here */ } });
  $('q').addEventListener('click', () => {
    wake(); const a = api(); const offered = a?.getAvailableQualityLevels?.() ?? []; if (!offered.length) return;
    const order = ['auto', ...QUALITIES.map(([v]) => v).filter((v) => v !== 'auto' && offered.includes(v))];
    const cur = a?.getPlaybackQuality?.() ?? 'auto', want = order[(order.indexOf(cur) + 1) % order.length]!; // each tap goes one level down, then back to auto
    try { if (want === 'auto') a?.setPlaybackQualityRange?.('auto'); else { const q = pickQuality(want, offered) ?? want; a?.setPlaybackQualityRange?.(q, q); a?.setPlaybackQuality?.(q); } } catch { /* not ready */ }
  });
  $('fs').addEventListener('click', () => { wake(); const d = doc as Document & { webkitFullscreenElement?: Element }; if (d.fullscreenElement || d.webkitFullscreenElement) void doc.exitFullscreen?.(); else void (box.requestFullscreen?.() ?? undefined); });
  const label = (id: string) => QUALITIES.find(([v]) => v === id)?.[1] ?? 'Auto';
  const tick = () => {
    if (!video.isConnected) return;
    // the bar lives on the page root, laid over the video's own rectangle (inside YouTube's player it can be clipped or covered by the mobile page)
    const parent = (doc.fullscreenElement as HTMLElement | null) ?? doc.documentElement;
    if (host.parentElement !== parent) parent.appendChild(host);
    const r = video.getBoundingClientRect();
    host.style.left = `${r.left}px`; host.style.top = `${r.top}px`; host.style.width = `${r.width}px`; host.style.height = `${r.height}px`;
    host.classList.toggle('mini', inMini());
    $('mpp').innerHTML = video.paused ? ICON.play : ICON.pause;
    $('pp').innerHTML = video.paused ? ICON.play : ICON.pause;
    $('mute').innerHTML = video.muted || video.volume === 0 ? ICON.mute : ICON.vol;
    const d = video.duration, live = !Number.isFinite(d);
    $('cur').textContent = fmtTime(video.currentTime); $('dur').textContent = live ? 'live' : fmtTime(d);
    if (!dragging) { const v = live || !d ? 0 : (video.currentTime / d) * 1000; const sk = $<HTMLInputElement>('seek'); sk.value = String(Math.round(v)); sk.style.setProperty('--p', `${v / 10}%`); }
    $('spd').textContent = `${video.playbackRate}×`;
    const a = api(); $('q').textContent = a?.getPlaybackQuality ? label(a.getPlaybackQuality() || 'auto') : 'HD';
    $('cc').classList.toggle('on', !!a?.isSubtitlesOn?.());
    if (!video.paused && Date.now() > hideAt && !host.classList.contains('idle')) host.classList.add('idle');
    if (video.paused) hideAt = Date.now() + 3200;
  };
  doc.documentElement.appendChild(host); wake();
  return { host, root, box, video, tick, stop: () => host.remove() };
}

let curLook: Look | null = null;
/** One pass: skin on a watch page with a video, none anywhere else (YouTube navigates without reloading, so this keeps running while the setting is on). */
function pass(doc: Document): void {
  const look = curLook, root = doc.documentElement; if (!look || !root) return;
  const want = look.ownPlayer && onWatch(doc);
  root.classList.toggle('tv-own-player', want);
  if (!want) { if (skin) { skin.stop(); skin = null; } return; }
  const v = activeVideo(doc); if (!v) return;
  const box = (v.closest('#movie_player, .html5-video-player') as HTMLElement | null) ?? v.parentElement; if (!box) return;
  if (skin && skin.video === v && skin.host.isConnected && skin.box === box) { skin.tick(); return; }
  skin?.stop(); skin = build(doc, v, box, look); skin.tick();
  try { const r = v.getBoundingClientRect(), h = skin.host.getBoundingClientRect(); (doc.defaultView as (Window & { TVBridge?: { event?: (j: string) => void } }) | null)?.TVBridge?.event?.(JSON.stringify({ e: 'skin-mounted', vw: Math.round(r.width), vh: Math.round(r.height), hw: Math.round(h.width), hh: Math.round(h.height), parent: skin.host.parentElement?.tagName ?? '', box: box.id || box.className.split(' ')[0] || box.tagName })); } catch { /* diagnostics only */ }
}

/** Apply the look's player setting; call again whenever the look changes (cheap and idempotent). */
export function applyPlayerSkin(look: Look, doc: Document = document): void {
  curLook = look;
  if (!cssEl && (doc.head || doc.documentElement)) { cssEl = doc.createElement('style'); cssEl.id = 'tv-player-css'; cssEl.textContent = OWN_PLAYER_CSS; (doc.head || doc.documentElement).appendChild(cssEl); }
  if (skin) { skin.stop(); skin = null; } // rebuilt with the new colours
  pass(doc);
  if (look.ownPlayer && !timer) timer = setInterval(() => pass(doc), 500) as unknown as number;
  if (!look.ownPlayer && timer) { clearInterval(timer); timer = 0; }
}
