import { expect, test } from 'vitest';
import { learner, type Learning } from '../src/extension/learn.ts';

/** A core that has `ids` to ask about, a YouTube that answers with `status`, and a clock that does not wait. */
function made(ids: string[], status: () => number, more: Partial<Learning> = {}) {
  const left = [...ids], asked: string[] = [], meta: Record<string, unknown> = {}, waits: number[] = [];
  const on: Learning = {
    core: async (name, a) => {
      if (name === 'toAsk') return { ids: left.slice(0, 8), left: left.length, how: { url: 'https://www.youtube.com/x', mask: 'm', body: { context: {} } } };
      if (name === 'said') { for (const id of Object.keys(a.answers as object)) left.splice(left.indexOf(id), 1); return { stop: false }; }
      if (name === 'toCheck') return { channels: ['c1', 'c2'] };
      return {};
    },
    get: async <T,>(k: string, d: T) => (meta[k] ?? d) as T, set: async (k, v) => { meta[k] = v; },
    fetch: (async (_u: string, o?: RequestInit) => { if (o?.body) asked.push((JSON.parse(String(o.body)) as { videoId: string }).videoId); return new Response('{}', { status: status() }); }) as typeof fetch,
    wait: async (ms) => { waits.push(ms); }, told: () => {}, picture: async () => 'https://yt3.ggpht.com/x', ...more,
  };
  return { l: learner(on), asked, meta, waits, left };
}
const ids = Array.from({ length: 20 }, (_, i) => `video-${i}`);

test('every video is asked about once, in the order given, also when started twice', async () => {
  const m = made(ids, () => 200); await Promise.all([m.l.kinds(), m.l.kinds()]); expect(m.asked).toEqual(ids); expect(m.l.facts().asking).toBe('');
});
test('"slow down" leaves YouTube alone for an hour and keeps the place', async () => {
  let n = 0; const m = made(ids, () => 429, { wait: async () => { if (++n > 2) m.l.stopKinds(); } }); await m.l.kinds();
  expect(m.asked.length).toBe(8); expect(m.left.length).toBe(20); expect(Number(m.meta.askWait) - Date.now()).toBeGreaterThan(3_500_000);
});
test('stopped, it stops after what is under way, and goes on from there', async () => {
  let stop = true; const m = made(ids, () => 200, { wait: async () => { if (stop) m.l.stopKinds(); } }); await m.l.kinds(); expect(m.asked.length).toBe(8);
  stop = false; await m.l.kinds(); expect(m.asked).toEqual(ids);
});
test('the person’s own Stop holds the next time too', async () => { const m = made(ids, () => 200); m.meta.askOff = true; await m.l.kinds(); expect(m.asked).toEqual([]); });
test('pictures are kept as they are found', async () => { const m = made([], () => 200); await m.l.pictures(); expect(m.meta.avatarChecks).toEqual({ c1: 'https://yt3.ggpht.com/x', c2: 'https://yt3.ggpht.com/x' }); });
