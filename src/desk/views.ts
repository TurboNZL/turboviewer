/** The computer's own screens round what the core describes: the frame (rail, search, bell), Home and the video page. Platform code: YouTube's lists and player. */
import { el, icon } from './parts.ts';
import { navItems, placeIndicator } from '../extension/shell.ts';

export interface Card { id: string; title: string; channel: string; face: string; thumb: string; length: string; note: string; seen?: number; live?: boolean }
export interface Remark { who: string; face: string; when: string; text: string; likes: string; replies?: string; pinned?: boolean }
export interface Video { title: string; channel: string; face: string; subs: string; subscribed: boolean; note: string; about: string; likes: string; liked: boolean; count: string; time: string; length: string; at: number }

const img = (src: string, cls = '') => el('img', cls, [], { src, alt: '', loading: 'lazy' });
const round = (name: string, label: string, run?: () => void) => el('button', 'btn btn-ghost dk-round', [icon(name)], { type: 'button', 'aria-label': label, title: label, onclick: run });

/** Rail at the side, search in the middle, the page under them. */
export function frame(screen: string, page: HTMLElement, face: string, find: (words: string) => void): HTMLElement {
  const side = el('nav', 'bt-side dk-side', [el('span', 'bt-ind')], { 'aria-label': 'TurboViewer' }); side.insertAdjacentHTML('beforeend', navItems('nav', screen)); requestAnimationFrame(() => placeIndicator(side));
  const q = el('input', 'input', [], { type: 'search', placeholder: 'Search YouTube', 'aria-label': 'Search YouTube' }) as HTMLInputElement;
  const form = el('form', 'dk-find', [icon('search', 18), q], { role: 'search', onsubmit: (e: Event) => { e.preventDefault(); if (q.value.trim()) find(q.value.trim()); } });
  return el('div', 'dk-app', [side, el('div', 'dk-main', [el('div', 'dk-bar', [el('span'), form, el('span', 'dk-tools', [round('bell', 'Notifications'), el('button', 'dk-me', [img(face)], { type: 'button', 'aria-label': 'Account' })])]), page])]);
}
const thumb = (c: Card) => el('span', 'bt-cover', [img(c.thumb), el('span', `dk-badge${c.live ? ' dk-live' : ''}`, [c.live ? 'Live' : c.length]), c.seen ? el('i', 'dk-seen', [el('i', '', [], { style: `width:${c.seen * 100}%` })]) : null]);
export const videoCard = (c: Card, open: (c: Card) => void) => el('article', 'card bt-tile dk-video', [
  el('button', 'dk-open', [thumb(c)], { type: 'button', 'aria-label': c.title, onclick: () => open(c) }),
  el('div', 'bt-cap', [img(c.face, 'dk-face'), el('span', 'dk-words', [el('b', 'bt-cap-t', [c.title]), el('small', '', [c.channel]), el('small', '', [c.note])]), round('dots', 'More')])]);

export function home(videos: Card[], shorts: Card[], open: (c: Card) => void): HTMLElement {
  const row = el('div', 'dk-shorts', shorts.map((s) => el('button', 'card bt-tile dk-short', [el('span', 'bt-cover', [img(s.thumb)]), el('span', 'bt-cap', [el('b', 'bt-cap-t', [s.title]), el('small', '', [s.note])])], { type: 'button', onclick: () => open(s) })));
  const grid = (l: Card[]) => el('div', 'dk-grid', l.map((c) => videoCard(c, open)));
  return el('div', 'dk-home', [grid(videos.slice(0, 8)), el('h2', '', ['Shorts']), row, grid(videos.slice(8))]);
}

/** `player`: the box YouTube's own video is moved into. */
export function watch(v: Video, player: HTMLElement, next: Card[], remarks: Remark[], open: (c: Card) => void): HTMLElement {
  const up = el('div', 'dk-list', next.map((c) => el('button', 'dk-next bt-row', [thumb(c), el('span', 'dk-words', [el('b', '', [c.title]), el('small', '', [c.channel]), el('small', '', [c.note])])], { type: 'button', onclick: () => open(c) })));
  const said = el('div', 'dk-list', remarks.map((r) => el('article', 'dk-remark', [img(r.face, 'dk-face'), el('div', '', [el('small', '', [`${r.who} · ${r.when}${r.pinned ? ' · Pinned' : ''}`]), el('p', '', [r.text]), el('div', 'dk-under-remark', [el('button', 'btn btn-ghost', [icon('heart', 15), r.likes], { type: 'button' }), el('button', 'btn btn-ghost', ['Reply'], { type: 'button' }), r.replies ? el('button', 'btn btn-ghost', [r.replies], { type: 'button' }) : null])])])));
  const tabs = el('div', 'bt-tabs dk-pagetabs', [], { role: 'tablist' }), lists = [up, said];
  const show = (n: number) => { lists.forEach((l, i) => { l.hidden = i !== n; }); [...tabs.children].forEach((t, i) => t.setAttribute('aria-selected', String(i === n))); };
  ['Up next', `Comments ${v.count}`].forEach((t, i) => tabs.append(el('button', 'bt-pagetab', [t], { type: 'button', role: 'tab', onclick: () => show(i) }))); show(0);
  const about = el('button', 'card dk-about', [el('small', '', [v.note]), el('span', '', [v.about])], { type: 'button', 'aria-expanded': 'false' }); about.addEventListener('click', () => about.setAttribute('aria-expanded', String(about.getAttribute('aria-expanded') !== 'true')));
  return el('div', 'dk-watch', [
    el('div', 'dk-left', [player, el('div', 'dk-name', [v.title], { role: 'heading', 'aria-level': 1 }), el('div', 'dk-under-video', [img(v.face, 'dk-face dk-big'), el('span', 'dk-words', [el('b', '', [v.channel]), el('small', '', [v.subs])]), el('button', `btn${v.subscribed ? '' : ' btn-accent'}`, [v.subscribed ? 'Subscribed' : 'Subscribe'], { type: 'button' }), el('span', 'dk-gap'),
      el('button', `btn${v.liked ? ' btn-accent on' : ''}`, [icon('heart', 18), v.likes], { type: 'button', 'aria-pressed': v.liked }), el('button', 'btn', [icon('share', 18), 'Share'], { type: 'button' }), round('dots', 'More')]), about]),
    el('aside', 'dk-right', [tabs, up, said])]);
}
