/** The screens the core describes, on the computer (Described.kt on the phone): asks for one, sends back what the person did, does the deeds. No words and no rules here. */
import { askCore } from '../extension/db.ts';
import type { Words } from './words.ts';
import { Painter, type Act, type Own, type Screen } from './parts.ts';

/** A page opened from another one: its title, and the way back. */
export interface Back { title: string; run: () => void }
export type Deed = { do: string } & Record<string, unknown>;
export interface Screens { show: (name: string, id?: string, back?: Back) => Promise<void>; refresh: () => Promise<void>; go: (tab: string) => Promise<void>; close: () => void }

/** `facts`: what only the computer knows. `deed`: what belongs to the page. */
export function screens(host: HTMLElement, facts: () => Record<string, unknown>, deed: (d: Deed) => void | Promise<void>, wrong: (text: string) => void, more: { own?: Own; shown?: (name: string, tab: string) => void } = {}): Screens {
  let now: { name: string; id: string } = { name: '', id: '' }, turn: Promise<unknown> = Promise.resolve(); const seen = new Map<string, Screen>();
  const zone = () => { // when the clock's distance to UTC changes: the days and hours of the history are local ones
    const out: [number, number][] = []; let last = NaN; for (let y = 2005, end = Date.now() + 366 * 864e5, t = Date.UTC(y, 0, 1); t < end; t += 6 * 36e5) { const o = -new Date(t).getTimezoneOffset() * 6e4; if (o !== last) { out.push([out.length ? t : 0, o]); last = o; } } return out;
  };
  let told = false;
  const ask = async (name: string, more: Record<string, unknown>) => { if (!told) { await askCore('tz', { tz: zone() }); paint.says ??= (await askCore('words')) as unknown as Words ?? undefined; told = true; } const r = await askCore(name, { ...more, app: facts() }); if (!r) throw new Error('TurboViewer’s helper is not there.'); return r; };
  const next = <T>(f: () => Promise<T>) => { const r = turn.then(f, f); turn = r.catch((e: Error) => { told = false; wrong(e.message); }); return r; };
  const paint = new Painter(host, (a, value, fields) => { void next(async () => {
    const at = { ...now }, r = await ask('act', { ...at, act: a.act, of: a.of, value, fields }); for (const d of r.deeds as Deed[]) await deed(d); await draw(at);
  }).catch(() => undefined); }, more.own);
  const draw = async (at: { name: string; id: string }) => { const s = await ask('screen', at) as unknown as Screen; seen.set(`${at.name} ${at.id}`, s); if (at.name === now.name && at.id === now.id) { paint.draw(s); more.shown?.(at.name, s.places?.at ?? ''); } };
  return {
    show: (name, id = '', back) => { now = { name, id }; paint.back = back; paint.packed = name === 'settings'; const s = seen.get(`${name} ${id}`); if (s) paint.draw(s); return next(() => draw(now)).catch(() => undefined); },
    // a place within the screen that was asked for from outside (a link, the address)
    go: (tab) => next(async () => { await ask('act', { ...now, act: 'tab', value: tab, fields: {} }); await draw(now); }).catch(() => undefined),
    close: () => paint.close(),
    refresh: () => (now.name ? next(() => draw(now)).catch(() => undefined) : Promise.resolve()),
  };
}
export type { Act };
