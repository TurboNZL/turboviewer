/**
 * TurboViewer's own video player screen (Android app), the same way as the Shorts screen: a page of its own (watch-ui.html) in a see-through WebView the app
 * lays over the YouTube view's video, so the controls are drawn by the engine in the chosen theme and UI style. YouTube still plays the video (its page is
 * kept, with its own controls hidden: watch-page.ts, which hands this page the state and runs its commands). In the corner player (mode 'mini') the same
 * page shrinks to play/pause and close, and a tap brings the video back.
 */
import { start } from 'turbothemes';

interface Native { cmd?: (json: string) => void; ready?: () => void; appearance?: () => string }
const native = () => (globalThis as unknown as { TVWatch?: Native }).TVWatch;
const cmd = (o: Record<string, unknown>) => { try { native()?.cmd?.(JSON.stringify(o)); } catch { /* the app is gone */ } };
const KEY = 'turboviewer.appearance';
const themes = start({ persist: true, picker: false, appearance: { theme: 'system', ui: 'liquid' }, storagePrefix: 'turboviewer', fonts: 'none', source: false, autoUpdate: false, lens: () => false });

export interface WatchState { on: boolean; id: string; t: number; d: number; paused: boolean; muted: boolean; rate: number; q: string; qs: string[]; cc: boolean; live: boolean; ended: boolean }
import { QUALITY_NAMES, nextQuality, nextRate, clock } from '../core/watch.ts';

const svg = (d: string, s = 24) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  play: '<polygon points="6 3 20 12 6 21 6 3" fill="currentColor"/>',
  pause: '<rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor"/><rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor"/>',
  back: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>', fwd: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/>',
  vol: '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="M16 9a5 5 0 0 1 0 6"/>',
  mute: '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><line x1="22" x2="16" y1="9" y2="15"/><line x1="16" x2="22" y1="9" y2="15"/>',
  cc: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 10.5a2 2 0 1 0 0 3"/><path d="M17 10.5a2 2 0 1 0 0 3"/>',
  full: '<path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/>', x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
};
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = $('stage'), ctl = $('ctl'), seek = $('seek'), fill = $('fill'), knob = $('knob'), badge = $('badge');
$('back').innerHTML = svg(I.back); $('fwd').innerHTML = svg(I.fwd); $('cc').innerHTML = svg(I.cc); $('full').innerHTML = svg(I.full); $('mx').innerHTML = svg(I.x);

let st: WatchState = { on: false, id: '', t: 0, d: 0, paused: true, muted: false, rate: 1, q: 'auto', qs: [], cc: false, live: false, ended: false };
let mode: 'full' | 'mini' = 'full', scrubbing = false, hideAt = 0, hidden = false;

function drawPos(p: number): void {
  const x = Math.max(0, Math.min(1, p)) * 100;
  fill.style.width = x + '%'; knob.style.left = x + '%'; seek.setAttribute('aria-valuenow', String(Math.round(x)));
}
function setHidden(h: boolean): void { hidden = h; stage.classList.toggle('tw-idle', h); }
const wake = () => { setHidden(false); hideAt = Date.now() + 3200; };
function render(): void {
  $('pp').innerHTML = svg(st.paused ? I.play : I.pause); $('mpp').innerHTML = svg(st.paused ? I.play : I.pause);
  $('mute').innerHTML = svg(st.muted ? I.mute : I.vol);
  $('cur').textContent = clock(st.t); $('dur').textContent = st.live ? 'live' : clock(st.d);
  $('rate').textContent = `${st.rate}×`; $('qual').textContent = QUALITY_NAMES[st.q] ?? 'HD';
  $('cc').classList.toggle('tw-on', st.cc);
  if (!scrubbing) drawPos(st.d && !st.live ? st.t / st.d : 0);
  if (!st.paused && !hidden && Date.now() > hideAt && !scrubbing) setHidden(true);
  if (st.paused) hideAt = Date.now() + 3200;
}
function setMode(m: 'full' | 'mini'): void {
  mode = m; stage.classList.toggle('tw-mini-mode', m === 'mini'); $('mini').hidden = m !== 'mini'; ctl.hidden = m === 'mini';
  if (m === 'full') wake();
}
const w = window as unknown as { __tvWatchState?: (j: string) => void; __tvWatchMode?: (m: string) => void; __tvTheme?: () => void };
w.__tvWatchState = (json) => { try { st = JSON.parse(json) as WatchState; } catch { return; } render(); };
w.__tvWatchMode = (m) => setMode(m === 'mini' ? 'mini' : 'full');

// ---- gestures on the video: tap shows or hides the controls, double tap on a side skips 10 s, swipe down shrinks to the corner player ----
let down: { x: number; y: number; t: number; id: number } | null = null, lastTap = 0, lastSide = 0;
const flash = (icon: string) => { badge.innerHTML = svg(icon, 30); badge.classList.add('tw-show'); setTimeout(() => badge.classList.remove('tw-show'), 380); };
stage.addEventListener('pointerdown', (e) => { if ((e.target as HTMLElement).closest('button, #seek')) return; down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }; });
stage.addEventListener('pointerup', (e) => {
  if (!down || e.pointerId !== down.id) return;
  const dx = e.clientX - down.x, dy = e.clientY - down.y, ms = performance.now() - down.t; down = null;
  if (mode === 'mini') { if (Math.abs(dx) < 20 && Math.abs(dy) < 20 && !(e.target as HTMLElement).closest('button')) cmd({ a: 'expand' }); return; }
  if (dy > 60 && Math.abs(dx) < dy * 0.7 && ms < 900) { cmd({ a: 'mini' }); return; }
  if (Math.abs(dx) > 18 || Math.abs(dy) > 18) return;
  const now = performance.now(), side = e.clientX < innerWidth / 2 ? -1 : 1;
  if (now - lastTap < 280 && side === lastSide) { lastTap = 0; cmd({ a: 'by', d: side * 10 }); flash(side < 0 ? I.back : I.fwd); return; }
  lastTap = now; lastSide = side;
  hidden ? wake() : setHidden(true);
});
stage.addEventListener('pointercancel', () => { down = null; });

// ---- buttons ----
const press = (id: string, f: () => void) => $(id).addEventListener('click', () => { wake(); f(); });
press('pp', () => cmd({ a: 'toggle' })); press('mpp', () => cmd({ a: 'toggle' }));
press('back', () => cmd({ a: 'by', d: -10 })); press('fwd', () => cmd({ a: 'by', d: 10 }));
press('mute', () => cmd({ a: 'mute' })); press('rate', () => cmd({ a: 'rate', r: nextRate(st.rate) }));
press('qual', () => cmd({ a: 'quality', q: nextQuality(st.q, st.qs) })); press('cc', () => cmd({ a: 'cc' }));
press('full', () => cmd({ a: 'full' })); press('mx', () => cmd({ a: 'close' }));

// ---- the position bar ----
const posAt = (x: number) => { const r = seek.getBoundingClientRect(); return (x - r.left) / Math.max(r.width, 1); };
seek.addEventListener('pointerdown', (e) => { if (!st.d || st.live) return; scrubbing = true; seek.setPointerCapture(e.pointerId); drawPos(posAt(e.clientX)); wake(); });
seek.addEventListener('pointermove', (e) => { if (!scrubbing) return; const p = Math.max(0, Math.min(1, posAt(e.clientX))); drawPos(p); $('cur').textContent = clock(p * st.d); });
const endScrub = (e: PointerEvent) => { if (!scrubbing) return; scrubbing = false; const p = Math.max(0, Math.min(1, posAt(e.clientX))); st.t = p * st.d; cmd({ a: 'seek', t: Math.round(st.t * 10) / 10 }); };
seek.addEventListener('pointerup', endScrub); seek.addEventListener('pointercancel', endScrub);
setInterval(render, 500); // the controls hide by themselves

// ---- the engine look, as the Shorts screen does it ----
function stored(): { theme: string; ui: string } | null {
  for (const raw of [native()?.appearance?.(), localStorage.getItem(KEY)]) {
    try { const a = JSON.parse(raw || 'null') as { theme?: unknown; ui?: unknown } | null; if (a && typeof a.theme === 'string' && typeof a.ui === 'string') return { theme: a.theme, ui: a.ui }; } catch { /* try the next */ }
  }
  return null;
}
let applied = '';
w.__tvTheme = () => { const a = stored(); if (a && JSON.stringify(a) !== applied) { applied = JSON.stringify(a); themes.apply(a as never); } };
w.__tvTheme();
render(); wake();
requestAnimationFrame(() => native()?.ready?.());
