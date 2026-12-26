import { knownKind, type Known } from './kinds.ts';
import { DAY, type Watch } from './model.ts';
import { matchesAccount } from './accounts.ts';
import { rangeFor, select, type Range, type RangeId } from './stats.ts';

export type DayPart = 'any' | 'morning' | 'afternoon' | 'evening' | 'night';

/** Everything the stats page can narrow the watches by. The range and minimum length go to the stats maths; the rest is `applyFilter`. */
export interface Filter {
  range: RangeId | 'custom';
  /** custom range, 'YYYY-MM-DD' (local days, both included) */
  from: string;
  to: string;
  /** shortest exact watch that counts, in ms (stats.fm uses 30 s) */
  minMs: number;
  /** what it is known to be (core/kinds.ts); `unchecked` and `gone` are imported watches nobody can call a video */
  kind: 'all' | Known;
  /** YouTube, Twitch or both (a watch with no platform is YouTube's). YouTube alone unless chosen: the two are joined only when asked (owner, 2026-12-15) */
  platform: 'all' | 'youtube' | 'twitch';
  source: 'all' | Watch['source'];
  dayPart: DayPart;
  days: 'all' | 'weekdays' | 'weekends';
  /** 'all', an account label, or NO_ACCOUNT */
  account: string;
  /** words that must appear in the title or channel */
  text: string;
}

export const DEFAULT_FILTER: Filter = { range: 'all', from: '', to: '', minMs: 30_000, kind: 'all', platform: 'youtube', source: 'all', dayPart: 'any', days: 'all', account: 'all', text: '' };

const localDay = (s: string): number | null => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : null; };

export function filterRange(f: Filter, now = Date.now()): Range {
  if (f.range !== 'custom') return rangeFor(f.range, now);
  const from = localDay(f.from), to = localDay(f.to);
  return { ...(from !== null ? { from } : {}), ...(to !== null ? { to: to + DAY } : {}) };
}

const part = (h: number): Exclude<DayPart, 'any'> => (h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'afternoon' : h >= 17 && h < 22 ? 'evening' : 'night');

export const activeCount = (f: Filter) => [f.kind !== 'all', (f.platform ?? 'youtube') !== 'youtube', f.source !== 'all', f.dayPart !== 'any', f.days !== 'all', f.account !== 'all', !!f.text.trim()].filter(Boolean).length;

/** The watches that pass every filter except the range and the minimum length. */
export function applyFilter(all: Watch[], f: Filter): Watch[] {
  const needle = f.text.trim().toLowerCase();
  const plat = f.platform ?? 'youtube';
  if (!activeCount(f) && (plat === 'all' || !all.some((w) => w.platform === 'twitch'))) return all;
  return all.filter((w) => {
    if (f.kind !== 'all' && knownKind(w) !== f.kind) return false;
    if (plat !== 'all' && (w.platform ?? 'youtube') !== plat) return false;
    if (f.source !== 'all' && w.source !== f.source) return false;
    if (!matchesAccount(w, f.account)) return false;
    if (f.dayPart !== 'any' || f.days !== 'all') {
      const d = new Date(w.ts);
      if (f.dayPart !== 'any' && part(d.getHours()) !== f.dayPart) return false;
      const weekend = d.getDay() === 0 || d.getDay() === 6;
      if (f.days === 'weekends' ? !weekend : f.days === 'weekdays' ? weekend : false) return false;
    }
    return !needle || `${w.title} ${w.channel}`.toLowerCase().includes(needle);
  });
}

/** Every filter at once: what the history list is built from. */
export function filterWatches(all: Watch[], f: Filter, now = Date.now()): Watch[] {
  return select(applyFilter(all, f), filterRange(f, now), f.minMs);
}
