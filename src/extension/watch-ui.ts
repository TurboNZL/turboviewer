/**
 * TurboViewer's own video player screen (Android app), the same way as the Shorts screen: a page of its own (watch-ui.html) in a see-through WebView the app
 * lays over the YouTube view's video, so the controls are drawn by the engine in the chosen theme and UI style. YouTube still plays the video (its page is
 * kept, with its own controls hidden: watch-page.ts, which hands this page the state and runs its commands). In the corner player (mode 'mini') the same
 * page shrinks to play/pause and close, and a tap brings the video back.
 */
import { start } from 'turbothemes';
import { installDeskBridge, isDesk } from './desk-bridge.ts';
import { uiRoot } from './ui-root.ts';
// (2026-12-15) on a computer this screen is a shadow root in youtube.com's own document (app.ts), so its elements are found there, not in `document`
const ui = uiRoot('watch');
installDeskBridge('TVWatch');

interface Native { cmd?: (json: string) => void; ready?: () => void; appearance?: () => string; share?: (id: string) => void }
const native = () => (globalThis as unknown as { TVWatch?: Native }).TVWatch;
const cmd = (o: Record<string, unknown>) => { try { native()?.cmd?.(JSON.stringify(o)); } catch { /* the app is gone */ } };
const KEY = 'turboviewer.appearance';
// on a computer the engine runs once for TurboViewer's whole page (stats.ts); its look reaches this screen through the shadow root (app.ts)
const themes = ui.hosted ? null : start({ persist: true, picker: false, appearance: { theme: 'system', ui: 'liquid' }, storagePrefix: 'turboviewer', fonts: 'none', source: false, autoUpdate: false, lens: () => false });

export interface WatchState { on: boolean; id: string; t: number; d: number; paused: boolean; muted: boolean; vol?: number; rate: number; q: string; qs: string[]; cc: boolean; live: boolean; ended: boolean; rs?: number; sk?: boolean; ad?: boolean; old?: boolean; err?: string }
import { BUSY_TEXT, busyWith, type Busy, QUALITY_NAMES, nextQuality, nextRate, clock } from '../core/watch.ts';
import { cardPath, type FeedCard } from '../core/feed.ts';
import { safePicture } from '../core/comments.ts';
import { humanDate } from '../core/dates.ts';
import { deskSide, deskSideLeft, deskPlayer, DESK_GAP } from '../core/watch-layout.ts';

const svg = (d: string, s = 24) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  play: '<polygon points="6 3 20 12 6 21 6 3" fill="currentColor"/>',
  pause: '<rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor"/><rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor"/>',
  back: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>', fwd: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/>',
  vol: '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="M16 9a5 5 0 0 1 0 6"/>',
  mute: '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><line x1="22" x2="16" y1="9" y2="15"/><line x1="16" x2="22" y1="9" y2="15"/>',
  cc: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 10.5a2 2 0 1 0 0 3"/><path d="M17 10.5a2 2 0 1 0 0 3"/>',
  full: '<path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/>', unfull: '<path d="M9 4v5H4"/><path d="M15 4v5h5"/><path d="M9 20v-5H4"/><path d="M15 20v-5h5"/>', x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
};
const $ = <T extends HTMLElement>(id: string) => ui.byId<T>(id);
const stage = $('stage'), vid = $('vid'), ctl = $('ctl'), seek = $<HTMLInputElement>('seek'), badge = $('badge');
$('back').innerHTML = svg(I.back); $('nextv').innerHTML = svg('<path d="M5 4l10 8-10 8z"/><path d="M19 5v14"/>'); $('fwd').innerHTML = svg(I.fwd); $('cc').innerHTML = svg(I.cc); $('full').innerHTML = svg(I.full); $('mx').innerHTML = svg(I.x); $('sheetClose').innerHTML = svg(I.x, 22);

let st: WatchState = { on: false, id: '', t: 0, d: 0, paused: true, muted: false, rate: 1, q: 'auto', qs: [], cc: false, live: false, ended: false };
let hovering = false, modeSet = false, mode: 'full' | 'mini' | 'fs' = 'full', scrubbing = false, scrubAt = 0, hideAt = 0, hidden = false;

function drawPos(p: number): void {
  const x = Math.max(0, Math.min(1, p)) * 100;
  seek.value = String(Math.round(x * 10)); seek.style.setProperty('--p', x + '%');
}
function setHidden(h: boolean): void { hidden = h; stage.classList.toggle('tw-idle', h); }
/** A menu of the qualities this video offers (replaces cycling through them one tap at a time). */
function openQuality(): void {
  const old = ui.byId('qmenu'); if (old) { old.remove(); return; }
  const names = ['auto', ...st.qs.filter((q) => q !== 'auto' && q !== 'unknown')];
  if (names.length < 2) { cmd({ a: 'quality', q: nextQuality(st.q, st.qs) }); return; }
  const m = document.createElement('div'); m.id = 'qmenu'; m.className = 'card tw-qmenu'; m.setAttribute('role', 'menu');
  m.innerHTML = names.map((q) => `<button type="button" role="menuitemradio" class="btn${q === st.q || (q === 'auto' && st.q === 'auto') ? ' btn-accent' : ' btn-ghost'}" data-q="${q}" aria-checked="${q === st.q}">${q === 'auto' ? 'Auto' : (QUALITY_NAMES[q] ?? q)}</button>`).join('');
  m.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-q]'); if (b) { cmd({ a: 'quality', q: b.dataset.q }); m.remove(); } e.stopPropagation(); });
  vid.appendChild(m);
  setTimeout(() => document.addEventListener('click', () => m.remove(), { once: true }), 0);
}
/** (16 Dec, owner) speed as a menu like quality, not a cycle */
const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
function openRate(): void {
  const old = ui.byId('qmenu'); if (old) { old.remove(); return; }
  const m = document.createElement('div'); m.id = 'qmenu'; m.className = 'card tw-qmenu'; m.setAttribute('role', 'menu');
  m.innerHTML = RATES.map((r) => `<button type="button" role="menuitemradio" class="btn${r === st.rate ? ' btn-accent' : ' btn-ghost'}" data-r="${r}" aria-checked="${r === st.rate}">${r === 1 ? 'Normal' : r + '×'}</button>`).join('');
  m.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-r]'); if (b) { cmd({ a: 'rate', r: Number(b.dataset.r) }); m.remove(); } e.stopPropagation(); });
  vid.appendChild(m);
  setTimeout(() => document.addEventListener('click', () => m.remove(), { once: true }), 0);
}
/** "2026-03-01" / an ISO time from YouTube's data -> "1 Mar 2026" (TurboSuite date rule); anything else as it came. */
function dateText(s: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s.trim());
  return m ? humanDate(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime()) : s;
}
const wake = () => { setHidden(false); hideAt = Date.now() + (isDesk() ? 1800 : 3200); }; // (17 Dec, owner: the mouse stayed too long) shorter on a computer
// The state comes several times a second: a button is only written when what it shows changed, or the page restyles and repaints for nothing.
const drawn = new Map<string, string>();
function put(id: string, v: string, as: 'innerHTML' | 'textContent' = 'textContent'): void { if (drawn.get(id) !== v) { drawn.set(id, v); $(id)[as] = v; } }
function render(): void {
  const pp = svg(st.paused ? I.play : I.pause);
  put('pp', pp, 'innerHTML'); put('mpp', pp, 'innerHTML'); put('mute', svg(st.muted ? I.mute : I.vol), 'innerHTML');
  put('cur', clock(st.t)); put('dur', st.live ? 'live' : clock(st.d)); put('rate', `${st.rate}×`); put('qual', QUALITY_NAMES[st.q] ?? 'HD');
  $('cc').classList.toggle('tw-on', st.cc);
  // (2026-12-15, owner: the bar sometimes stopped following the time) a press on the bar whose release never reached it left `scrubbing` on for good
  if (scrubbing && Date.now() - scrubAt > 4000) scrubbing = false;
  if (!scrubbing) drawPos(st.d && !st.live ? st.t / st.d : 0);
  if (isDesk()) { // (round 23, owner) on a computer the controls show whenever the mouse is over the video, paused or playing, and a click never changes that
    // (17 Dec, owner) and they fade out after a moment with no mouse movement, full screen or not; moving the mouse brings them back
    const h = !st.paused && !scrubbing && mode !== 'mini' && !ui.byId('qmenu') && (!hovering || Date.now() > hideAt); if (h !== hidden) setHidden(h); return;
  }
  if (!st.paused && !hidden && Date.now() > hideAt && !scrubbing) setHidden(true);
  if (st.paused) hideAt = Date.now() + 3200;
}
function setMode(m: 'full' | 'mini' | 'fs'): void {
  const changed = m !== mode || !modeSet; modeSet = true; // the app sends the mode with every state update: only a real change may show the controls again (they never hid while playing)
  if (changed && dragging) { dragging = false; vid.style.transition = 'none'; vid.style.transform = ''; pageGives(0, 0); stage.classList.remove('tw-drag'); } // the app puts its view back itself
  if (changed && mode === 'fs' && m === 'full' && !isDesk()) try { $('scroll').animate([{ opacity: 0, transform: 'translateY(60px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.7,.3,1)' }); } catch { /* no animation */ }
  mode = m; stage.classList.toggle('tw-mini-mode', m === 'mini'); stage.classList.toggle('tw-fs-mode', m === 'fs'); $('full').innerHTML = svg(m === 'fs' ? I.unfull : I.full); ui.root.classList.toggle('tw-mini-doc', m === 'mini'); $('mini').hidden = m !== 'mini'; ctl.hidden = m === 'mini';
  if (m !== 'mini' && changed) wake();
  if (changed && isDesk()) place();
  placeMiniButtons();
}
// ---- the loading sign: the look's own spinner (Expressive's morphing shapes: the engine draws them on svg.animate-spin) around an icon of what is going on ----
const BUSY_ICON: Record<Exclude<Busy, ''>, string> = {
  open: '<path d="m22 8-6 4 6 4V8Z"/><rect width="14" height="12" x="2" y="6" rx="2"/>', load: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  seek: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>', buffer: '<path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4A2 2 0 0 0 7 17.8V22"/><path d="M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4A2 2 0 0 0 17 6.2V2"/>',
  ad: '<path d="m5 4 10 8-10 8V4Z"/><path d="M19 5v14"/>',
};
const busyEl = document.createElement('div'); busyEl.className = 'tw-busy'; busyEl.hidden = true; busyEl.setAttribute('role', 'status');
busyEl.innerHTML = '<span class="tw-ld"><svg class="animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.2-8.56"/></svg><i></i></span><span class="tw-busy-t"></span>';
vid.appendChild(busyEl);
let busy: Busy = '', busySince = 0;
function drawBusy(): void {
  const b = busyWith({ ...st, opening: stage.classList.contains('tw-loading') || !!st.old }), now = Date.now();
  if (b !== busy) { if (!busy || !b) busySince = now; busy = b; if (b) busyEl.querySelector('i')!.innerHTML = svg(BUSY_ICON[b], 20); }
  // a wait too short to notice shows nothing; the words come after a second, and say so when it takes long
  const ms = now - busySince, show = !!b && (b === 'open' || ms > 300);
  if (busyEl.hidden === show) { busyEl.hidden = !show; stage.classList.toggle('tw-busy-on', show); }
  if (!show || !b) return;
  const t = ms < 1000 ? '' : ms > 12_000 ? `${BUSY_TEXT[b]}. YouTube is slow to answer, still trying…` : BUSY_TEXT[b] + '…'; const words = st.err && !st.old && ms > 1000 ? `YouTube says: ${st.err}` : t, el = busyEl.lastElementChild as HTMLElement;
  if (el.textContent !== words) el.textContent = words;
}
setInterval(drawBusy, 200);
const w = window as unknown as { __tvWatchLoading?: (id: string) => void; __tvWatchState?: (j: string) => void; __tvWatchMode?: (m: string) => void; __tvTheme?: () => void };
w.__tvWatchState = (json) => {
  let n: WatchState & { top?: number; h?: number; left?: number; w?: number };
  try { n = JSON.parse(json) as WatchState & { top?: number; h?: number; left?: number; w?: number }; } catch { return; }
  if (loadingFor && n.id === loadingFor && !n.old) endLoading();
  stage.classList.toggle('tw-nostate', !n.on); // no video yet (or a moment without one): cover YouTube's page instead of letting it show
  st = n; drawBusy(); geo = n; place(n.top, n.h, n.left, n.w); render(); placeMiniButtons();
};
/** The corner player's two buttons sit on the corners of the PICTURE, not of the window: a letterboxed or shifted picture left them off its corners
 *  (owner, 2026-12-15: play/pause and close offset down and right). pic is the picture's box in YouTube's page, vw that page's width. */
let geo: { top?: number; left?: number; pic?: number[]; vw?: number } = {};
function placeMiniButtons(): void {
  const box = $('mini').style, p = geo.pic;
  if (mode !== 'mini' || !p || p.length !== 4 || !(p[2] > 20) || !(p[3] > 20)) { if (box.left) box.cssText = ''; return; }
  const desk = isDesk(), k = desk ? 1 : innerWidth / Math.max(1, geo.vw || innerWidth);
  const ox = desk ? (geo.left ?? 0) : 0, oy = desk ? (geo.top ?? 0) : 0;
  const l = Math.max(0, (p[0] - ox) * k), t = Math.max(0, (p[1] - oy) * k);
  const wd = Math.min(innerWidth - l, p[2] * k), ht = Math.min(innerHeight - t, p[3] * k);
  if (wd < 60 || ht < 40) { box.cssText = ''; return; }
  box.cssText = `left:${Math.round(l)}px;top:${Math.round(t)}px;width:${Math.round(wd)}px;height:${Math.round(ht)}px;right:auto;bottom:auto`;
}
// A video is being opened (from Home, or an up-next card): cover YouTube's own page, which shows through until the video's data arrives (owner: "youtube's page shines through").
let loadingFor = '', loadTimer = 0;
function endLoading(): void { loadingFor = ''; stage.classList.remove('tw-loading'); clearTimeout(loadTimer); }
function startLoading(id: string): void {
  loadingFor = id || 'x'; infoJson = ''; /* the same details sent again must draw again */ stage.classList.add('tw-loading'); clearTimeout(loadTimer); loadTimer = window.setTimeout(endLoading, 9000);
  info = { id: '', title: '', channel: '', channelId: '', avatar: '', views: '', likes: '', date: '', desc: '', liked: false, disliked: false, canLike: false }; renderInfo(); $("scroll").scrollTop = 0;
}
w.__tvWatchLoading = (id) => { if (id && id === info.id && info.title) return; startLoading(id); }; // (17 Dec, owner) opening the video already on screen kept a blank title: nothing new comes for it
/** The video region sits exactly where YouTube's page has the video (its position and height in CSS px; the strip under the top bar), our page below it. */
function place(top?: number, h?: number, left?: number, wd?: number): void {
  const desk = isDesk(); // on a computer the page's own player is wherever YouTube put it: this page's column follows that box
  // (16 Dec) until the page says where the player is, a computer uses the box desktop-own.ts gave YouTube's player (it used to fill the width from the top, taller than the window)
  // (17 Dec, owner: the video ran past the left edge of Up next, in full screen and out of it) on a computer the box is worked out here from the
  // window, the same numbers desktop-own.ts gives YouTube's hidden player, instead of trusting the size YouTube's own layout reports; full screen is the whole window
  if (desk && mode !== 'mini') {
    if (mode === 'fs') { top = 0; left = 0; wd = innerWidth; h = innerHeight; }
    else { const b = deskPlayer(innerWidth, innerHeight); top = b.t; left = b.l; wd = b.w; h = b.h; }
  } else if (desk && (top === undefined || !wd)) {
    const r = document.documentElement.style, n = (k: string) => parseFloat(r.getPropertyValue(k)) || 0;
    if (n('--tvp-w') > 100) { top = n('--tvp-t'); h = n('--tvp-h'); left = n('--tvp-l'); wd = n('--tvp-w'); }
  }
  const t = desk && top !== undefined ? Math.max(0, Math.round(top)) : 0;
  // (round 23) until the video has loaded YouTube's player box is not its final size (owner: the controls and the line under the video looked wrong until it loaded):
  // on a phone the 16:9 strip is used until the video has a length, and the box is never taller than most of the screen
  const ready = desk || st.d > 0 || st.live, std = Math.round((desk && wd ? wd : innerWidth) * 9 / 16);
  const hh = ready && h && h > 40 ? Math.min(Math.round(h), desk ? 1e5 : Math.round(innerHeight * 0.7)) : std;
  const root = stage.style; // on the stage itself: the stage's own --vt/--vh defaults would hide values set on the root (the app's player height never applied before this)
  if (desk && wd && wd > 100) {
    if (root.getPropertyValue('--vl') !== Math.round(left ?? 0) + 'px') root.setProperty('--vl', Math.round(left ?? 0) + 'px');
    if (root.getPropertyValue('--vw') !== Math.round(wd) + 'px') root.setProperty('--vw', Math.round(wd) + 'px');
  }
  if (root.getPropertyValue('--vt') !== t + 'px') root.setProperty('--vt', t + 'px');
  if (root.getPropertyValue('--vh') !== hh + 'px') root.setProperty('--vh', hh + 'px');
  // the description and comments sheets start where the video ends (owner: they did not line up with the bottom of the player); they sit outside the stage
  const bot = t + hh + 'px';
  for (const el of [ui.root, dsheet, sheet]) if (el.style.getPropertyValue('--vbot') !== bot) el.style.setProperty('--vbot', bot);
}
w.__tvWatchMode = (m) => setMode(m === 'mini' ? 'mini' : m === 'fs' ? 'fs' : 'full');

// ---- gestures on the video: tap shows or hides the controls, double tap on a side skips 10 s, swipe down shrinks to the corner player ----
let down: { x: number; y: number; t: number; id: number } | null = null, lastTap = 0, lastSide = 0;
const flash = (icon: string) => { badge.innerHTML = svg(icon, 30); badge.classList.add('tw-show'); setTimeout(() => badge.classList.remove('tw-show'), 380); };
// (24 Dec) on a phone the buttons cover much of the video: a swipe may start on one (not the sound button, whose own drag is the volume, nor the bar); a tap
// on it stays the button's
let fromBtn = false;
vid.addEventListener('pointerdown', (e) => {
  const b = (e.target as HTMLElement).closest('button, #seek'); if (b && (isDesk() || b.id === 'seek' || b.id === 'mute' || mode === 'mini' || b.closest('#qmenu'))) return;
  fromBtn = !!b; down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }; lastMv = { x: e.clientX, y: e.clientY };
  if (!b) try { vid.setPointerCapture(e.pointerId); } catch { /* ignore */ }
});
vid.addEventListener('click', (e) => { if (swiped) { swiped = false; e.stopPropagation(); e.preventDefault(); } }, true);
let swiped = false;
// (round 24) a swipe the browser takes over ends in pointercancel, not pointerup (owner: swiping up did not enter full screen): the last move decides
let lastMv = { x: 0, y: 0 };
vid.addEventListener('pointermove', (e) => { if (!down || e.pointerId !== down.id) return; lastMv = { x: e.clientX, y: e.clientY }; dragTo(e.clientX - down.x, e.clientY - down.y); });
// (24 Dec, owner: the swipe "doesn't follow your finger ... or play any animation when transitioning to fullscreen") on the phone the video moves with the
// finger: up, it grows and the page under it gives way; down, it shrinks towards the corner player, or out of full screen. The picture is YouTube's view
// under this page, so the app moves that view (TVNative.videoMove) by the same numbers as our own video box here.
let dragging = false;
const videoMove = (y: number, k: number, ms: number): void => {
  const top = mode === 'fs' ? 0 : parseFloat(stage.style.getPropertyValue('--vt')) || 0, h = mode === 'fs' ? innerHeight : parseFloat(stage.style.getPropertyValue('--vh')) || innerWidth * 9 / 16;
  vid.style.transition = ms ? `transform ${ms}ms cubic-bezier(.2,.7,.3,1), box-shadow ${ms}ms` : 'none';
  vid.style.transform = y || k !== 1 ? `translateY(${y}px) scale(${k})` : '';
  try { (window as unknown as { TVNative?: { videoMove?: (y: number, k: number, pivotY: number, ms: number) => void } }).TVNative?.videoMove?.(y, k, top + h / 2, ms); } catch { /* not the app */ }
};
const pageGives = (p: number, ms: number, y = Math.round(p * 90)): void => { // how far the page under the video has given way, 0 to 1
  const sc = $('scroll'); sc.style.transition = ms ? `transform ${ms}ms, opacity ${ms}ms` : 'none';
  sc.style.transform = p ? `translateY(${Math.round(y)}px)` : ''; sc.style.opacity = p ? String(1 - p) : '';
  stage.style.setProperty('--pull', String(p));
};
function dragEnd(ms = 0): void { if (!dragging) return; dragging = false; videoMove(0, 1, ms); pageGives(0, ms); setTimeout(() => { if (!dragging) stage.classList.remove('tw-drag'); }, ms); }
function dragTo(dx: number, dy: number): void {
  if (isDesk() || mode === 'mini') return;
  if (!dragging) { if (Math.abs(dy) < 12 || Math.abs(dx) > Math.abs(dy) || (mode === 'fs' && dy < 0)) return; dragging = true; stage.classList.add('tw-drag'); if (fromBtn && down) { swiped = true; setTimeout(() => { swiped = false; }, 1500); try { vid.setPointerCapture(down.id); } catch { /* ignore */ } } }
  if (mode === 'fs') { const d = Math.max(0, dy); videoMove(d, 1 - 0.25 * Math.min(1, d / innerHeight), 0); }
  else if (dy < 0) { const p = Math.min(1, -dy / 240); videoMove(0, 1 + 0.2 * p, 0); pageGives(p, 0); }
  else { videoMove(dy * 0.9, 1 - 0.3 * Math.min(1, dy / innerHeight), 0); pageGives(Math.min(0.8, dy / 300), 0, dy); }
}
/** Into full screen on the phone: the video goes to the middle of a black screen first, then the app turns it. */
function goFull(): void {
  if (isDesk() || mode !== 'full' || !(window as unknown as { TVNative?: { videoMove?: unknown } }).TVNative?.videoMove) { cmd({ a: 'full' }); return; }
  dragging = true; stage.classList.add('tw-drag'); void vid.offsetWidth;
  const top = parseFloat(stage.style.getPropertyValue('--vt')) || 0, h = parseFloat(stage.style.getPropertyValue('--vh')) || 0;
  videoMove((innerHeight - h) / 2 - top, 1, 220); pageGives(1, 200);
  setTimeout(() => cmd({ a: 'full' }), 220);
  setTimeout(() => { if (mode === 'full') dragEnd(200); }, 1200); // the app did not take it
}
/** What a finished swipe on the video does; false when it was not one. In full screen a swipe down only leaves full screen (owner, 23 Dec). */
function swipe(dx: number, dy: number): boolean {
  const far = Math.abs(dy) > 60 && Math.abs(dx) < Math.abs(dy) * 0.7;
  if (!far || (mode === 'fs' && dy < 0)) { const was = dragging; dragEnd(180); return was; }
  if (mode === 'fs') { cmd({ a: 'full' }); setTimeout(() => { if (mode === 'fs') dragEnd(180); }, 600); }
  else if (dy < 0) goFull();
  else { cmd({ a: 'mini' }); setTimeout(() => { if (mode !== 'mini') dragEnd(180); }, 600); }
  return true;
}
vid.addEventListener('pointercancel', (e) => {
  if (!down || e.pointerId !== down.id || mode === 'mini') { down = null; return; }
  const dx = lastMv.x - down.x, dy = lastMv.y - down.y; down = null;
  swipe(dx, dy);
});
vid.addEventListener('pointerup', (e) => {
  if (!down || e.pointerId !== down.id) return;
  const dx = e.clientX - down.x, dy = e.clientY - down.y, ms = performance.now() - down.t; down = null;
  if (mode === 'mini') { if (Math.abs(dx) < 20 && Math.abs(dy) < 20 && !(e.target as HTMLElement).closest('button')) cmd({ a: 'expand' }); return; }
  if ((ms < 900 || dragging) && swipe(dx, dy)) return;
  if (fromBtn) return;
  if (Math.abs(dx) > 18 || Math.abs(dy) > 18) return;
  // on a computer a click pauses or plays, like youtube.com, and leaves the controls as they are (round 23, owner)
  if (isDesk() && e.pointerType === 'mouse') { cmd({ a: 'toggle' }); flash(st.paused ? I.play : I.pause); return; }
  const now = performance.now(), side = e.clientX < innerWidth / 2 ? -1 : 1;
  if (now - lastTap < 280 && side === lastSide) { lastTap = 0; cmd({ a: 'by', d: side * 5 }); flash(side < 0 ? I.back : I.fwd); return; }
  lastTap = now; lastSide = side;
  hidden ? wake() : setHidden(true);
});
vid.addEventListener('pointercancel', () => { down = null; });
vid.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { hovering = true; render(); } });
vid.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { hovering = false; render(); } });
vid.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse' || !isDesk()) return; hovering = true; if (hidden || hideAt - Date.now() < 1500) { wake(); render(); } });
// the state only arrives when something changes: a timer makes sure the controls fade even when it does not
setInterval(() => { if (isDesk() && !hidden && !st.paused && Date.now() > hideAt) render(); }, 250);

// ---- buttons ----
const press = (id: string, f: () => void) => $(id).addEventListener('click', () => { wake(); f(); });
press('pp', () => cmd({ a: 'toggle' })); press('mpp', () => cmd({ a: 'toggle' }));
// (16 Dec, owner) 5 s skips and a next button (the first video of Up next)
press('back', () => cmd({ a: 'by', d: -5 })); press('fwd', () => cmd({ a: 'by', d: 5 }));
press('nextv', () => { const c = related.find((x) => x.id !== info.id && (x.kind === 'video' || x.kind === 'live')); if (!c) return; startLoading(c.id); cmd({ a: 'open', path: cardPath(c) }); });
// (16 Dec, owner: "take inspiration from turbomusic's volume: dragging on the button changes the volume, clicking just mutes") a drag left/right
// (or up/down) on the sound button sets the volume and shows it as a small level; a click with no drag mutes
{
  const mb = $('mute'); let from: { x: number; y: number; v: number; id: number } | null = null, moved = false, lastSent = 0;
  const lvl = document.createElement('span'); lvl.className = 'tw-vol'; lvl.hidden = true; mb.parentElement?.appendChild(lvl);
  mb.addEventListener('pointerdown', (e) => { from = { x: e.clientX, y: e.clientY, v: st.muted ? 0 : (st.vol ?? 1), id: e.pointerId }; moved = false; try { mb.setPointerCapture(e.pointerId); } catch { /* ignore */ } });
  mb.addEventListener('pointermove', (e) => {
    if (!from || e.pointerId !== from.id) return;
    const d = (e.clientX - from.x) - (e.clientY - from.y);
    if (!moved && Math.abs(d) < 6) return;
    moved = true; wake();
    const x = Math.max(0, Math.min(1, from.v + d / 160));
    lvl.hidden = false; lvl.style.left = (mb.offsetLeft + mb.offsetWidth / 2) + 'px'; lvl.style.setProperty('--v', String(x)); lvl.textContent = Math.round(x * 100) + '%';
    if (Date.now() - lastSent > 60) { lastSent = Date.now(); cmd({ a: 'vol', v: Math.round(x * 100) / 100 }); }
  });
  const end = (e: PointerEvent) => { if (!from || e.pointerId !== from.id) return; if (moved) { const x = Number(lvl.style.getPropertyValue('--v')); if (Number.isFinite(x)) cmd({ a: 'vol', v: x }); setTimeout(() => { lvl.hidden = true; }, 600); } from = null; };
  mb.addEventListener('pointerup', end); mb.addEventListener('pointercancel', end);
  mb.addEventListener('click', (e) => { if (moved) { e.stopImmediatePropagation(); moved = false; return; } wake(); cmd({ a: 'mute' }); });
} press('rate', () => openRate());
press('qual', () => openQuality()); press('cc', () => cmd({ a: 'cc' }));
press('full', () => { if (mode === 'fs') cmd({ a: 'full' }); else goFull(); }); press('mx', () => cmd({ a: 'close' }));

// ---- the position bar ----
seek.addEventListener('pointerdown', () => { if (!st.d || st.live) return; scrubbing = true; scrubAt = Date.now(); wake(); });
seek.addEventListener('input', () => { if (!st.d || st.live) return; scrubbing = true; scrubAt = Date.now(); const p = Number(seek.value) / 1000; seek.style.setProperty('--p', p * 100 + '%'); put('cur', clock(p * st.d)); wake(); });
const endScrub = () => { if (!scrubbing) return; scrubbing = false; const p = Number(seek.value) / 1000; st.t = p * st.d; cmd({ a: 'seek', t: Math.round(st.t * 10) / 10 }); };
seek.addEventListener('change', endScrub); seek.addEventListener('pointerup', endScrub); seek.addEventListener('pointercancel', endScrub);
// a mouse let go outside the bar sends its release to the window, not to the bar
window.addEventListener('pointerup', endScrub); window.addEventListener('pointercancel', endScrub); window.addEventListener('blur', endScrub);
setInterval(render, 500); // the controls hide by themselves


// ---- the page around the video: title, channel, actions, description, comments, up next ----
const I2 = {
  up: '<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
  down: '<path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>',
  pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>', share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/><line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/>',
};
export interface Info { id: string; title: string; channel: string; channelId: string; avatar: string; views: string; likes: string; date: string; desc: string; liked: boolean; disliked: boolean; canLike: boolean }
export interface CommentsMsg { id: string; items: { author: string; text: string; likes: string; when: string; avatar: string; replies: string; pinned?: boolean; hearted?: boolean; creator?: boolean; rt?: string; cid?: string; liked?: boolean; disliked?: boolean }[]; next: string; count: string; more: boolean; state: 'ok' | 'failed' | 'off'; rk?: string }
const esc = (x: string) => x.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const compact = (n: string): string => {
  if (!/^\d+$/.test(n)) return n;
  const v = Number(n), f = (x: number, u: string) => (x >= 100 ? Math.round(x) : Math.round(x * 10) / 10) + u;
  return v >= 1e9 ? f(v / 1e9, 'B') : v >= 1e6 ? f(v / 1e6, 'M') : v >= 1e3 ? f(v / 1e3, 'K') : String(v);
};
let info: Info = { id: '', title: '', channel: '', channelId: '', avatar: '', views: '', likes: '', date: '', desc: '', liked: false, disliked: false, canLike: false };
let flags = { thumbs: true, pics: true };
const acts = $('acts');
// (round 23, owner) a heart and no dislike, as on Shorts
acts.innerHTML = [['like', '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>', 'Like'], ['comments', I2.chat, 'Comments'], ['share', I2.share, 'Share']]
  .map(([a, icon, label]) => `<button class="btn tw-act" type="button" data-act="${a}" aria-label="${label}">${svg(icon!, 20)}<span data-count="${a}">${a === 'comments' ? label : ''}</span></button>`).join('');
const setText = (id: string, t: string) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };
function renderInfo(): void {
  setText('title', info.title);
  setText('meta', [info.views ? String(compact(info.views)).replace(/\s*views?$/i, '') + ' views' : '', dateText(info.date)].filter(Boolean).join(' · '));
  setText('channelName', info.channel);
  const img = $<HTMLImageElement>('avatar'), pic = flags.pics ? safePicture(info.avatar || ((window as unknown as { __tvAvatarFor?: (c: string) => string }).__tvAvatarFor?.(info.channelId) ?? '')) : '';
  if (pic && img.getAttribute('src') !== pic) img.src = pic;
  img.hidden = !pic; $('channel').hidden = !info.channel;
  const b = (a: string) => acts.querySelector<HTMLButtonElement>(`[data-act="${a}"]`)!;
  b('like').setAttribute('aria-pressed', String(info.liked));
  b('like').classList.toggle('btn-accent', info.liked);
  b('like').disabled = !info.canLike;
  const lc = acts.querySelector('[data-count="like"]')!; const t = compact(info.likes) || 'Like'; if (lc.textContent !== t) lc.textContent = t;
}
let infoJson = '';
w2().__tvWatchInfo = (json) => { if (json === infoJson) return; infoJson = json; let n: Info; try { n = JSON.parse(json) as Info; } catch { return; } if (n.id !== info.id) { if (!sheet.hidden) closeSheet(); if (!dsheet.hidden) closeD(); shownFor = ''; $('scroll').scrollTop = 0; } info = n; renderInfo(); renderRelated(); loadInline(); };
function w2() { return window as unknown as { __tvWatchInfo?: (j: string) => void; __tvWatchRelated?: (j: string) => void; __tvWatchComments?: (j: string) => void; __tvWatchFlags?: (j: string) => void }; }
w2().__tvWatchFlags = (json) => { try { const f = JSON.parse(json) as { thumbs?: boolean; pics?: boolean }; flags = { thumbs: f.thumbs !== false, pics: f.pics !== false }; renderInfo(); renderRelated(); } catch { /* keep */ } };
// the description: a slide-up sheet from tapping the title, like the comments (and like YouTube's own)
const dsheet = $('dsheet');
function openD(): void {
  if (!info.id) return;
  const stat = (n: string, l: string) => n ? `<div class="tw-stat card"><b>${esc(n)}</b><span>${l}</span></div>` : '';
  $('dBody').innerHTML = `<div class="tw-d-title">${esc(info.title)}</div>${info.channel ? `<div class="tw-d-chan"><span class="chip">${esc(info.channel)}</span></div>` : ''}<div class="tw-stats">${stat(compact(info.likes), 'Likes')}${stat(compact(info.views), 'Views')}${stat(dateText(info.date), 'Published')}</div>${info.desc ? `<div class="tw-d-text card">${esc(info.desc)}</div>` : '<div class="tw-note">No description.</div>'}`;
  dsheet.hidden = false; sheetScrim.hidden = wide; $('side').classList.toggle('tw-under', wide); /* (owner) Up next showed at the sheet's round corners */ dsheet.classList.remove('tw-closing'); $('dBody').scrollTop = 0;
}
function closeD(): void { dsheet.classList.add('tw-closing'); $('side').classList.remove('tw-under'); sheetScrim.hidden = true; setTimeout(() => { if (dsheet.classList.contains('tw-closing')) dsheet.hidden = true; }, 230); }
$('infoBtn').addEventListener('click', openD); $('dClose').addEventListener('click', closeD);
$('dClose').innerHTML = svg(I.x, 22);
let dY = -1; $('dHead').addEventListener('pointerdown', (e) => { dY = e.clientY; }); $('dHead').addEventListener('pointerup', (e) => { if (dY >= 0 && e.clientY - dY > 60) closeD(); dY = -1; });
acts.addEventListener('click', (e) => {
  const bt = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]'); if (!bt || bt.disabled) return;
  const a = bt.dataset.act!;
  if (a === 'comments') openSheet(); else if (a === 'share') { if (info.id) native()?.share?.(info.id); } else cmd({ a });
});
$('channel').addEventListener('click', () => { if (!isDesk() && /^UC[\w-]{20,24}$/.test(info.channelId)) cmd({ a: 'open', path: '/channel/' + info.channelId }); else cmd({ a: 'channel' }); }); // the app opens its own list of the channel's videos

// up next: the videos YouTube suggests, as our own cards
let related: FeedCard[] = [];
const rel = $('related');
const thumbOf = (c: FeedCard) => c.thumb || (c.kind === 'short' ? `https://i.ytimg.com/vi/${encodeURIComponent(c.id)}/oardefault.jpg` : `https://i.ytimg.com/vi/${encodeURIComponent(c.id)}/mqdefault.jpg`);
// (24 Dec, owner) Up next used to end with what the video's page came with: as its end comes near, the next part is asked for
const relMark = document.createElement('i'); relMark.className = 'tw-relend'; relMark.setAttribute('aria-hidden', 'true');
let relAsked = 0;
function moreRelated(): void { if (Date.now() - relAsked < 1500 || !info.id) return; relAsked = Date.now(); cmd({ a: 'upmore' }); }
const relEnd = typeof IntersectionObserver === 'function' ? new IntersectionObserver((es) => { if (mode !== 'mini' && es.some((x) => x.isIntersecting)) moreRelated(); }, { rootMargin: '900px' }) : null;
function renderRelated(): void {
  const list = related.filter((c) => c.id !== info.id);
  // (16 Dec, owner) the Shorts in Up next go in one row you scroll sideways after the third video, so the video cards keep their shape
  const shorts = list.filter((c) => c.kind === 'short'), vids = list.filter((c) => c.kind !== 'short');
  const one = (c: FeedCard) => {
    const sub = [c.channel, c.views ? String(compact(c.views)).replace(/\s*views?$/i, '') + ' views' : '', c.age].filter(Boolean).map(esc).join(' · ');
    const pic = flags.thumbs && /^https:\/\/i\d?\.ytimg\.com\//.test(thumbOf(c)) ? `<img src="${esc(thumbOf(c))}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '';
    const len = c.kind === 'live' ? 'live' : c.length;
    return `<button class="tw-card${c.kind === 'short' ? ' tw-short' : ''}" type="button" data-path="${esc(cardPath(c))}"><span class="tw-thumb">${pic}${len ? `<span class="chip tw-len">${esc(len)}</span>` : ''}</span><span class="tw-ct"><b>${esc(c.title || 'Untitled')}</b><span>${sub}</span></span></button>`;
  };
  const row = shorts.length ? `<div class="tw-srow-h">Shorts</div><div class="tw-srow">${shorts.map(one).join('')}</div>` : '';
  rel.innerHTML = vids.slice(0, 3).map(one).join('') + row + vids.slice(3).map(one).join('');
  if (list.length && relEnd) { rel.appendChild(relMark); relEnd.unobserve(relMark); relEnd.observe(relMark); }
  $('scroll').classList.toggle('tw-norel', !list.length); $('side').classList.toggle('tw-norel', !list.length);
}
// (16 Dec, owner) while a video plays, Home's "load more" takes these as suggestions (stats.ts): the same window on a computer and in the app's page
(window as unknown as { __tvUpNext?: () => FeedCard[] }).__tvUpNext = () => (info.id ? related.filter((c) => c.id !== info.id) : []);
(window as unknown as { __tvUpNextMore?: () => void }).__tvUpNextMore = moreRelated;
w2().__tvWatchRelated = (json) => { try { related = (JSON.parse(json) as { cards?: FeedCard[] }).cards ?? []; } catch { return; } renderRelated(); };
rel.addEventListener('click', (e) => { const c = (e.target as HTMLElement).closest<HTMLElement>('[data-path]'); if (!c?.dataset.path) return; if (c.dataset.path.startsWith('/watch')) startLoading(/[?&]v=([\w-]{6,20})/.exec(c.dataset.path)?.[1] ?? ''); cmd({ a: 'open', path: c.dataset.path }); });

// comments: a sheet, loaded from YouTube's own data endpoint by the page
const sheet = $('sheet'), sheetScrim = $('sheetScrim'), list = $('list');
let nextTok = '', loading = false, shownFor = '';
const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting) && nextTok && !loading) moreComments(); }, { root: null, rootMargin: '300px' }) : null;
function setCTitle(t: string): void { $('sheetTitle').textContent = t; $('cHead').textContent = t; }
function openSheet(): void {
  if (wide) { $('cwrap').scrollIntoView({ behavior: 'smooth', block: 'start' }); loadInline(); return; }
  sheet.hidden = false; sheetScrim.hidden = false; sheet.classList.remove('tw-closing');
  if (shownFor === info.id && list.children.length) return;
  shownFor = info.id; nextTok = ''; loading = true;
  setCTitle('Comments');
  list.innerHTML = '<div class="tw-skel"></div><div class="tw-skel"></div><div class="tw-skel"></div>';
  cmd({ a: 'comments' });
}
/** wide window: the comments sit in the column under the video and load by themselves once per video */
function loadInline(): void {
  if (!wide || !info.id || shownFor === info.id) return;
  shownFor = info.id; nextTok = ''; loading = true; setCTitle('Comments');
  list.innerHTML = '<div class="tw-skel"></div><div class="tw-skel"></div><div class="tw-skel"></div>';
  cmd({ a: 'comments' });
}
function moreComments(): void { loading = true; list.querySelector('.tw-more')?.remove(); list.insertAdjacentHTML('beforeend', '<div class="tw-skel tw-more"></div>'); cmd({ a: 'comments', token: nextTok }); }
function closeSheet(): void { sheet.classList.add('tw-closing'); sheetScrim.hidden = true; setTimeout(() => { if (sheet.classList.contains('tw-closing')) sheet.hidden = true; }, 230); }
sheetScrim.addEventListener('click', () => { if (!sheet.hidden) closeSheet(); if (!dsheet.hidden) closeD(); }); $('sheetClose').addEventListener('click', closeSheet);
let headY = -1;
$('sheetHead').addEventListener('pointerdown', (e) => { headY = e.clientY; });
$('sheetHead').addEventListener('pointerup', (e) => { if (headY >= 0 && e.clientY - headY > 60) closeSheet(); headY = -1; });
list.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('#retry')) { shownFor = ''; if (wide) loadInline(); else openSheet(); } });
// (round 23) replies open under their comment; each reply list keeps its own "more replies" token
const replyTok = new Map<string, string>(); let rkSeq = 0;
const I3 = { up: '<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>', down: '<path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>' };
// (24 Dec) like, dislike, reply and comment: YouTube's own buttons are pressed in its page (yt-comments.ts); here the press shows at once and is put right by the answer
let actN = 0; const acting = new Map<number, (r: { ok: boolean; why?: string; liked?: boolean; disliked?: boolean; likes?: string }) => void>();
const WHY: Record<string, string> = { signin: 'Sign in to YouTube first (Settings, General).', gone: 'YouTube’s page does not have this comment any more.', off: 'YouTube does not allow that here.', refused: 'YouTube did not take it. Try again.' };
function cnote(near: Element, text: string): void { near.querySelector(':scope > .tw-c-say')?.remove(); if (!text) return; const d = document.createElement('div'); d.className = 'tw-c-say'; d.setAttribute('role', 'status'); d.textContent = text; near.appendChild(d); setTimeout(() => d.remove(), 6000); }
function cact(o: { act: string; cid?: string; text?: string }, then: (r: { ok: boolean; why?: string; liked?: boolean; disliked?: boolean; likes?: string }) => void): void {
  const n = ++actN; acting.set(n, then); cmd({ a: 'cact', ...o, v: info.id, n });
  setTimeout(() => { if (acting.delete(n)) then({ ok: false, why: 'refused' }); }, 45_000);
}
function writeBox(into: HTMLElement, cid: string, words: string, before = false): void {
  const old = into.querySelector<HTMLElement>(':scope > .tw-c-write'); if (old) { if (cid) old.querySelector('textarea')!.focus(); return; } // the box for a new comment is only there: a list that comes in again must not put the cursor in it
  const f = document.createElement('form'); f.className = 'tw-c-write';
  f.innerHTML = `<textarea class="input" rows="1" maxlength="10000" placeholder="${words}" aria-label="${words}"></textarea><div class="tw-c-wb" hidden><button type="button" class="btn btn-ghost">Cancel</button><button type="submit" class="btn btn-accent">${cid ? 'Reply' : 'Comment'}</button></div>`;
  const t = f.querySelector('textarea')!, bs = f.querySelector<HTMLElement>('.tw-c-wb')!, go = f.querySelector<HTMLButtonElement>('[type=submit]')!;
  for (const k of ['keydown', 'keyup', 'keypress']) t.addEventListener(k, (e) => e.stopPropagation()); // typing must not reach the player's keys
  t.addEventListener('focus', () => { bs.hidden = false; }); t.addEventListener('input', () => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; });
  bs.querySelector('button')!.addEventListener('click', () => { if (cid) f.remove(); else { t.value = ''; bs.hidden = true; t.blur(); } });
  f.addEventListener('submit', (e) => {
    e.preventDefault(); const text = t.value.trim(); if (!text || go.disabled) return;
    go.disabled = true; go.textContent = 'Sending…';
    cact({ act: cid ? 'reply' : 'new', text, ...(cid ? { cid } : {}) }, (r) => {
      go.disabled = false; go.textContent = cid ? 'Reply' : 'Comment';
      if (!r.ok) { cnote(f, WHY[r.why ?? ''] ?? WHY.refused!); return; } // what was typed stays
      const mine = document.createElement('div'); mine.innerHTML = commentHtml({ author: 'You', text, likes: '', when: 'just now', avatar: '', replies: '' }, !!cid);
      if (cid) { f.replaceWith(mine.firstElementChild!); } else { t.value = ''; t.style.height = ''; bs.hidden = true; f.after(mine.firstElementChild!); }
    });
  });
  if (before) into.prepend(f); else into.appendChild(f);
  if (cid) t.focus();
}
list.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-cact]'), art = b?.closest<HTMLElement>('.tw-c[data-cid]'); if (!b || !art) return;
  const cid = art.dataset.cid!, body = art.querySelector<HTMLElement>('.tw-c-body')!, act = b.dataset.cact!;
  if (act === 'reply') { writeBox(body, cid, 'Add a reply'); return; }
  if (b.disabled) return;
  const pair = [...b.parentElement!.querySelectorAll<HTMLButtonElement>(':scope > [data-cact="like"], :scope > [data-cact="dislike"]')], was = pair.map((x) => x.getAttribute('aria-pressed')!);
  const set = (l: string, d: string) => { pair[0]!.setAttribute('aria-pressed', l); pair[1]!.setAttribute('aria-pressed', d); };
  const next = String(b.getAttribute('aria-pressed') !== 'true'); set(act === 'like' ? next : 'false', act === 'dislike' ? next : 'false');
  for (const x of pair) x.disabled = true;
  cact({ act, cid }, (r) => {
    for (const x of pair) x.disabled = false;
    if (!r.ok) { set(was[0]!, was[1]!); cnote(body, WHY[r.why ?? ''] ?? WHY.refused!); return; }
    set(String(!!r.liked), String(!!r.disliked)); if (r.likes !== undefined) pair[0]!.querySelector('span')!.textContent = r.likes;
  });
});
export function commentHtml(c: CommentsMsg['items'][number], reply = false): string {
  const pic = safePicture(c.avatar);
  const rk = !reply && c.rt ? 'r' + (++rkSeq) : '';
  if (rk) replyTok.set(rk, c.rt!);
  const pin = c.pinned ? `<div class="tw-c-pin">${svg(I2.pin, 12)}Pinned</div>` : '';
  const who = `<b${c.creator ? ' class="tw-c-creator"' : ''}>${esc(c.author)}</b>`;
  const heart = c.hearted ? `<span class="tw-c-heart" title="Hearted by the creator">${svg(I2.heart, 13)}</span>` : '';
  const more = rk ? `<button class="tw-c-rep" type="button" data-rk="${rk}">${esc(c.replies || 'Replies')}${!c.replies || /repl/i.test(c.replies) ? '' : ' replies'}</button>` : c.replies ? `<span>${esc(c.replies)} replies</span>` : '';
  return `<article class="tw-c${reply ? ' tw-c-reply' : ''}"${c.cid ? ` data-cid="${esc(c.cid)}"` : ''}>${pic ? `<img src="${esc(pic)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="tw-c-ph"></span>'}<div class="tw-c-body">${pin}<div class="tw-c-meta">${who}${esc(c.when)}</div><div class="tw-c-text">${esc(c.text)}</div><div class="tw-c-foot">${c.cid ? `<button class="tw-c-b" type="button" data-cact="like" aria-label="Like" aria-pressed="${!!c.liked}">${svg(I3.up, 16)}<span>${esc(c.likes)}</span></button><button class="tw-c-b" type="button" data-cact="dislike" aria-label="Dislike" aria-pressed="${!!c.disliked}">${svg(I3.down, 16)}</button><button class="tw-c-b" type="button" data-cact="reply">Reply</button>` : c.likes ? `<span>${svg(I2.up, 14)}${esc(c.likes)}</span>` : ''}${heart}${more}</div>${rk ? `<div class="tw-c-replies" data-rk="${rk}" hidden></div>` : ''}</div></article>`;
}
list.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('.tw-c-rep, .tw-c-rmore'); if (!b) return;
  const rk = b.dataset.rk || '', box = list.querySelector<HTMLElement>(`.tw-c-replies[data-rk="${rk}"]`), tok = replyTok.get(rk); if (!box || !tok) return;
  if (b.classList.contains('tw-c-rep') && box.childElementCount && !box.querySelector('.tw-skel')) { box.hidden = !box.hidden; return; } // loaded already: show or hide
  box.hidden = false; if (b.classList.contains('tw-c-rmore')) b.remove();
  box.insertAdjacentHTML('beforeend', '<div class="tw-skel"></div>');
  cmd({ a: 'comments', token: tok, rk });
});
w2().__tvWatchComments = (json) => {
  let m: CommentsMsg; try { m = JSON.parse(json) as CommentsMsg; } catch { return; }
  const dn = (m as unknown as { done?: { n: number; ok: boolean; why?: string } }).done;
  if (dn) { const f = acting.get(dn.n); acting.delete(dn.n); f?.(dn); return; }
  if (m.id !== shownFor) return;
  if (m.rk) { // a comment's replies
    const box = list.querySelector<HTMLElement>(`.tw-c-replies[data-rk="${m.rk}"]`); if (!box) return;
    box.querySelectorAll('.tw-skel').forEach((x) => x.remove());
    if (m.state === 'failed') { box.insertAdjacentHTML('beforeend', '<div class="tw-note">Couldn\'t load the replies.</div>'); return; }
    box.insertAdjacentHTML('beforeend', m.items.map((c) => commentHtml(c, true)).join(''));
    if (m.next) { replyTok.set(m.rk, m.next); box.insertAdjacentHTML('beforeend', `<button class="tw-c-rmore" type="button" data-rk="${m.rk}">More replies</button>`); }
    return;
  }
  loading = false; list.querySelectorAll('.tw-skel').forEach((x) => x.remove());
  if (m.count) setCTitle('Comments  ' + m.count.replace(/\s*comments?$/i, ''));
  if (m.state === 'failed' && !m.more) { list.innerHTML = '<div class="tw-note">Couldn\'t load the comments.<br><button id="retry" class="btn btn-accent" type="button">Try again</button></div>'; return; }
  if (m.state === 'off' || (!m.items.length && !m.more)) { list.innerHTML = '<div class="tw-note">No comments here.</div>'; return; }
  if (!m.more) writeBox(list, '', 'Add a comment', true);
  list.insertAdjacentHTML('beforeend', m.items.map((c) => commentHtml(c)).join(''));
  nextTok = m.next; list.querySelector('.tw-sentinel')?.remove();
  if (nextTok) { list.insertAdjacentHTML('beforeend', '<div class="tw-sentinel" style="height:1px"></div>'); const sn = list.querySelector('.tw-sentinel'); if (sn && io) io.observe(sn); }
};
// (16 Dec, owner) a wide computer window: Up next in a side bar on the right, the comments under the video (loaded by themselves), the description over the side bar
let wide = false;
function layoutWide(): void {
  const on = isDesk() && deskSide(innerWidth) > 0;
  const side = $('side'), cw = $('cwrap'), head = ui.root.querySelector<HTMLElement>('#scroll > .tw-h, #side > .tw-h');
  // (17 Dec, owner screenshot on .110: Up next sat at the 70vw/30vw fallback, under the video) set on the elements that use them, not only on the
  // root: something rewrites the root's inline style (place() found the same for --vt/--vh)
  for (const el of [ui.root, stage, dsheet]) { const r = el.style; r.setProperty('--tvsl', deskSideLeft(innerWidth) + 'px'); r.setProperty('--tvsw', deskSide(innerWidth) + 'px'); r.setProperty('--tvgap', DESK_GAP + 'px'); }
  if (on === wide) return;
  wide = on; stage.classList.toggle('tw-wide', on); dsheet.classList.toggle('tw-wide', on); side.hidden = !on; cw.hidden = !on;
  if (on) { if (head) side.appendChild(head); side.appendChild(rel); cw.appendChild(list); if (!sheet.hidden) { sheet.hidden = true; sheetScrim.hidden = true; } loadInline(); }
  else { const sc = $('scroll'); if (head) sc.appendChild(head); sc.appendChild(rel); $('sheet').appendChild(list); }
  // the comments move with their list: a window made narrower and wider again does not ask YouTube for them again
}
addEventListener('resize', layoutWide);
addEventListener('resize', () => { if (isDesk()) place(); });
layoutWide();
// (16 Dec, owner) in the wide layout the page scrolls past the video: the video follows our column's scroll, and the wheel over the video scrolls the column
{
  const sc = $('scroll'); let sy = -1;
  let told = 0;
  const follow = () => {
    const y = wide && mode === 'full' ? Math.round(sc.scrollTop) : 0;
    if (y === sy) return;
    sy = y; stage.style.setProperty('--sy', y + 'px');
    // (17 Dec, owner: only the controls moved) a recording shows where the real video sits against our video box while scrolling (boxes only)
    const now = performance.now();
    if (y > 0 && now - told > 1500 && ui.hosted) {
      told = now;
      requestAnimationFrame(() => {
        const host = (ui.root.getRootNode() as ShadowRoot).host as HTMLElement | undefined, v = host?.querySelector('video');
        const b = (e: Element | null | undefined) => { if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; };
        (window as unknown as { __tvDbg?: (k: string, d?: unknown) => void }).__tvDbg?.('watch-scroll', { y, max: Math.round(sc.scrollHeight - sc.clientHeight), box: b(vid), video: b(v), slotted: !!v?.assignedSlot, inHost: v?.parentElement === host });
      });
    }
  };
  sc.addEventListener('scroll', follow, { passive: true });
  addEventListener('resize', follow);
  vid.addEventListener('wheel', (e) => { if (!wide || mode !== 'full' || e.ctrlKey) return; e.preventDefault(); sc.scrollBy({ top: e.deltaY * (e.deltaMode === 1 ? 32 : 1) }); }, { passive: false });
}
stage.classList.add('tw-nostate'); // until the first state arrives
place(); renderInfo(); renderRelated();

// ---- the engine look, as the Shorts screen does it ----
function stored(): { theme: string; ui: string } | null {
  for (const raw of [native()?.appearance?.(), localStorage.getItem(KEY)]) {
    try { const a = JSON.parse(raw || 'null') as { theme?: unknown; ui?: unknown } | null; if (a && typeof a.theme === 'string' && typeof a.ui === 'string') return { theme: a.theme, ui: a.ui }; } catch { /* try the next */ }
  }
  return null;
}
let applied = '';
// hosted: the stats page runs the engine for the whole document
if (!ui.hosted) w.__tvTheme = () => { const a = stored(); if (a && JSON.stringify(a) !== applied) { applied = JSON.stringify(a); themes?.apply(a as never); } };
if (!ui.hosted) w.__tvTheme?.();
if (!ui.hosted) (window as unknown as { __tvDockPad?: (px: number) => void }).__tvDockPad = (px) => ui.root.style.setProperty('--tv-dock-pad', `${Math.max(0, Math.min(200, px | 0))}px`);
render(); wake();
requestAnimationFrame(() => native()?.ready?.());
// on a computer the keys YouTube people expect (the page around us only sees them when this frame is not the one focused)
if (isDesk()) {
  window.addEventListener('keydown', (e) => {
    if (!ui.active() || e.defaultPrevented) return; // on a computer: only while this screen is up (TurboViewer's other pages have their own keys)
    const tgt = (e.composedPath?.()[0] ?? e.target) as HTMLElement | null;
    if (e.ctrlKey || e.metaKey || e.altKey || tgt?.closest?.('input[type=text], input[type=search], textarea, [contenteditable]')) return;
    const k = e.key; let o: Record<string, unknown> | null = null;
    if (k === ' ' || k === 'k') o = { a: 'toggle' }; else if (k === 'ArrowLeft') o = { a: 'by', d: -5 }; else if (k === 'ArrowRight') o = { a: 'by', d: 5 };
    else if (k === 'j') o = { a: 'by', d: -10 }; else if (k === 'l') o = { a: 'by', d: 10 }; else if (k === 'm') o = { a: 'mute' }; else if (k === 'f') o = { a: 'full' }; else if (k === 'c') o = { a: 'cc' }; else if (k === 'i' && mode !== 'fs') o = { a: mode === 'mini' ? 'expand' : 'mini' };
    if (o) { e.preventDefault(); cmd(o); wake(); }
  });
  // a clicked button keeps no focus: Space then means play/pause only (it used to also press the focused button, so a pause played again)
  window.addEventListener('click', (e) => { if (!ui.active()) return; const b = ((e.composedPath?.()[0] ?? e.target) as HTMLElement | null)?.closest?.('button'); if (b) b.blur(); if (!ui.hosted) window.focus(); });
}

// On a computer (youtube.com): a way back to TurboViewer in the bar above the video (YouTube's own top bar is under this page)
if (isDesk()) {
  const top = $('top'); top.removeAttribute('aria-hidden');
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-ghost tw-home'; b.setAttribute('aria-label', 'TurboViewer Home'); b.title = 'Home';
  const logo = document.createElement('img'); logo.src = ui.url('icons/symbol.svg'); logo.alt = ''; logo.className = 'tw-logo'; // owner: the logo at the top takes you to Home
  const name = document.createElement('span'); name.textContent = 'TurboViewer';
  b.append(logo, name);
  b.addEventListener('click', () => cmd({ a: 'home' }));
  top.appendChild(b);
  // (17 Dec, owner) the search field up here too: the video goes to the corner player and the results show on TurboViewer's page
  const f = document.createElement('form'); f.className = 'tw-search'; f.setAttribute('role', 'search');
  const inp = document.createElement('input'); inp.type = 'search'; inp.name = 'q'; inp.autocomplete = 'off'; inp.placeholder = 'Search YouTube'; inp.setAttribute('aria-label', 'Search YouTube');
  f.appendChild(inp); top.appendChild(f);
  inp.addEventListener('keydown', (e) => e.stopPropagation()); // typing must not reach the player's keys
  // (24 Dec, owner) the notifications up here too: the same panel as on Home (stats.ts), under this button
  const bell = document.createElement('button'); bell.type = 'button'; bell.id = 'bell'; bell.className = 'btn btn-ghost tw-bell'; bell.setAttribute('aria-label', 'Notifications'); bell.title = 'Notifications';
  bell.innerHTML = svg('<path d="M10.27 21a2 2 0 0 0 3.46 0"/><path d="M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33"/>', 22) + '<span class="tw-bell-n" hidden></span>';
  const nw = window as unknown as { __tvNotes?: (r: DOMRect) => void; __tvNotesCount?: (n: number) => void };
  bell.addEventListener('click', () => nw.__tvNotes?.(bell.getBoundingClientRect()));
  nw.__tvNotesCount = (n) => { const c = bell.querySelector('span')!; c.hidden = !n; c.textContent = n > 9 ? '9+' : String(n); };
  top.appendChild(bell);
  f.addEventListener('submit', (e) => {
    e.preventDefault(); const q = inp.value.trim().slice(0, 200); if (!q) return;
    const go = (window as unknown as { __tvSearch?: (q: string) => void }).__tvSearch; if (!go) return;
    inp.blur(); inp.value = ''; cmd({ a: 'mini' }); setTimeout(() => go(q), 350);
  });
}
