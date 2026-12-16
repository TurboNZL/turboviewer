/**
 * TurboViewer's own Shorts screen (Android app). A page of its own (shorts-ui.html) in a see-through WebView the app lays over the YouTube
 * view while a Short shows, so everything around the video (title, channel, like/dislike, comments, share, mute, the position bar, the
 * swipe to the next Short) is drawn by the engine in the chosen theme and UI style instead of YouTube's controls, which the YouTube side
 * hides (shorts-page.ts). It talks to the app through `TVShorts`; the app hands it the Short's state (`__tvShortsState`) and comments
 * (`__tvShortsComments`) from the YouTube side.
 */
import { start } from 'turbothemes';
import { installDeskBridge, isDesk } from './desk-bridge.ts';
import { uiRoot } from './ui-root.ts';
import { humanDate } from '../core/dates.ts';
// (2026-12-15) on a computer this screen is a shadow root in youtube.com's own document (app.ts), so its elements are found there, not in `document`
const ui = uiRoot('shorts');
installDeskBridge('TVShorts');

interface ShortsNative { cmd?: (json: string) => void; ready?: () => void; share?: (id: string) => void; appearance?: () => string }
const native = () => (globalThis as unknown as { TVShorts?: ShortsNative }).TVShorts;
const cmd = (o: Record<string, unknown>) => { try { native()?.cmd?.(JSON.stringify(o)); } catch { /* the app is gone */ } };

const KEY = 'turboviewer.appearance';
const themes = ui.hosted ? null : start({ persist: true, picker: false, appearance: { theme: 'system', ui: 'liquid' }, storagePrefix: 'turboviewer', fonts: 'none', source: false, autoUpdate: false, lens: () => false });

export interface State {
  desc?: string; date?: string;
  on: boolean; id: string; title: string; channel: string; channelId: string; avatar: string; views: string; likes: string;
  liked: boolean; disliked: boolean; comments: string; canLike: boolean; t: number; d: number; paused: boolean; muted: boolean; waiting: boolean;
}
export interface CommentsMsg { id: string; items: { author: string; text: string; likes: string; when: string; avatar: string; replies: string }[]; next: string; count: string; more: boolean; state: 'ok' | 'failed' | 'off' }

const svg = (d: string, s = 24) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  up: '<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
  down: '<path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>',
  chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  share: '<path d="m15 14 5-5-5-5"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/>',
  vol: '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.4 18.4a9 9 0 0 0 0-12.8"/>',
  mute: '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><line x1="22" x2="16" y1="9" y2="15"/><line x1="16" x2="22" y1="9" y2="15"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3" fill="currentColor"/>',
  pause: '<rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor"/><rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" fill="currentColor"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
};

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
/** 1234 → 1.2K, 1234567 → 1.2M (YouTube's own way of writing counts, in English). Text that is not digits passes through. */
export function compact(n: string): string {
  if (!/^\d+$/.test(n)) return n;
  const v = Number(n);
  const f = (x: number, u: string) => (x >= 100 ? Math.round(x) : Math.round(x * 10) / 10) + u;
  return v >= 1e9 ? f(v / 1e9, 'B') : v >= 1e6 ? f(v / 1e6, 'M') : v >= 1e3 ? f(v / 1e3, 'K') : String(v);
}
const safePic = (u: string) => (/^https:\/\/[\w.-]*(ggpht\.com|googleusercontent\.com|ytimg\.com)\//.test(u) ? u : '');

const $ = <T extends HTMLElement>(id: string) => ui.byId<T>(id);
const stage = $('stage'), actions = $('actions'), bar = $('bar'), fill = $('fill'), knob = $('knob'), timeEl = $('time'), badge = $('badge'), burst = $('burst');
const sheet = $('sheet'), sheetScrim = $('sheetScrim'), list = $('list');
$('sheetClose').innerHTML = svg(I.x, 22);

const HEART_O = '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>';
actions.innerHTML = [
  // (round 23, owner) a heart and no dislike, like the long videos
  ['like', HEART_O, 'Like'], ['comments', I.chat, 'Comments'], ['share', I.share, 'Share'], ['mute', I.vol, 'Sound'],
].map(([a, icon, label]) => `<button class="tv-act" type="button" data-act="${a}" aria-label="${label}"><span class="btn tv-disc">${svg(icon!)}</span><span class="tv-count" data-count="${a}"></span></button>`).join('');

let st: State = { on: false, id: '', title: '', channel: '', channelId: '', avatar: '', views: '', likes: '', liked: false, disliked: false, comments: '', canLike: false, t: 0, d: 0, paused: true, muted: false, waiting: false };
let scrubbing = false;

const setText = (id: string, text: string) => { const el = $(id); if (el.textContent !== text) el.textContent = text; };
function render(): void {
  setText('channelName', st.channel);
  setText('title', st.title);
  setText('views', st.views ? compact(st.views) + ' views' : '');
  const img = $<HTMLImageElement>('avatar'), pic = safePic(st.avatar);
  if (pic && img.getAttribute('src') !== pic) img.src = pic;
  img.hidden = !pic;
  const btn = (a: string) => actions.querySelector<HTMLButtonElement>(`[data-act="${a}"]`)!;
  btn('like').setAttribute('aria-pressed', String(st.liked));
  btn('like').disabled = !st.canLike;
  const mute = btn('mute').querySelector('.tv-disc')!, want = svg(st.muted ? I.mute : I.vol);
  if (mute.getAttribute('data-m') !== String(st.muted)) { mute.innerHTML = want; mute.setAttribute('data-m', String(st.muted)); }
  const count = (a: string, t: string) => { const el = actions.querySelector(`[data-count="${a}"]`)!; if (el.textContent !== t) el.textContent = t; };
  count('like', compact(st.likes)); count('comments', st.comments); count('share', ''); count('mute', '');
  if (!scrubbing) drawPos(st.d ? st.t / st.d : 0);
  badge.classList.toggle('tv-hold', st.paused && !scrubbing && st.on);
  if (st.paused && badge.getAttribute('data-i') !== 'play') { badge.innerHTML = svg(I.play, 34); badge.setAttribute('data-i', 'play'); }
}
function drawPos(p: number): void {
  const x = Math.max(0, Math.min(1, p)) * 100;
  fill.style.width = x + '%';
  knob.style.left = x + '%';
  bar.setAttribute('aria-valuenow', String(Math.round(x)));
}

const w = window as unknown as { __tvShortsLoading?: (id: string) => void; __tvShortsState?: (j: string) => void; __tvShortsComments?: (j: string) => void; __tvTheme?: () => void; __tvShortsShown?: () => void };
// The tap that opened a Short (on Home's card, in another view) must not land on a button of this screen as it appears (owner, round 13:
// "opening a short from home auto opens the comments section"): taps are ignored for a moment after showing and after a new Short.
let quietUntil = 0;
const quiet = () => Date.now() < quietUntil;
w.__tvShortsShown = () => { quietUntil = Date.now() + 700; down = null; };
// A Short opened from Home: until YouTube's view shows it, this screen covers the view with the Short's own picture (owner: YouTube's page must not show
// through, and the Short tapped replaces the one in view)
let sLoading = '', sLoadTimer = 0, stepTimer = 0;
function endShortLoading(): void { sLoading = ''; clearTimeout(sLoadTimer); ui.root.classList.remove('tv-sloading'); ui.body.style.backgroundImage = ''; }
w.__tvShortsLoading = (id) => {
  if (!/^[\w-]{6,20}$/.test(id)) return;
  sLoading = id; clearTimeout(sLoadTimer); sLoadTimer = window.setTimeout(endShortLoading, 9000);
  ui.body.style.backgroundImage = `url("https://i.ytimg.com/vi/${id}/oardefault.jpg")`;
  ui.root.classList.add('tv-sloading');
};
w.__tvShortsState = (json) => {
  let next: State;
  try { next = JSON.parse(json) as State; } catch { return; }
  if (sLoading && (next as { id?: string }).id === sLoading && !(next as { paused?: boolean }).paused) endShortLoading();
  if (next.id !== st.id) { if (sheet.hidden === false) closeSheet(); quietUntil = Math.max(quietUntil, Date.now() + 500); stage.classList.remove('tv-swap'); void stage.offsetWidth; stage.classList.add('tv-swap'); }
  if (next.id !== st.id && ui.root.classList.contains('tv-stepping') && /^[\w-]{6,20}$/.test(next.id || '')) {
    // the new Short's own picture until YouTube's view has scrolled to it (owner: YouTube's page showed while the Short changed)
    ui.body.style.backgroundImage = `url("https://i.ytimg.com/vi/${next.id}/oardefault.jpg")`;
    clearTimeout(stepTimer); stepTimer = window.setTimeout(() => { ui.root.classList.remove('tv-stepping'); if (!sLoading) ui.body.style.backgroundImage = ''; }, 450);
  }
  st = next;
  render();
};

// ---- gestures on the video: tap = play/pause, double tap = like, swipe up/down = next/previous Short ----
let down: { x: number; y: number; t: number; id: number } | null = null, tapTimer = 0, lastTap = 0;
function flash(icon: string): void {
  badge.innerHTML = svg(icon, 34); badge.setAttribute('data-i', icon === I.play ? 'play' : 'pause');
  badge.classList.add('tv-show');
  setTimeout(() => badge.classList.remove('tv-show'), 450);
}
// (16 Dec, owner on the phone: "I have to swipe fast", "I can't slowly drag between this video and its neighbours", "hold the sides to speed it up 2x",
// "hold the centre to pause and hide the UI") the screen follows the finger; a drag past a fifth of the height (or a flick) steps; holding still for
// 0.4 s on the left or right quarter plays at 2x until the finger lifts, holding in the middle pauses and hides our UI until it lifts.
let held: '' | 'rate' | 'pause' = '', holdTimer = 0, dragging = false;
const DRAG = 12;
// (17 Dec, owner on the phone: "the player doesn't move and the controls only go ~20% of the way") in the app the video is YouTube's own view under
// this page, so the app is told where the finger is and moves that view with the controls (TVNative.shortsDrag); the controls follow 1:1
const appDrag = (dy: number, ms: number): void => {
  try { (window as unknown as { TVNative?: { shortsDrag?: (dy: number, ms: number) => void } }).TVNative?.shortsDrag?.(dy, ms); } catch { /* not the app */ }
};
function setDrag(dy: number, animate = false): void {
  stage.style.transition = animate ? 'transform .22s ease' : '';
  stage.style.transform = dy ? `translateY(${dy}px)` : '';
  appDrag(dy, animate ? 220 : 0);
}
function endHold(): void {
  clearTimeout(holdTimer);
  if (held === 'rate') { cmd({ a: 'rate', r: 1 }); ui.root.classList.remove('tv-fast'); }
  if (held === 'pause') { cmd({ a: 'play' }); ui.root.classList.remove('tv-hideui'); }
  held = '';
}
stage.addEventListener('pointerdown', (e) => {
  if (quiet() || (e.target as HTMLElement).closest('button, .tv-bar')) return;
  down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }; dragging = false;
  try { stage.setPointerCapture(e.pointerId); } catch { /* not every browser */ }
  clearTimeout(holdTimer);
  const third = e.clientX / Math.max(1, window.innerWidth);
  holdTimer = window.setTimeout(() => {
    if (!down || dragging) return;
    clearTimeout(tapTimer); lastTap = 0;
    if (third < 0.25 || third > 0.75) { held = 'rate'; cmd({ a: 'rate', r: 2 }); ui.root.classList.add('tv-fast'); }
    else if (!st.paused) { held = 'pause'; cmd({ a: 'pause' }); ui.root.classList.add('tv-hideui'); }
  }, 400);
});
stage.addEventListener('pointermove', (e) => {
  if (!down || e.pointerId !== down.id || held) return;
  const dx = e.clientX - down.x, dy = e.clientY - down.y;
  if (!dragging && Math.abs(dy) > DRAG && Math.abs(dy) > Math.abs(dx)) { dragging = true; clearTimeout(holdTimer); }
  if (dragging) setDrag(dy);
});
function release(e: PointerEvent, cancelled: boolean): void {
  if (!down || e.pointerId !== down.id) return;
  const dx = e.clientX - down.x, dy = e.clientY - down.y, ms = performance.now() - down.t;
  const at = { x: e.clientX, y: e.clientY };
  down = null;
  if (held) { endHold(); return; }
  clearTimeout(holdTimer);
  const fast = Math.abs(dy) / Math.max(ms, 1) > 0.4;
  const far = Math.abs(dy) > window.innerHeight / 5;
  if ((dragging || Math.abs(dy) > Math.abs(dx)) && (far || (fast && Math.abs(dy) > 30))) {
    dragging = false;
    // the screen goes on out of view, the Short changes under it, then the screen comes back from the other side
    const out = dy < 0 ? -window.innerHeight : window.innerHeight;
    setDrag(out, true);
    ui.root.classList.add('tv-stepping');
    cmd({ a: dy < 0 ? 'next' : 'prev' });
    // the next Short comes in from the other side once it shows (the app brings its view back the same way, shortsStepEnd)
    setTimeout(() => { stage.style.transition = ''; stage.style.transform = `translateY(${-out * 0.3}px)`; void stage.offsetWidth; stage.style.transition = 'transform .22s ease'; stage.style.transform = ''; }, 230);
    clearTimeout(stepTimer); stepTimer = window.setTimeout(() => { ui.root.classList.remove('tv-stepping'); if (!sLoading) ui.body.style.backgroundImage = ''; }, 1500);
    return;
  }
  if (dragging) { dragging = false; setDrag(0, true); return; }
  if (cancelled || Math.abs(dx) > 18 || Math.abs(dy) > 18) return;
  const now = performance.now();
  if (now - lastTap < 280) {
    clearTimeout(tapTimer); lastTap = 0;
    burst.style.left = at.x + 'px'; burst.style.top = at.y + 'px'; burst.innerHTML = svg(I.heart, 96);
    burst.classList.remove('tv-go'); void burst.offsetWidth; burst.classList.add('tv-go');
    if (!st.liked) cmd({ a: 'like' });
    return;
  }
  lastTap = now;
  tapTimer = window.setTimeout(() => { flash(st.paused ? I.play : I.pause); cmd({ a: 'toggle' }); }, 260);
}
stage.addEventListener('pointerup', (e) => release(e, false));
// a cancelled pointer (the browser took the gesture) still counts as a swipe when it moved far enough
stage.addEventListener('pointercancel', (e) => release(e, true));

actions.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]');
  if (!b || b.disabled || quiet()) return;
  const a = b.dataset.act!;
  if (a === 'comments') openSheet();
  else if (a === 'share') { if (st.id) native()?.share?.(st.id); }
  else cmd({ a });
});
$('channel').addEventListener('click', () => cmd({ a: 'channel' }));

// ---- the position bar: drag to seek ----
function posAt(x: number): number { const r = bar.querySelector('.tv-track')!.getBoundingClientRect(); return (x - r.left) / Math.max(r.width, 1); }
bar.addEventListener('pointerdown', (e) => {
  if (!st.d) return;
  scrubbing = true; bar.classList.add('tv-scrub'); bar.setPointerCapture(e.pointerId);
  const p = posAt(e.clientX); drawPos(p); timeEl.hidden = false; timeEl.textContent = clock(p * st.d) + ' / ' + clock(st.d);
});
bar.addEventListener('pointermove', (e) => {
  if (!scrubbing) return;
  const p = Math.max(0, Math.min(1, posAt(e.clientX))); drawPos(p); timeEl.textContent = clock(p * st.d) + ' / ' + clock(st.d);
});
const endScrub = (e: PointerEvent) => {
  if (!scrubbing) return;
  scrubbing = false; bar.classList.remove('tv-scrub'); timeEl.hidden = true;
  const p = Math.max(0, Math.min(1, posAt(e.clientX)));
  st.t = p * st.d;
  cmd({ a: 'seek', t: Math.round(st.t * 10) / 10 });
};
bar.addEventListener('pointerup', endScrub);
bar.addEventListener('pointercancel', endScrub);

// ---- comments ----
let next = '', loading = false, shownFor = '';
const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting) && next && !loading) more(); }, { root: list, rootMargin: '300px' }) : null;
function openSheet(): void {
  sheet.hidden = false; sheetScrim.hidden = false; sheet.classList.remove('tv-closing');
  if (shownFor === st.id && list.children.length) return;
  shownFor = st.id; next = ''; loading = true;
  $('sheetTitle').textContent = st.comments ? `Comments  ${st.comments}` : 'Comments';
  list.innerHTML = '<div class="tv-skel"></div><div class="tv-skel"></div><div class="tv-skel"></div>';
  cmd({ a: 'comments' });
}
/** (16 Dec, owner) tapping the title opens the Short's description in the same sheet as the comments (beside the Short on a wide window) */
function openDesc(): void {
  if (!st.id) return;
  sheet.hidden = false; sheetScrim.hidden = false; sheet.classList.remove('tv-closing');
  shownFor = ''; next = ''; loading = false; // the comments load again next time
  $('sheetTitle').textContent = 'Description';
  const when = /^\d{4}-\d{2}-\d{2}/.test(st.date || '') ? humanDate(new Date(st.date!.slice(0, 10) + 'T12:00:00').getTime()) : '';
  const facts = [st.views, st.likes ? st.likes + ' likes' : '', when].filter(Boolean).map((x) => `<span class="chip">${esc(x)}</span>`).join(' ');
  list.innerHTML = `<div class="tv-d"><p class="tv-d-title">${esc(st.title)}</p>${facts ? `<p class="tv-d-facts">${facts}</p>` : ''}${st.desc ? `<p class="tv-d-text">${esc(st.desc)}</p>` : '<p class="tv-note">No description.</p>'}</div>`;
  list.scrollTop = 0;
}
$('descBtn').addEventListener('click', openDesc);
function more(): void { loading = true; list.querySelector('.tv-more')?.remove(); list.insertAdjacentHTML('beforeend', '<div class="tv-skel tv-more"></div>'); cmd({ a: 'comments', token: next }); }
function closeSheet(): void {
  sheet.classList.add('tv-closing'); sheetScrim.hidden = true;
  setTimeout(() => { if (sheet.classList.contains('tv-closing')) sheet.hidden = true; }, 230);
}
sheetScrim.addEventListener('click', closeSheet);
$('sheetClose').addEventListener('click', closeSheet);
let headY = -1;
$('sheetHead').addEventListener('pointerdown', (e) => { headY = e.clientY; });
$('sheetHead').addEventListener('pointerup', (e) => { if (headY >= 0 && e.clientY - headY > 60) closeSheet(); headY = -1; });
list.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('#retry')) { shownFor = ''; openSheet(); } });

export function commentHtml(c: CommentsMsg['items'][number]): string {
  const pic = safePic(c.avatar);
  return `<article class="tv-c">${pic ? `<img src="${esc(pic)}" alt="" loading="lazy">` : '<span class="tv-c-ph"></span>'}<div class="tv-c-body"><div class="tv-c-meta"><b>${esc(c.author)}</b>${esc(c.when)}</div><p class="tv-c-text">${esc(c.text)}</p><div class="tv-c-foot">${c.likes ? `<span>${svg(I.up, 14)}${esc(c.likes)}</span>` : ''}${c.replies ? `<span>${esc(c.replies)} ${c.replies === '1' ? 'reply' : 'replies'}</span>` : ''}</div></div></article>`;
}
w.__tvShortsComments = (json) => {
  if ($("sheetTitle").textContent === "Description") return; // a late answer while the description shows
  let m: CommentsMsg;
  try { m = JSON.parse(json) as CommentsMsg; } catch { return; }
  if (m.id !== shownFor) return;
  loading = false;
  list.querySelectorAll('.tv-skel').forEach((x) => x.remove());
  if (m.count) $('sheetTitle').textContent = 'Comments  ' + m.count.replace(/\s*comments?$/i, '');
  if (m.state === 'failed' && !m.more) { list.innerHTML = '<div class="tv-note">Couldn\'t load the comments.<br><button id="retry" class="btn btn-accent" type="button">Try again</button></div>'; return; }
  if (m.state === 'off' || (!m.items.length && !m.more)) { list.innerHTML = '<div class="tv-note">No comments here.</div>'; return; }
  list.insertAdjacentHTML('beforeend', m.items.map(commentHtml).join(''));
  next = m.next;
  list.querySelector('.tv-sentinel')?.remove();
  if (next) { list.insertAdjacentHTML('beforeend', '<div class="tv-sentinel" style="height:1px"></div>'); const s = list.querySelector('.tv-sentinel'); if (s && io) io.observe(s); }
};

// ---- the engine look, as the dock does it ----
function stored(): { theme: string; ui: string } | null {
  for (const raw of [native()?.appearance?.(), localStorage.getItem(KEY)]) {
    try {
      const a = JSON.parse(raw || 'null') as { theme?: unknown; ui?: unknown } | null;
      if (a && typeof a.theme === 'string' && typeof a.ui === 'string') return { theme: a.theme, ui: a.ui };
    } catch { /* try the next */ }
  }
  return null;
}
let applied = '';
// hosted: the stats page runs the engine for the whole document
if (!ui.hosted) w.__tvTheme = () => { const a = stored(); if (a && JSON.stringify(a) !== applied) { applied = JSON.stringify(a); themes?.apply(a as never); } };
if (!ui.hosted) w.__tvTheme?.();
render();
requestAnimationFrame(() => native()?.ready?.());
// on a computer: the keys YouTube Shorts people expect
if (isDesk()) {
  window.addEventListener('keydown', (e) => {
    if (!ui.active() || e.defaultPrevented) return; // on a computer: only while this screen is up
    const tgt = (e.composedPath?.()[0] ?? e.target) as HTMLElement | null;
    if (e.ctrlKey || e.metaKey || e.altKey || tgt?.closest?.('input[type=text], input[type=search], textarea, [contenteditable]')) return;
    const k = e.key; let o: Record<string, unknown> | null = null;
    if (k === 'ArrowDown') o = { a: 'next' }; else if (k === 'ArrowUp') o = { a: 'prev' }; else if (k === ' ' || k === 'k') o = { a: 'toggle' }; else if (k === 'm') o = { a: 'mute' }; else if (k === 'l') o = { a: 'like' };
    if (o) { e.preventDefault(); cmd(o); }
  });
  // a clicked button keeps no focus: Space then means play/pause only (it used to also press the focused button, so a pause played again)
  window.addEventListener('click', (e) => { if (!ui.active()) return; const b = ((e.composedPath?.()[0] ?? e.target) as HTMLElement | null)?.closest?.('button'); if (b) b.blur(); if (!ui.hosted) window.focus(); });
  // the mouse wheel moves between Shorts, as on YouTube's own Shorts page
  let wheelAt = 0;
  window.addEventListener('wheel', (e) => {
    if (!ui.active() || ((e.composedPath?.()[0] ?? e.target) as HTMLElement | null)?.closest?.('.tv-sheet') || Math.abs(e.deltaY) < 30) return;
    e.preventDefault();
    const now = Date.now(); if (now - wheelAt < 700) return; wheelAt = now;
    cmd({ a: e.deltaY > 0 ? 'next' : 'prev' });
  }, { passive: false });
}

// round 23: with the see-through Liquid Glass dock the Short runs under it; the title, buttons and bar sit above it (the app sends its height)
if (!ui.hosted) (window as unknown as { __tvDockPad?: (px: number) => void }).__tvDockPad = (px) => ui.root.style.setProperty('--tv-dock-pad', `${Math.max(0, Math.min(200, px | 0))}px`);
