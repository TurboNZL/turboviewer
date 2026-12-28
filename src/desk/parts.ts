/**
 * The computer's painter for screens the core describes (native/screens): draws each kind of part once, with the engine's hooks, and sends back what the
 * person did. No words and no rules here; Painter.kt is the same thing for the phone.
 */
import { qrSvg } from '../extension/qr.ts';
import type { Words } from './words.ts';
export interface Act { act: string; of?: unknown; ask?: Ask }
export interface Ask { title: string; text?: string; yes: string; no?: string; bad?: boolean; field?: Input }
interface Input { id: string; label: string; text: string; lines: number; kind: string }
interface Choice { id: string; label: string }
interface Btn { label: string; tone: string; wide?: boolean; enabled: boolean; icon?: string; act: Act }
interface Key { icon: string; label: string; word?: string; on?: boolean; enabled: boolean; bad?: boolean; act?: Act; menu?: Item[] }
interface Amount { text: string; unit?: string; of: string; less?: Act; more?: Act }
interface Item { label: string; act: Act; icon?: string; on?: boolean; bad?: boolean; group?: boolean }
interface Pic { url: string; name?: string; round?: boolean }
interface Bar { label: string; said: string; value: number; line?: number }
interface Line { lead?: string; title: string; note?: string; rank?: string; picture?: Pic; icon?: string; share?: number; value?: string; mark: string; guess?: boolean; dim?: boolean; ticked?: boolean; long?: boolean; act?: Act; amount?: Amount; buttons?: Btn[]; keys?: Key[]; menu?: Item[] }
export type Part = { part: string; act?: Act } & Record<string, unknown>;
export interface Section { id: string; title: string; parts: Part[]; set: 'card' | 'bare' | 'lines' | 'grid'; wide?: boolean }
export interface Screen { title: string; places?: { all: Choice[]; at: string; go: Act }; tools?: Key[]; top?: Part[]; sections: Section[]; more?: Act; sheet?: { key: string; title: string; button?: Btn; parts: Part[]; foot?: Part[]; close: Act }; asking?: { ask: Ask; yes: Act; no: Act } }
/** Its parts stand on the page by themselves, without a card round them. */
const loose = (x: Section): boolean => x.set === 'bare' || x.set === 'grid';
/** `value`: what the part gives; `fields`: the text of every field on the screen. */
export type Send = (act: Act, value?: unknown, fields?: Record<string, string>) => void;

/** Fills `box` with a part the page has of its own; answers how to take it away again. */
export type Own = (name: string, box: HTMLElement) => (() => void) | void;
type Kid = Node | string | null | undefined | false;
export function el(tag: string, cls = '', kids: Kid[] = [], more: Record<string, unknown> = {}): HTMLElement {
  const e = document.createElement(tag); if (cls) e.className = cls;
  for (const [k, v] of Object.entries(more)) { if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v as EventListener); else if (k.startsWith('aria-') && v != null) e.setAttribute(k, String(v)); else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, String(v)); }
  e.append(...kids.filter((x): x is Node | string => !!x)); return e;
}
/** Lucide's drawings (ISC licence) by the names the core uses. */
const DRAWN: Record<string, string> = {
  chartColumn: '<path d="M3 3v16a2 2 0 0 0 2 2h16M18 17V9M13 17V5M8 17v-3"/>', clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>', eyeOff: '<path d="M10.7 5.1a10.7 10.7 0 0 1 11.2 6.6 1 1 0 0 1 0 .7 10.7 10.7 0 0 1-1.4 2.5M14.1 14.2a3 3 0 0 1-4.2-4.2M17.5 17.5a10.8 10.8 0 0 1-15.4-5.2 1 1 0 0 1 0-.7 10.8 10.8 0 0 1 4.4-5.1M2 2l20 20"/>',
  filter: '<path d="M10 20a1 1 0 0 0 .6.9l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .5-1.3L21.7 4.7A1 1 0 0 0 21 3H3a1 1 0 0 0-.7 1.7l7.2 8A2 2 0 0 1 10 14z"/>', heart: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.8 9.8 0 0 0-6.7 2.7L3 8M3 3v5h5M12 7v5l4 2"/>', link2: '<path d="M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 1 1 0 10h-2M8 12h8"/>', listVideo: '<path d="M12 12H3M16 6H3M12 18H3M16 12l5 3-5 3z"/>', plus: '<path d="M5 12h14M12 5v14"/>', rss: '<path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.6 0C7.5 20.500 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.500-1.200 6.200-2.700a1.200 1.200 0 0 1 1.500 0C14.500 3.800 17 5 19 5a1 1 0 0 1 1 1z"/>', trash2: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"/>', tv: '<rect width="20" height="15" x="2" y="7" rx="2"/><path d="m17 2-5 5-5-5"/>', userRound: '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
  dots: '<circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', check: '<path d="M20 6 9 17l-5-5"/>', search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.300-4.300"/>', bell: '<path d="M10.300 21a2 2 0 0 0 3.400 0M3.300 15.300A1 1 0 0 0 4 17h16a1 1 0 0 0 .7-1.700C19.400 14 18 12.500 18 8A6 6 0 0 0 6 8c0 4.500-1.400 6-2.700 7.300"/>',
  back: '<path d="m15 18-6-6 6-6"/>', pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>', play: '<path d="m6 3 14 9-14 9z"/>', next: '<path d="m5 4 10 8-10 8zM19 5v14"/>', volume: '<path d="M11 5 6 9H2v6h4l5 4zM15.5 8.500a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>', captions: '<rect width="18" height="14" x="3" y="5" rx="2"/><path d="M7 15h4M15 15h2M7 11h2M13 11h4"/>',
  gear: '<path d="M20 7h-9M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/>', corner: '<path d="M21 9V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h4"/><rect width="10" height="7" x="12" y="13" rx="2"/>', full: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  message: '<path d="M7.900 20A9 9 0 1 0 4 16.100L2 22Z"/>', share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.600 13.500 6.800 4M15.400 6.500l-6.800 4"/>',
};
export function icon(name: string, size = 20): HTMLElement { const s = el('span', 'dk-ic'); s.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${DRAWN[name] ?? ''}</svg>`; return s; }
export const iconNames = Object.keys(DRAWN);

export class Painter {
  private fields: Record<string, string> = {};
  private last = new Map<string, string>();
  private host: HTMLElement;
  private out: Send;
  /** Set for a page opened from another one: its title, and the way back. */
  back?: { title: string; run: () => void };
  /** Cards as tall as what they hold, one straight under the other, for screens whose cards are of very different sizes. */
  packed = false;
  private sizes?: ResizeObserver;
  private own?: Own;
  /** The core's words that belong to no single page; there before the first screen is. */
  says?: Words;
  private owned = new Map<HTMLElement, () => void>();
  constructor(host: HTMLElement, out: Send, own?: Own) { this.host = host; this.out = out; this.own = own; }
  close(): void { this.sizes?.disconnect(); this.sizes = undefined; for (const f of this.owned.values()) f(); this.owned.clear(); }
  /** Parts of the page's own that are no longer on screen are told so. */
  private tidy(): void { for (const [box, f] of this.owned) if (!this.host.contains(box)) { this.owned.delete(box); f(); } }

  /** Draws the screen. A section that did not change is left as it is, so nothing flickers and what is being typed stays. */
  draw(s: Screen): void {
    const head = JSON.stringify([this.back?.title, s.title, s.places, s.tools, s.top]);
    let h = this.host.querySelector<HTMLElement>(':scope > .dk-head'), g = this.host.querySelector<HTMLElement>(':scope > .dk-cards');
    if (!h || !g) { h = el('header', 'dk-head'); g = el('div', 'dk-cards'); this.host.replaceChildren(h, g); this.last.clear(); }
    if (this.last.get('head') !== head) { h.replaceChildren(...this.head(s)); this.last.set('head', head); }
    const ids = new Set(s.sections.map((x) => x.id)); for (const c of [...g.children]) if (!ids.has((c as HTMLElement).dataset.id ?? '')) { this.last.delete((c as HTMLElement).dataset.id ?? ''); c.remove(); }
    // cards stand in pairs; one that has no partner takes the whole width
    let half = false; const alone = s.sections.map((x, i) => { if (x.wide || loose(x)) { half = false; return false; } half = !half; const n = s.sections[i + 1]; return half && (!n || !!n.wide || loose(n)); });
    s.sections.forEach((given, i) => {
      const x = alone[i] ? { ...given, wide: true } : given, text = JSON.stringify(x); let c = [...g!.children].find((n) => (n as HTMLElement).dataset.id === x.id) as HTMLElement | undefined;
      if (!c || this.last.get(x.id) !== text) { const n = this.section(x); if (c) c.replaceWith(n); c = n; this.last.set(x.id, text); }
      if (g!.children[i] !== c) g!.insertBefore(c, g!.children[i] ?? null);
    });
    this.pack(g);
    this.tidy(); this.sheet(s); this.question(s);
  }
  private pack(g: HTMLElement): void {
    if (!this.packed || typeof ResizeObserver === 'undefined') { this.sizes?.disconnect(); if (g.classList.contains('dk-packed')) { g.classList.remove('dk-packed'); for (const c of g.children) (c as HTMLElement).style.gridRowEnd = ''; } return; }
    const fit = (c: HTMLElement): void => { const h = c.offsetHeight; if (h) c.style.gridRowEnd = `span ${Math.ceil(h + 18)}`; };
    this.sizes ??= new ResizeObserver((l) => { for (const x of l) fit(x.target as HTMLElement); });
    g.classList.add('dk-packed'); this.sizes.disconnect(); for (const c of g.children) { fit(c as HTMLElement); this.sizes.observe(c); }
  }
  private send(a: Act, value?: unknown): void { if (a.ask) this.ask(a.ask, () => this.out({ act: a.act, of: a.of }, value, this.fields)); else this.out({ act: a.act, of: a.of }, value, this.fields); }

  private head(s: Screen): HTMLElement[] {
    const tabs = s.places ? el('div', 'dk-tabs', s.places.all.map((t) => this.chip(t.label, t.id === s.places!.at, () => this.send(s.places!.go, t.id))), { role: 'tablist' }) : null;
    const tools = el('div', 'dk-tools', (s.tools ?? []).map((t) => this.key(t)));
    const b = this.back;
    return [el('div', 'dk-title', [b ? el('button', 'btn btn-ghost dk-round', [icon('back')], { type: 'button', 'aria-label': this.word('back'), onclick: b.run }) : null, el('div', 'dk-page-name', [b?.title ?? s.title], { role: 'heading', 'aria-level': 1 }), tabs, el('span', 'dk-gap'), ...(s.top ?? []).map((p) => this.part(p)), tools])];
  }
  private section(x: Section): HTMLElement { return el('section', `${loose(x) ? 'dk-bare' : 'card dk-card'}${x.set === 'grid' ? ' dk-grid' : ''}${x.wide || loose(x) ? ' dk-wide' : ''}`, [x.title ? el('h2', '', [x.title]) : null, ...x.parts.map((p) => this.part(p))], { 'data-id': x.id }); }
  private word(k: Exclude<keyof Words, 'how'>, of = ''): string { return (this.says?.[k] ?? '').replace('{}', of); }
  /** A button with only an icon; with a menu it opens that. */
  private key(k: Key, plain = false): HTMLElement {
    if (k.menu?.length) return this.menu(k.menu, k.label, k.icon)!;
    return el('button', `btn dk-round${k.on ? ' btn-accent' : plain ? ' btn-ghost' : ''}${k.bad ? ' dk-bad' : ''}`, [icon(k.icon), k.word], { type: 'button', disabled: !k.enabled, 'aria-label': k.label, title: k.label, onclick: () => k.act && this.send(k.act) });
  }
  private amount(a: Amount): HTMLElement {
    const key = (x: Act | undefined, sign: string, name: string) => el('button', 'btn dk-round', [sign], { type: 'button', disabled: !x, 'aria-label': name, onclick: () => x && this.send(x) });
    return el('div', 'dk-stepper', [key(a.less, '−', this.word('less', a.of)), el('b', '', [[a.text, a.unit].filter(Boolean).join(' ')]), key(a.more, '+', this.word('more', a.of))]);
  }
  /** The one row of every list. */
  private line(l: Line): HTMLElement {
    const a = l.act, tick = l.ticked == null ? '' : this.word(l.ticked ? 'ticked' : 'not_ticked'), mark = l.mark && l.mark !== 'none' ? ` dk-mark-${l.mark}` : '', name = [l.lead, l.title].filter(Boolean).join(' ');
    const inner = [l.ticked == null ? null : el('span', `dk-tick${l.ticked ? ' dk-on' : ''}`, [l.ticked ? icon('check', 14) : null], { role: 'img', 'aria-label': tick }), l.rank ? el('span', 'dk-rank', [l.rank]) : null, l.icon ? icon(l.icon) : null, l.picture ? this.picture(l.picture) : null,
      el('span', `dk-words${l.long ? ' dk-long' : ''}`, [el('b', '', [name]), l.note ? el('small', '', [l.note]) : null, l.share != null ? el('i', 'dk-track', [el('i', '', [], { style: `width:${l.share * 100}%` })]) : null]),
      l.value ? el('span', `dk-value${mark}`, [l.value]) : mark ? el('i', `dk-dot${mark}${l.guess ? ' dk-guess' : ''}`) : null];
    return el('div', `dk-row bt-row${l.dim ? ' dk-dim' : ''}`, [a ? el('button', 'dk-media', inner, { type: 'button', onclick: () => this.send(a) }) : el('div', 'dk-media', inner), l.amount ? this.amount(l.amount) : null, ...(l.buttons ?? []).map((b) => this.button(b)), ...(l.keys ?? []).map((k) => this.key(k, true)), this.menu(l.menu ?? [], this.word('change', name))]);
  }
  private chip(label: string, on: boolean, run: () => void): HTMLElement { return el('button', `btn dk-chip${on ? ' btn-accent' : ''}`, [label], { type: 'button', 'aria-pressed': on, onclick: run }); }
  private button(b: Btn): HTMLElement { return el('button', `btn${b.tone === 'strong' ? ' btn-accent' : b.tone === 'bad' ? ' dk-bad' : ''}${b.wide ? ' dk-full' : ''}`, [b.icon ? icon(b.icon, 17) : null, b.label], { type: 'button', disabled: !b.enabled, onclick: () => this.send(b.act) }); }
  private picture(p: Pic): HTMLElement { const e = el('span', p.round ? 'dk-face' : 'dk-thumb', [p.url ? el('img', '', [], { src: p.url, alt: '', loading: 'lazy' }) : (p.name?.trim()[0] ?? '').toUpperCase()]); return e; }
  private menu(items: Item[], name: string, sign = 'dots'): HTMLElement | null {
    if (!items.length) return null;
    const box = el('span', 'dk-more'), b = el('button', 'btn btn-ghost dk-round', [icon(sign, 18)], { type: 'button', 'aria-label': name, 'aria-haspopup': 'menu' });
    b.addEventListener('click', () => {
      const open = box.querySelector('.bt-menu'); if (open) { open.remove(); return; }
      const m = el('div', 'bt-menu dk-menu', items.map((i) => el('button', `${i.bad ? 'dk-bad ' : ''}${i.group ? 'dk-line' : ''}`, [i.icon ? icon(i.icon, 17) : null, i.label, i.on ? icon('check', 16) : null], { type: 'button', role: 'menuitem', onclick: () => { m.remove(); this.send(i.act); } })), { role: 'menu' });
      box.append(m); const away = (e: Event) => { if (!box.contains(e.target as Node)) { m.remove(); document.removeEventListener('pointerdown', away, true); } }; document.addEventListener('pointerdown', away, true);
    });
    box.append(b); return box;
  }
  private input(f: Input, live?: (t: string) => void): HTMLInputElement {
    this.fields[f.id] ??= f.text; const i = el(f.lines > 1 ? 'textarea' : 'input', 'input', [], { type: f.lines > 1 ? null : f.kind === 'secret' ? 'password' : 'text', rows: f.lines > 1 ? f.lines : null, inputmode: f.kind === 'number' ? 'decimal' : f.kind === 'address' ? 'url' : null, placeholder: f.label, 'aria-label': f.label, autocomplete: 'off' }) as HTMLInputElement; i.value = this.fields[f.id]!;
    i.addEventListener('input', () => { this.fields[f.id] = i.value; live?.(i.value); }); return i;
  }

  part(p: Part): HTMLElement {
    const t = (k: string) => String(p[k] ?? ''), list = <T,>(k: string) => (p[k] as T[] | undefined) ?? [], a = p.act;
    switch (p.part) {
      case 'text': return el('p', `dk-text dk-${t('tone')}`, [t('text')]);
      case 'switch': { const i = el('input', '', [], { type: 'checkbox', role: 'switch' }) as HTMLInputElement; i.checked = p.on === true; i.addEventListener('change', () => this.send(a!, i.checked)); return el('label', 'dk-switch', [t('note') ? el('span', 'dk-words', [t('label'), el('small', '', [t('note')])]) : t('label'), i]); }
      case 'choices': { const b = p.beside as Btn | undefined, on = list<string>('on'); return el('div', `dk-choices dk-${t('set')}`, [...list<Choice>('options').map((o) => this.chip(o.label, on.includes(o.id), () => this.send(a!, o.id))), b ? this.button(b) : null]); }
      case 'swatches': return el('div', 'dk-swatches', list<{ id: string; label: string; colour: string; inner?: string }>('options').map((o) => el('button', 'dk-swatch', [], { type: 'button', 'aria-label': o.label, title: o.label, 'aria-pressed': o.id === p.on, style: `background:${o.inner ? `linear-gradient(90deg, ${o.colour} 50%, ${o.inner} 50%)` : o.colour}`, onclick: () => this.send(a!, o.id) })));
      case 'slider': { const i = el('input', 'bt-range', [], { type: 'range', min: p.min, max: p.max, step: 'any', 'aria-label': t('label') }) as HTMLInputElement; i.value = t('value'); const fill = () => i.style.setProperty('--p', `${((+i.value - +i.min) / (+i.max - +i.min)) * 100}%`); fill(); i.addEventListener('input', fill); i.addEventListener('change', () => this.send(a!, +i.value)); return el('label', 'dk-slider', [t('label'), i]); }
      case 'number': return el('div', 'dk-number', [t('label') ? el('span', 'dk-words', [t('label'), t('note') ? el('small', '', [t('note')]) : null]) : null, this.amount(p.amount as Amount)]);
      case 'buttons': return el('div', 'dk-buttons', list<Btn>('buttons').map((b) => this.button(b)));
      case 'field': {
        const f = p.field as Input, save = p.save as Btn | undefined, live = p.live as Act | undefined; let wait = 0; const b = save ? this.button(save) : null;
        const show = (x: string) => { if (b) b.hidden = x === f.text; }; const i = this.input(f, (x) => { show(x); if (live) { clearTimeout(wait); wait = window.setTimeout(() => this.send(live, x), 180); } }); show(i.value); return el('div', 'dk-field', [i, b]);
      }
      case 'line': return this.line(p as unknown as Line);
      case 'busy': return el('p', 'dk-busy', [el('i', 'dk-spin'), t('text')], { role: 'status' });
      case 'code': { const c = el('div', 'dk-code', [], { role: 'img', 'aria-label': t('label') }); c.innerHTML = qrSvg(t('text')); return c; }
      case 'own': { const box = el('div', `dk-own dk-own-${t('name')}`); const off = this.own?.(t('name'), box); if (off) this.owned.set(box, off); return box; }
      case 'numbers': return el('div', p.tiles ? 'dk-tiles' : 'dk-numbers', list<{ big: string; small: string }>('numbers').map((n) => el('div', p.tiles ? 'card' : '', [el('b', '', [n.big]), el('small', '', [n.small])])));
      case 'bars': return this.bars(list<Bar>('bars'), Number(p.most), list<{ name: string; most: string }>('scales'));
      case 'heat': return this.heat(p);
      case 'meter': return el('div', 'dk-meter', [el('span', 'dk-words', [el('b', '', [t('label')]), el('small', '', [t('note')])]), el('i', 'dk-track', [el('i', '', [], { style: `width:${Math.max(0.5, Number(p.share) * 100)}%` })])]);
      case 'links': return el('div', 'dk-links', list<{ title: string; note: string; icon: string; act: Act }>('links').map((l) => el('button', 'card dk-link', [icon(l.icon), el('span', 'dk-words', [el('b', '', [l.title]), el('small', '', [l.note])])], { type: 'button', onclick: () => this.send(l.act) })));
      case 'shelf': return el('div', 'dk-shelf', list<{ title: string; note: string; picture: Pic; act?: Act }>('items').map((i) => el('button', 'card bt-tile dk-tile', [el('span', 'bt-cover', [i.picture.url ? el('img', '', [], { src: i.picture.url, alt: '', loading: 'lazy' }) : null]), el('span', 'bt-cap', [el('span', 'bt-cap-t', [i.title]), el('small', '', [i.note])])], { type: 'button', onclick: () => i.act && this.send(i.act) })));
      case 'lookSample': return el('div', 'dk-look card', [el('div', 'dk-field', [el('span', 'input', [t('search')]), el('span', 'btn btn-accent', [t('button')])]), el('b', '', [t('title')]), ...list<[string, string]>('lines').map(([l, r]) => el('div', 'dk-row', [el('span', 'dk-words', [l]), el('small', '', [r])]))], { 'aria-hidden': 'true' });
      case 'textSample': { const f = t('font'), back = Math.round(Number(p.strength) * 2.55).toString(16).padStart(2, '0'); return el('div', 'dk-caption', [el('span', '', [t('text')], { style: `font-size:${Number(p.size) * 0.18}px;color:${t('colour')};background:${t('back')}${back};${f === 'mono' ? 'font-family:monospace;' : f === 'smallcaps' ? 'font-variant:small-caps;' : ''}${t('edge') === 'shadow' ? 'text-shadow:0 2px 4px #000;' : t('edge') === 'outline' ? 'text-shadow:0 0 2px #000,0 0 2px #000,0 0 2px #000;' : ''}` })]); }
      case 'blank': return el('div', 'dk-blank', [icon(t('icon'), 34), el('p', '', [t('text')])]);
      default: return el('p', 'dk-text dk-bad', [`This version cannot show "${p.part}".`]);
    }
  }
  /** Bars, and over them a line with a scale of its own. What a bar stands for is told under the pointer; at rest, the highest. */
  private bars(bars: Bar[], most: number, scales: { name: string; most: string }[]): HTMLElement {
    const top = Math.max(...bars.map((b) => b.value), 1e-9), high = Math.max(...bars.map((b) => b.line ?? 0), 1e-9), n = bars.length, said = el('p', 'dk-text dk-quiet', [this.word('most', bars[most]?.said)]);
    const plot = el('div', 'dk-plot', bars.map((b, i) => { const c = el('span', 'dk-col', [el('i', '', [], { style: `height:${(b.value / top) * 100}%` })], { tabindex: 0, 'aria-label': b.said }); const tell = () => { said.textContent = b.said; plot.querySelector('.dk-at')?.classList.remove('dk-at'); c.classList.add('dk-at'); }; c.addEventListener('pointerenter', tell); c.addEventListener('focus', tell); if (i === most && !scales.length) c.classList.add('dk-at'); return c; }));
    if (scales.length > 1) {
      // the line stops where nothing was measured
      let d = '', pen = false; bars.forEach((b, i) => { if (b.line == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${(((i + 0.5) / n) * 100).toFixed(2)} ${(100 - (b.line / high) * 96).toFixed(2)}`; pen = true; });
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 100 100'); s.setAttribute('preserveAspectRatio', 'none'); s.innerHTML = `<path d="${d}" vector-effect="non-scaling-stroke"/>`; plot.append(s);
    }
    const step = Math.max(1, Math.ceil(n / 14)), axis = el('div', 'dk-axis', bars.map((b, i) => el('small', '', [i % step ? '' : b.label])));
    return el('div', 'dk-chart', [el('div', 'dk-legend', [said, ...scales.map((x, i) => el('span', '', [el('i', i ? 'dk-l' : 'dk-b'), `${x.name}, ${this.word('up_to', x.most)}`]))]), plot, axis]);
  }
  private heat(p: Part): HTMLElement {
    const cells = p.cells as number[][], words = p.said as string[][], rows = p.rows as string[], [r0, c0] = p.most as [number, number], told = el('p', 'dk-text dk-quiet', [this.word('most', words[r0]?.[c0])]);
    return el('div', 'dk-heat', [told, ...rows.map((r, i) => el('div', 'dk-hours', [el('small', '', [r]), ...cells[i]!.map((v, j) => el('i', '', [], { style: `--v:${v.toFixed(3)}`, onpointerenter: () => { told.textContent = words[i]![j]!; } }))])), el('div', 'dk-axis dk-under', (p.columns as string[]).map((c) => el('small', '', [c])))]);
  }
  private sheet(s: Screen): void {
    const old = document.querySelector<HTMLElement>('.dk-sheet'), text = JSON.stringify(s.sheet ?? null); if (!s.sheet) { old?.remove(); this.last.delete('sheet'); return; }
    if (old && this.last.get('sheet') === text) return; this.last.set('sheet', text); const close = () => this.send(s.sheet!.close), b = s.sheet.button;
    const box = el('aside', 'bt-window dk-sheet', [el('div', 'bt-titlebar', [el('h2', '', [s.sheet.title]), el('span', 'dk-gap'), b ? this.button(b) : null, el('button', 'btn btn-ghost dk-round', [icon('x')], { type: 'button', 'aria-label': this.word('close'), onclick: close })]), el('div', 'bt-body', [...s.sheet.parts, ...(s.sheet.foot ?? [])].map((p) => this.part(p)))], { role: 'dialog', 'aria-label': s.sheet.title });
    if (old) { const at = old.querySelector('.bt-body')?.scrollTop ?? 0; old.replaceWith(box); box.classList.add('dk-still'); box.querySelector('.bt-body')!.scrollTop = at; } else this.host.append(box);
  }
  /** A question the screen has open: it stays until it is answered, and goes when the screen no longer asks. */
  private question(s: Screen): void {
    const text = JSON.stringify(s.asking ?? null); if (this.last.get('asking') === text) return; this.last.set('asking', text); this.host.querySelector(':scope > .dk-asked')?.remove();
    const q = s.asking; if (q) this.ask(q.ask, () => this.send(q.yes), () => this.send(q.no), 'dk-asked');
  }
  private ask(q: Ask, yes: () => void, no: () => void = () => {}, cls = ''): void {
    const go = el('button', `btn ${q.bad ? 'dk-bad' : 'btn-accent'}`, [q.yes], { type: 'button' }) as HTMLButtonElement, f = q.field ? this.input(q.field, (t) => { go.disabled = !t.trim(); }) : null; if (f) go.disabled = !f.value.trim();
    const leave = () => { back.remove(); no(); }; const back = el('div', `bt-backdrop dk-back ${cls}`, [el('div', 'bt-window dk-ask', [q.title ? el('div', 'bt-titlebar', [el('h2', '', [q.title])]) : null, el('div', 'bt-body', [q.text ? el('p', '', [q.text]) : null, f]), el('div', 'bt-footer', [el('button', 'btn', [q.no || this.word('cancel')], { type: 'button', onclick: leave }), go])], { role: 'alertdialog', 'aria-modal': 'true', 'aria-label': q.title || q.text || '' })]);
    go.addEventListener('click', () => { back.remove(); yes(); }); back.addEventListener('click', (e) => { if (e.target === back) leave(); }); this.host.append(back); (f ?? go).focus();
  }
}
