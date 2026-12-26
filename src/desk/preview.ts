/** Only for pictures (scripts/desk-preview.mjs): the desktop screens with made-up videos and a made-up history. Nothing here ships. */
import { start } from 'turbothemes';
import { el, icon, Painter, type Screen } from './parts.ts';
import { frame, home, watch, type Card, type Remark } from './views.ts';

const at = new URLSearchParams(location.search), g = globalThis as unknown as { STATS?: Screen };
start({ persist: false, picker: false, appearance: { theme: at.get('theme') ?? 'blue', ui: at.get('ui') ?? 'liquid' } as never, storagePrefix: 'desk-preview', fonts: 'none', source: false, autoUpdate: false });

/** A made-up picture: hills under a sky in one colour family. */
function scene(n: number, w = 640, h = 360): string {
  const hue = (n * 47) % 360, r = (k: number) => ((Math.sin(n * 12.9 + k * 78.2) * 43758.5) % 1 + 1) % 1;
  const hill = (k: number, base: number) => { let d = `M0 ${h}`; for (let i = 0; i <= 8; i++) d += ` L${(i * w) / 8} ${h * (base + 0.16 * r(k * 9 + i))}`; return `${d} L${w} ${h}Z`; };
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue} 55% 22%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360} 70% 62%)"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#a)"/><circle cx="${w * (0.2 + 0.6 * r(1))}" cy="${h * 0.4}" r="${w * 0.08}" fill="hsl(${(hue + 50) % 360} 90% 82%)"/><path d="${hill(2, 0.5)}" fill="hsl(${hue} 40% 34%)"/><path d="${hill(3, 0.64)}" fill="hsl(${hue} 45% 22%)"/><path d="${hill(4, 0.8)}" fill="hsl(${hue} 50% 12%)"/></svg>`)}`;
}
const face = (n: number) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="hsl(${(n * 83) % 360} 55% 45%)"/><circle cx="20" cy="20" r="9" fill="hsl(${(n * 83 + 40) % 360} 80% 80%)"/></svg>`)}`;
const TITLES = ['Crossing a glacier with a folding bike', 'How a lock knows your key', 'One pot, four dinners', 'The quietest room in the country, and what happens after an hour in it', 'Rebuilding a 1978 synthesiser', 'Night trains, ranked by breakfast', 'Why bridges hum', 'A week on a lighthouse', 'Drawing maps of places that do not exist', 'Growing tomatoes on a north balcony', 'The last typewriter workshop', 'Live: harbour camera, all night', 'What tide pools do at 4 in the morning', 'I walked every street in one town', 'Making paper from garden waste', 'The long way to the coast', 'A clock with no hands', 'Slow bread, fast oven', 'Ten kilometres under ice', 'Tuning a bell'];
const WHO = ['Far Side Rides', 'Small Machines', 'Weekday Kitchen', 'Odd Rooms', 'Patch Bay', 'Timetable', 'Span', 'North Light'];
const card = (i: number): Card => ({ id: `made-up-${i}`, title: TITLES[i % 20]!, channel: WHO[i % 8]!, face: face(i % 8), thumb: scene(i + 1), length: `${(i * 7) % 38 + 3}:${String((i * 23) % 60).padStart(2, '0')}`, note: i === 11 ? '1.2K watching' : `${['405K', '1.2M', '38K', '9.1K', '740K'][i % 5]} views · ${['2 days', '5 hours', '3 weeks', '1 year'][i % 4]} ago`, live: i === 11, seen: i === 1 ? 0.4 : i === 6 ? 0.85 : undefined });
const cards = Array.from({ length: 20 }, (_, i) => card(i)), shorts = Array.from({ length: 8 }, (_, i) => ({ ...card(i + 5), thumb: scene(i + 31, 360, 600), note: `${['2.3M', '88K', '410K'][i % 3]} views` }));
const remarks: Remark[] = [['tidewatcher', 'Came for the bike, stayed for the ten minutes about ice.', '2.1K', '14 replies'], ['pocket_atlas', 'The part where the hinge freezes and nobody says anything for a while.', '864', '3 replies'], ['slowlane', 'I have crossed this in summer. It is not the same place.', '310', ''], ['brass.kettle', 'What tyres are those?', '42', '6 replies'], ['nine_oaks', 'Best sound on any outdoor channel.', '27', '']].map(([who, text, likes, replies], i) => ({ who: who!, text: text!, likes: likes!, replies: replies || undefined, face: face(i + 20), when: `${i + 2} days ago`, pinned: !i }));

function player(): HTMLElement {
  const r = el('input', 'bt-range', [], { type: 'range', min: 0, max: 100, value: 34, 'aria-label': 'Seek', style: '--p:34%' }), key = (n: string, l: string) => el('button', 'btn btn-ghost dk-round', [icon(n)], { type: 'button', 'aria-label': l });
  return el('div', 'dk-player', [el('img', '', [], { src: scene(1, 1280, 720), alt: '' }), el('div', 'dk-keys', [r, el('div', 'dk-row', [key('pause', 'Pause'), key('next', 'Next'), key('volume', 'Sound'), el('small', '', ['8:02 / 23:41']), el('span', 'dk-gap'), key('captions', 'Captions'), key('gear', 'Quality and speed'), key('corner', 'Corner player'), key('full', 'Full screen')])])]);
}
const which = at.get('screen') ?? 'home', page = el('main', 'dk-page'), nothing = () => {};
if (which === 'home') page.append(home(cards, shorts, nothing));
else if (which === 'watch') { page.append(watch({ title: TITLES[0]!, channel: WHO[0]!, face: face(0), subs: '612K subscribers', subscribed: false, note: '405K views · 12 Mar 2026', about: 'Four days, one glacier and a bicycle that folds in half. The route, the kit list and the recordings of the ice are below. Filmed in one go with two cameras and no plan for the weather, which had one of its own.', likes: '21K', liked: true, count: '1.4K', time: '8:02', length: '23:41', at: 0.34 }, player(), cards.slice(1, 11), remarks, nothing)); if (at.has('comments')) page.querySelectorAll<HTMLElement>('.bt-pagetab')[1]!.click(); }
else new Painter(page, nothing).draw(g.STATS!);
document.body.append(frame(which === 'watch' ? 'home' : which, page, face(3), nothing));
