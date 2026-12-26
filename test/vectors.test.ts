import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { synth } from './fixtures/synth.mjs';
import type { Watch } from '../src/core/model.ts';
import { computeStats, timeSeries } from '../src/core/stats.ts';
import { computeInsights } from '../src/core/insights.ts';
import { DEFAULT_FILTER, applyFilter, filterRange, filterWatches, type Filter } from '../src/core/filter.ts';
import { dropTakeoutTwins, parseTakeout } from '../src/core/takeout.ts';
import { groupImports, importIdFor, upsertImport, visibleWatches, type ImportInfo } from '../src/core/imports.ts';
import { healChannels } from '../src/core/heal.ts';
import { listAccounts } from '../src/core/accounts.ts';
import { mergeWatches } from '../src/core/backup.ts';
import { applySaid, readAnswer, toAsk, type Said } from '../src/core/kinds.ts';
import { channelsToCheck } from '../src/core/avatar-repair.ts';

/**
 * The answers this code gives, written down: the Rust core (native/core/tests/vectors.rs) has to give the same ones, so the two cannot drift apart. After a
 * rule is changed on purpose: UPDATE_VECTORS=1 pnpm test, then change the core until its test passes. A made-up history, in Auckland (summer time included).
 */
process.env.TZ = 'Pacific/Auckland';
const FILE = new URL('../native/core/tests/vectors.json', import.meta.url);

function build(): unknown {
  const s = synth({ exactDays: 210, takeoutDays: 330 }), now = s.now as number;
  const recorded = (s.exact as Watch[]).map((w, i): Watch => ({ ...w,
    ...(i % 17 === 0 ? { channel: 'Unknown channel', channelId: null } : {}), ...(i % 23 === 0 ? { account: 'Work' } : i % 29 === 0 ? { account: 'älter' } : {}),
    ...(i % 31 === 0 ? { platform: 'twitch' as const, videoId: 'tw:someone', channelId: 'tw:someone', channel: 'Someone', kind: 'live' as const, category: i % 2 ? 'Chess' : 'chess' } : {}),
    ...(i % 13 === 0 && w.channelId ? { avatar: `https://yt3.ggpht.com/${w.channelId}` } : {}), ...(i % 41 === 0 ? { ms: w.ms + 0.5 } : {}) }));
  const id = importIdFor('watch-history.json', 123_456), tk = parseTakeout(s.takeoutEntries, 'Takeout import', id);
  // some imported watches are the same as recorded ones, and one file is hidden
  const twins = recorded.slice(40, 60).map((w): Watch => ({ ...tk.watches[0]!, id: 'twin-' + w.id, ts: w.ts - w.ms, videoId: w.videoId }));
  const other = tk.watches.slice(0, 40).map((w, i): Watch => ({ ...w, id: 'o' + i, importId: 'imp-other' })), old = tk.watches.slice(40, 50).map(({ importId: _x, ...w }, i): Watch => ({ ...w, id: 'e' + i, account: 'Old' }));
  const infos: ImportInfo[] = upsertImport([{ id: 'imp-other', name: 'other.json', at: now - 5e9, kind: 'takeout', hidden: true, account: 'B' }], { id, name: 'watch-history.json', at: now, kind: 'takeout' });
  const all = dropTakeoutTwins([...recorded, ...tk.watches, ...twins, ...other, ...old]).sort((a, b) => a.ts - b.ts), vis = visibleWatches(all, infos);
  // what YouTube says about them, in its own words: a stream, a Short, a video, a removed one, and no answer at all; every other video was asked before
  const ids = toAsk(all).slice(0, 200), answers = Object.fromEntries(ids.map((x, i): [string, unknown] => [x, i % 11 === 0 ? { playabilityStatus: { status: 'ERROR' } } : i % 13 === 0 ? { playabilityStatus: { status: 'LOGIN_REQUIRED' } }
    : { playabilityStatus: { status: 'UNPLAYABLE' }, videoDetails: { videoId: x, lengthSeconds: String(i % 7 ? 20 + i * 3 : 0), channelId: `UC${String(i % 9).repeat(22)}`, isLiveContent: i % 7 === 0, author: `Asked ${i % 9}` }, microformat: { playerMicroformatRenderer: { isShortsEligible: i % 3 === 0 } } }]));
  const said = Object.fromEntries(ids.flatMap((x): [string, Said][] => { const r = readAnswer(answers[x]); return r ? [[x, r]] : []; })), told = applySaid(all, said), byId = new Map(told.map((w) => [w.id, w]));
  const now2 = all.map((w) => byId.get(w.id) ?? w), later = [...now2, ...told.slice(0, 5).map(({ asked: _a, ...w }): Watch => ({ ...w, id: 'again-' + w.id, ts: w.ts + 9e7, kind: 'video', length: null }))].sort((a, b) => a.ts - b.ts), F = { ...DEFAULT_FILTER, minMs: 0 }, seen = visibleWatches(now2, infos);
  const asked = { answers, changed: told, left: toAsk(now2).length, kinds: computeStats(applyFilter(seen, F), {}, { minMs: 0, now }).kinds, shorts: computeInsights(applyFilter(seen, F), {}, { minMs: 0, now }).find((x) => x.id === 'shorts') ?? null,
    counts: Object.fromEntries((['video', 'short', 'live', 'unchecked', 'gone'] as const).map((kind) => [kind, filterWatches(seen, { ...F, kind }, now).length])), later, healed: healChannels(later) };
  const f = (p: Partial<Filter>): Filter => ({ ...DEFAULT_FILTER, ...p });
  const filters: Record<string, Filter> = { all: f({}), everything: f({ platform: 'all', minMs: 0 }), month: f({ range: '4w' }), half: f({ range: '6m', minMs: 60_000 }), year: f({ range: 'ytd', platform: 'all' }), custom: f({ range: 'custom', from: '2026-09-20', to: '2026-10-05', minMs: 0 }), twitch: f({ platform: 'twitch' }),
    nights: f({ dayPart: 'night', minMs: 0 }), weekends: f({ days: 'weekends', kind: 'short' }), words: f({ text: ' LO-FI ' }), work: f({ account: 'Work' }), none: f({ account: '~none', source: 'takeout' }), empty: f({ text: 'nothing has this' }) };
  const cases = Object.fromEntries(Object.entries(filters).map(([k, flt]) => {
    const range = filterRange(flt, now), st = computeStats(applyFilter(vis, flt), range, { minMs: flt.minMs, now }), by = st.ms > 0 ? 'ms' : 'plays';
    const h = filterWatches(vis, flt, now).sort((a, b) => a.ts - b.ts).reverse();
    return [k, { filter: flt, stats: { ...st, byDay: Object.fromEntries(st.byDay), playsByDay: Object.fromEntries(st.playsByDay) }, series: timeSeries(st, range, now, by), insights: computeInsights(applyFilter(vis, flt), range, { minMs: 0, now }), history: { total: h.length, ids: h.slice(0, 30).map((w) => w.id) } }];
  }));
  const tz: [number, number][] = []; let last = NaN;
  for (let t = now - 900 * 864e5; t < now + 864e5; t += 36e5) { const o = -new Date(t).getTimezoneOffset() * 6e4; if (o !== last) { tz.push([t, o]); last = o; } }
  const merged = mergeWatches(all.slice(0, 700).map((w, i) => (i % 50 === 0 && w.exact ? { ...w, ms: w.ms / 2 } : w)), all.slice(300));
  return { now, tz, takeout: { entries: s.takeoutEntries, name: 'watch-history.json', size: 123_456, id, watches: tk.watches, skipped: tk.skipped, total: tk.total }, watches: all, imports: infos, cases, groups: groupImports(all, infos), accounts: listAccounts(all), healed: healChannels(all), toAsk: toAsk(all), asked, channelsToCheck: channelsToCheck(all, {}),
    merge: { added: merged.added, count: merged.merged.length, ms: merged.merged.reduce((a, w) => a + w.ms, 0) } };
}

describe('the answers the Rust core must give too', () => {
  it('have not changed', () => {
    const now = JSON.parse(JSON.stringify(build())) as unknown;
    if (process.env.UPDATE_VECTORS) writeFileSync(FILE, JSON.stringify(now));
    expect(now).toEqual(JSON.parse(readFileSync(FILE, 'utf8')));
  });
});
