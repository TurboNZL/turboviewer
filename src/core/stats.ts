import { DAY, dayKey, mondayFirst, type Watch } from './model.ts';
import { isUnknownChannel } from './heal.ts';
import { knownKind, type Known } from './kinds.ts';

/** `id` is the video id or channel key the row stands for. */
export interface TopRow { key: string; label: string; sub: string; plays: number; ms: number; videoId: string | null; channelId: string | null; pic?: string }
export interface Streak { days: number; from: string; to: string; running: boolean }
export interface Range { from?: number; to?: number }

export interface Stats {
  plays: number;
  /** time watched, from exact watches only */
  ms: number;
  exactPlays: number;
  estimatedPlays: number;
  distinctVideos: number;
  distinctChannels: number;
  daysActive: number;
  /** days from the first to the last watch in range */
  days: number;
  avgMsPerDay: number;
  longestStreak: { days: number; from: string | null; to: string | null };
  currentStreak: number;
  streaks: Streak[];
  firstTs: number | null;
  lastTs: number | null;
  first: { videoId: string; title: string; channel: string } | null;
  topVideos: TopRow[];
  topChannels: TopRow[];
  /** Twitch: the categories (games) of watches that carry one; empty when none do */
  topCategories: TopRow[];
  /** milliseconds per hour of the day (exact watches), local time */
  byHour: number[];
  /** watches per weekday, Monday first (all watches) */
  byWeekday: number[];
  /** weekday x hour, watches (all watches) */
  clock: number[][];
  /** 'YYYY-MM-DD' -> ms (exact watches) */
  byDay: Map<string, number>;
  /** 'YYYY-MM-DD' -> watches (all watches) */
  playsByDay: Map<string, number>;
  byMonth: { month: string; ms: number; plays: number; newChannels: number }[];
  /** `unchecked`: imported, and nobody asked YouTube yet what it was; `gone`: asked, but the video is no longer there */
  kinds: Record<Known, { plays: number; ms: number }>;
  devices: { name: string; plays: number }[];
  sessions: { count: number; longestMs: number; avgMs: number };
  onThisDay: { year: number; plays: number; top: string | null; topPlays: number }[];
}

function top(map: Map<string, TopRow>, by: 'plays' | 'ms', n: number): TopRow[] {
  return [...map.values()].sort((a, b) => b[by] - a[by] || b.plays - a.plays || b.ms - a.ms).slice(0, n);
}

/** Watches that count: exact ones need at least `minMs` watched, estimated (Takeout) ones always count. Inside `range`. */
export function select(all: Watch[], range: Range = {}, minMs = 0): Watch[] {
  return all.filter((w) => (!w.exact || w.ms >= minMs) && (range.from === undefined || w.ts >= range.from) && (range.to === undefined || w.ts < range.to));
}

export const channelKey = (w: Pick<Watch, 'channelId' | 'channel'>) => (w.channelId ? `c:${w.channelId}` : `n:${w.channel.toLowerCase()}`);

/** Everything the stats page shows. Pure, so it is tested. `now` is only used for the running streak and "on this day". */
export function computeStats(all: Watch[], range: Range = {}, o: { minMs?: number; now?: number; topN?: number } = {}): Stats {
  const minMs = o.minMs ?? 0, n = o.topN ?? 50, now = o.now ?? Date.now();
  const rows = select(all, range, minMs).sort((a, b) => a.ts - b.ts);
  const videos = new Map<string, TopRow>(), channels = new Map<string, TopRow>(), cats = new Map<string, TopRow>();
  const byHour = Array<number>(24).fill(0), byWeekday = Array<number>(7).fill(0);
  const clock = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const byDay = new Map<string, number>(), playsByDay = new Map<string, number>(), months = new Map<string, { ms: number; plays: number; newChannels: number }>();
  const devices = new Map<string, number>();
  const kinds = { video: { plays: 0, ms: 0 }, short: { plays: 0, ms: 0 }, live: { plays: 0, ms: 0 }, unchecked: { plays: 0, ms: 0 }, gone: { plays: 0, ms: 0 } };
  // a channel is "new" in a month when no watch before the range (or earlier in it) was of it
  const seenChannel = new Set<string>(all.filter((w) => range.from !== undefined && w.ts < range.from).map(channelKey));
  // a channel's picture from any watch of it (an imported watch has none of its own, a recorded one of the same channel does)
  const pics = new Map<string, string>();
  for (const w of all) if (w.avatar) pics.set(channelKey(w), w.avatar);
  let ms = 0, exactPlays = 0;
  for (const w of rows) {
    ms += w.ms; if (w.exact) exactPlays++;
    const r = videos.get(w.videoId) ?? { key: w.videoId, label: w.title, sub: w.channel, plays: 0, ms: 0, videoId: w.videoId, channelId: w.channelId };
    r.plays++; r.ms += w.ms; videos.set(w.videoId, r);
    // "Unknown channel" is a gap in the data, not a channel: it is left out of the channel lists and counts
    const ck = channelKey(w), known = !isUnknownChannel(w.channel);
    if (known) { const c = channels.get(ck) ?? { key: ck, label: w.channel, sub: '', plays: 0, ms: 0, videoId: null, channelId: w.channelId }; c.plays++; c.ms += w.ms; if (!c.channelId && w.channelId) c.channelId = w.channelId; const pic = pics.get(ck); if (pic) c.pic = pic; channels.set(ck, c); }
    const is = knownKind(w); kinds[is].plays++; kinds[is].ms += w.ms;
    if (w.category) { const k = w.category.toLowerCase(), c = cats.get(k) ?? { key: k, label: w.category, sub: '', plays: 0, ms: 0, videoId: null, channelId: null }; c.plays++; c.ms += w.ms; cats.set(k, c); }
    const d = new Date(w.ts), wd = mondayFirst(d), h = d.getHours();
    byHour[h] += w.ms; byWeekday[wd]++; clock[wd][h]++;
    const dk = dayKey(w.ts);
    byDay.set(dk, (byDay.get(dk) ?? 0) + w.ms); playsByDay.set(dk, (playsByDay.get(dk) ?? 0) + 1);
    const mk = dk.slice(0, 7), m = months.get(mk) ?? { ms: 0, plays: 0, newChannels: 0 };
    m.ms += w.ms; m.plays++;
    if (known && !seenChannel.has(ck)) { seenChannel.add(ck); m.newChannels++; }
    months.set(mk, m);
    const dev = w.device ?? 'Unknown'; devices.set(dev, (devices.get(dev) ?? 0) + 1);
  }

  // sessions: a gap of 30 minutes between watches ends a session; only exact watches have a start (ts - ms)
  let sessions = 0, longest = 0, total = 0, cur = 0, lastEnd = -Infinity;
  for (const w of rows) {
    if (!w.exact) continue;
    const start = w.ts - w.ms;
    if (start - lastEnd > 30 * 60_000) { if (cur) { sessions++; longest = Math.max(longest, cur); total += cur; } cur = 0; }
    cur += w.ms; lastEnd = w.ts;
  }
  if (cur) { sessions++; longest = Math.max(longest, cur); total += cur; }

  // streaks of days with at least one watch
  const days = [...playsByDay.keys()].sort();
  const next = (k: string) => { const [y, m, d] = k.split('/').map(Number); return dayKey(new Date(y, m - 1, d + 1).getTime()); };
  const prev = (k: string) => { const [y, m, d] = k.split('/').map(Number); return dayKey(new Date(y, m - 1, d - 1).getTime()); };
  let best = { days: 0, from: null as string | null, to: null as string | null }, run = 0, runFrom = '';
  const runs: { days: number; from: string; to: string }[] = [];
  days.forEach((k, i) => {
    if (i > 0 && next(days[i - 1]) === k) run++; else { run = 1; runFrom = k; }
    if (run > best.days) best = { days: run, from: runFrom, to: k };
    if (days[i + 1] !== next(k)) runs.push({ days: run, from: runFrom, to: k });
  });
  let currentStreak = 0;
  if (days.length) {
    let k = dayKey(now);
    if (!playsByDay.has(k)) k = prev(k);
    while (playsByDay.has(k)) { currentStreak++; k = prev(k); }
  }
  const lastDay = days[days.length - 1], runningTo = lastDay && (dayKey(now) === lastDay || prev(dayKey(now)) === lastDay) ? lastDay : '';
  const streaks = runs.filter((r) => r.days >= 2 || r.to === runningTo).sort((a, b) => b.days - a.days || (a.to < b.to ? 1 : -1)).slice(0, 8).map((r) => ({ ...r, running: r.to === runningTo }));

  const first = rows[0]?.ts ?? null, last = rows[rows.length - 1]?.ts ?? null;
  const spanDays = first !== null && last !== null ? Math.max(1, Math.round((Math.max(last, range.to ?? last) - Math.min(first, range.from ?? first)) / DAY)) : 0;

  // the same calendar day in earlier years (all watches, whatever the range)
  const today = new Date(now), byYear = new Map<number, Map<string, number>>();
  for (const w of all) {
    if (w.exact && w.ms < minMs) continue;
    const d = new Date(w.ts);
    if (d.getMonth() === today.getMonth() && d.getDate() === today.getDate() && d.getFullYear() !== today.getFullYear()) {
      const y = byYear.get(d.getFullYear()) ?? new Map<string, number>();
      const k = `${w.title} · ${w.channel}`; y.set(k, (y.get(k) ?? 0) + 1); byYear.set(d.getFullYear(), y);
    }
  }
  const onThisDay = [...byYear.entries()].sort((a, b) => b[0] - a[0]).map(([year, m]) => ({ year, plays: [...m.values()].reduce((a, b) => a + b, 0), top: [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null, topPlays: Math.max(0, ...m.values()) }));

  return {
    plays: rows.length, ms, exactPlays, estimatedPlays: rows.length - exactPlays,
    distinctVideos: videos.size, distinctChannels: channels.size,
    daysActive: playsByDay.size, days: spanDays, avgMsPerDay: spanDays ? ms / spanDays : 0,
    longestStreak: best, currentStreak, streaks, firstTs: first, lastTs: last,
    first: rows[0] ? { videoId: rows[0].videoId, title: rows[0].title, channel: rows[0].channel } : null,
    topVideos: top(videos, 'plays', n), topChannels: top(channels, 'plays', n), topCategories: top(cats, 'plays', n),
    byHour, byWeekday, clock, byDay, playsByDay,
    byMonth: [...months.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([month, v]) => ({ month, ...v })),
    kinds, devices: [...devices.entries()].sort((a, b) => b[1] - a[1]).map(([name, plays]) => ({ name, plays })),
    sessions: { count: sessions, longestMs: longest, avgMs: sessions ? total / sessions : 0 },
    onThisDay,
  };
}

/** Quick ranges like stats.fm's. */
export const RANGES = [
  { id: '4w', label: 'Last 4 weeks' }, { id: '6m', label: 'Last 6 months' }, { id: '1y', label: 'Past year' }, { id: 'ytd', label: 'This year' }, { id: 'all', label: 'Lifetime' },
] as const;
export type RangeId = (typeof RANGES)[number]['id'];
export function rangeFor(id: RangeId, now = Date.now()): Range {
  if (id === '4w') return { from: now - 28 * DAY };
  if (id === '6m') return { from: now - 183 * DAY };
  if (id === '1y') return { from: now - 365 * DAY };
  if (id === 'ytd') return { from: new Date(new Date(now).getFullYear(), 0, 1).getTime() };
  return {};
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export interface SeriesPoint { label: string; full: string; value: number }

/**
 * Watch time over the range as an unbroken series: a point per day up to about three months, otherwise per month, with empty
 * stretches as zero so a gap looks like a gap. The step depends only on the length of the range.
 */
export function timeSeries(s: Pick<Stats, 'byDay' | 'playsByDay' | 'firstTs' | 'lastTs'>, range: Range, now = Date.now(), by: 'ms' | 'plays' = 'ms'): { unit: 'day' | 'month'; points: SeriesPoint[] } {
  if (s.firstTs === null) return { unit: 'month', points: [] };
  const src = by === 'ms' ? s.byDay : s.playsByDay;
  const start = new Date(range.from ?? s.firstTs), end = new Date(Math.max(start.getTime(), range.to !== undefined ? range.to - 1 : Math.max(now, s.lastTs ?? now)));
  const spanDays = Math.round((end.getTime() - start.getTime()) / DAY) + 1;
  const points: SeriesPoint[] = [];
  if (spanDays <= 92) {
    const cross = start.getFullYear() !== end.getFullYear();
    for (let d = new Date(start.getFullYear(), start.getMonth(), start.getDate()); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      points.push({ label: `${d.getDate()} ${MONTHS[d.getMonth()]}${cross ? ` ${String(d.getFullYear()).slice(2)}` : ''}`, full: d.toDateString(), value: src.get(dayKey(d.getTime())) ?? 0 });
    }
    return { unit: 'day', points };
  }
  const per = new Map<string, number>();
  for (const [k, v] of src) per.set(k.slice(0, 7), (per.get(k.slice(0, 7)) ?? 0) + v);
  for (let y = start.getFullYear(), m = start.getMonth(); y < end.getFullYear() || (y === end.getFullYear() && m <= end.getMonth());) {
    points.push({ label: `${MONTHS[m]} ${String(y).slice(2)}`, full: `${MONTHS[m]} ${y}`, value: per.get(`${y}/${String(m + 1).padStart(2, '0')}`) ?? 0 });
    if (++m > 11) { m = 0; y++; }
  }
  return { unit: 'month', points };
}
