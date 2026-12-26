import { knownKind } from './kinds.ts';
import { DAY, completion, formatDuration, hourLabel, type Watch } from './model.ts';
import { backendMonth, monthKeyLabel } from './dates.ts';
import { channelKey, select, type Range } from './stats.ts';

export interface Insight {
  id: string;
  /** a short label, e.g. "Night owl" */
  title: string;
  /** one sentence a person can read cold */
  text: string;
  /** the headline number, already formatted */
  value: string;
  /** what the insight needs to be trusted: 'exact' = measured by the extension, 'any' = also fine with Takeout imports */
  needs: 'exact' | 'any';
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

interface Group { key: string; label: string; plays: number; ms: number; first: number; last: number; comp: number[]; videoId?: string }

function group(rows: Watch[], by: (w: Watch) => string, label: (w: Watch) => string): Map<string, Group> {
  const m = new Map<string, Group>();
  for (const w of rows) {
    const k = by(w), g = m.get(k) ?? { key: k, label: label(w), plays: 0, ms: 0, first: w.ts, last: w.ts, comp: [], videoId: w.videoId };
    g.plays++; g.ms += w.ms; g.first = Math.min(g.first, w.ts); g.last = Math.max(g.last, w.ts);
    const c = completion(w); if (c !== null) g.comp.push(c);
    m.set(k, g);
  }
  return m;
}
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

/**
 * The "interesting" things hiding in a watch history. Each insight guards itself: it only appears when there is enough data to say
 * something honest, so a small history gives few insights rather than silly ones. Pure and tested.
 */
export function computeInsights(all: Watch[], range: Range = {}, o: { minMs?: number; now?: number } = {}): Insight[] {
  const now = o.now ?? Date.now(), rows = select(all, range, o.minMs ?? 0).sort((a, b) => a.ts - b.ts);
  const exact = rows.filter((w) => w.exact);
  const out: Insight[] = [];
  if (rows.length < 5) return out;

  const channels = group(rows, channelKey, (w) => w.channel);
  const videos = group(rows, (w) => w.videoId, (w) => w.title);
  const totalMs = exact.reduce((a, w) => a + w.ms, 0);

  // 1. completion: how much of a video you usually watch, and who you finish / abandon
  const comps = exact.map(completion).filter((c): c is number => c !== null);
  if (comps.length >= 20) {
    out.push({ id: 'completion', title: 'Finisher or sampler?', value: pct(avg(comps)), needs: 'exact',
      text: `On average you watch ${pct(avg(comps))} of a video before leaving. ${comps.filter((c) => c >= 0.9).length} of ${comps.length} were watched to the end (90% or more).` });
    const cg = [...group(exact.filter((w) => completion(w) !== null), channelKey, (w) => w.channel).values()].filter((g) => g.comp.length >= 5).map((g) => ({ g, c: avg(g.comp) })).sort((a, b) => b.c - a.c);
    if (cg.length >= 2) {
      const hi = cg[0], lo = cg[cg.length - 1];
      out.push({ id: 'completion-channels', title: 'Always finished vs always dropped', value: `${pct(hi.c)} / ${pct(lo.c)}`, needs: 'exact',
        text: `You watch ${pct(hi.c)} of ${hi.g.label}'s videos, but only ${pct(lo.c)} of ${lo.g.label}'s.` });
    }
  }

  // 2. bounce rate: opened, left within 30 seconds
  if (exact.length >= 30) {
    const bounced = exact.filter((w) => w.ms < 30_000).length;
    if (bounced > 0) out.push({ id: 'bounce', title: 'Quick exits', value: pct(bounced / exact.length), needs: 'exact', text: `${plural(bounced, 'video')} (${pct(bounced / exact.length)}) were closed or skipped within 30 seconds.` });
  }

  // 3. rewatches
  const repeats = [...videos.values()].filter((g) => g.plays >= 2);
  if (repeats.length) {
    const share = repeats.reduce((a, g) => a + g.plays - 1, 0) / rows.length, best = repeats.sort((a, b) => b.plays - a.plays)[0];
    if (best.plays >= 3) out.push({ id: 'rewatch', title: 'On repeat', value: `${best.plays}×`, needs: 'any', text: `"${best.label}" is your most rewatched video, played ${best.plays} times. ${pct(share)} of all your watches are repeats.` });
  }

  // 4. shorts vs long form
  const shorts = rows.filter((w) => w.kind === 'short'), known = rows.filter((w) => !['unchecked', 'gone'].includes(knownKind(w))); // of an imported watch nobody asked about, nothing is known
  if (known.length >= 30 && shorts.length) {
    const shortMs = shorts.reduce((a, w) => a + w.ms, 0);
    out.push({ id: 'shorts', title: 'Shorts share', value: pct(shorts.length / known.length), needs: 'any',
      text: `${pct(shorts.length / known.length)} of ${known.length < rows.length ? 'the watches whose kind is known' : 'what you open'} is Shorts${totalMs ? `, but they take only ${pct(shortMs / totalMs)} of your watch time` : ''}.` });
  }

  // 5. sessions and bingeing
  if (exact.length >= 10) {
    let longest = { ms: 0, start: 0, count: 0 }, cur = { ms: 0, start: 0, count: 0 }, lastEnd = -Infinity;
    for (const w of exact) {
      const start = w.ts - w.ms;
      if (start - lastEnd > 30 * 60_000) { if (cur.ms > longest.ms) longest = cur; cur = { ms: 0, start, count: 0 }; }
      cur.ms += w.ms; cur.count++; lastEnd = w.ts;
    }
    if (cur.ms > longest.ms) longest = cur;
    if (longest.ms >= 3_600_000) out.push({ id: 'binge', title: 'Longest binge', value: formatDuration(longest.ms), needs: 'exact', text: `Your longest unbroken session was ${formatDuration(longest.ms)} across ${plural(longest.count, 'video')}, starting ${new Date(longest.start).toDateString()}.` });
  }

  // 6. discovery: new channels
  const firsts = [...channels.values()];
  if (firsts.length >= 10) {
    const byMonth = new Map<string, number>();
    for (const g of firsts) { const k = backendMonth(g.first); byMonth.set(k, (byMonth.get(k) ?? 0) + 1); }
    const [month, count] = [...byMonth.entries()].sort((a, b) => b[1] - a[1])[0];
    const recent = firsts.filter((g) => g.first >= now - 30 * DAY).length;
    out.push({ id: 'discovery', title: 'Rabbit-hole month', value: String(count), needs: 'any',
      text: `${monthKeyLabel(month)} was your big discovery month: ${count} channels you had never watched before. In the last 30 days you met ${plural(recent, 'new channel')}.` });
  }

  // 7. loyalty and concentration
  if (totalMs > 0 && channels.size >= 5) {
    const byTime = [...channels.values()].sort((a, b) => b.ms - a.ms);
    let acc = 0, n = 0;
    for (const g of byTime) { acc += g.ms; n++; if (acc >= totalMs / 2) break; }
    out.push({ id: 'concentration', title: 'Where your time goes', value: String(n), needs: 'exact', text: `Half of your watch time goes to just ${plural(n, 'channel')} out of ${channels.size}. The top one, ${byTime[0].label}, is ${pct(byTime[0].ms / totalMs)} of everything.` });
  }

  // 8. ghosts: channels you used to watch a lot and have dropped
  const spanOk = rows.length && now - rows[0].ts > 180 * DAY;
  if (spanOk) {
    const ghosts = [...channels.values()].filter((g) => g.plays >= 8 && g.last < now - 90 * DAY).sort((a, b) => b.plays - a.plays);
    if (ghosts.length) out.push({ id: 'ghosts', title: 'Channels you drifted from', value: String(ghosts.length), needs: 'any',
      text: `You watched ${ghosts[0].label} ${ghosts[0].plays} times, but not once in the last 90 days.${ghosts.length > 1 ? ` ${ghosts.length - 1} more channels share that fate.` : ''}` });
  }

  // 9. time of day
  const hours = Array<number>(24).fill(0);
  for (const w of rows) hours[new Date(w.ts).getHours()] += w.exact ? w.ms : 60_000; // an unknown watch counts as a minute so Takeout still shows a shape
  const sumH = hours.reduce((a, b) => a + b, 0);
  if (sumH > 0 && rows.length >= 20) {
    const peak = hours.indexOf(Math.max(...hours)), night = (hours[0] + hours[1] + hours[2] + hours[3] + hours[4]) / sumH;
    out.push({ id: 'peak-hour', title: 'Peak hour', value: hourLabel(peak), needs: 'any', text: `You watch most around ${hourLabel(peak)}.${night >= 0.1 ? ` ${pct(night)} of it happens between midnight and 5am.` : ''}` });
    const weekend = rows.filter((w) => [0, 6].includes(new Date(w.ts).getDay())).length / rows.length;
    out.push({ id: 'weekend', title: 'Weekend share', value: pct(weekend), needs: 'any', text: `${pct(weekend)} of your watches are on a weekend; an even spread would be 29%.` });
  }

  // 10. busiest day
  const perDay = new Map<string, { ms: number; plays: number }>();
  for (const w of rows) { const k = new Date(w.ts).toDateString(), d = perDay.get(k) ?? { ms: 0, plays: 0 }; d.ms += w.ms; d.plays++; perDay.set(k, d); }
  if (perDay.size >= 7) {
    const [day, v] = [...perDay.entries()].sort((a, b) => (exact.length ? b[1].ms - a[1].ms : b[1].plays - a[1].plays))[0];
    out.push({ id: 'busiest-day', title: 'Busiest day', value: exact.length ? formatDuration(v.ms) : `${v.plays} videos`, needs: 'any', text: `${day}: ${plural(v.plays, 'video')}${v.ms ? ` and ${formatDuration(v.ms)}` : ''}.` });
  }

  // 11. long videos: length you tolerate
  const lengths = exact.filter((w) => w.length && w.kind === 'video');
  if (lengths.length >= 20) {
    const long = lengths.filter((w) => (w.length ?? 0) >= 3600), longMs = long.reduce((a, w) => a + w.ms, 0);
    if (long.length >= 3) out.push({ id: 'long-form', title: 'Long-form appetite', value: plural(long.length, 'video'), needs: 'exact', text: `${plural(long.length, 'video')} over an hour, which is ${pct(longMs / totalMs)} of your watch time.` });
  }

  // 12. the very first watch (Takeout gives you the oldest)
  const firstW = rows[0];
  out.push({ id: 'first', title: 'Where it started', value: new Date(firstW.ts).getFullYear().toString(), needs: 'any', text: `The first video on record is "${firstW.title}" by ${firstW.channel}, on ${new Date(firstW.ts).toDateString()}.` });

  return out;
}
