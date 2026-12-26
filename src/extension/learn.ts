/**
 * What YouTube knows and Google's file does not: what an imported watch was, and the channels' pictures. The rules (native/core) say what to ask and what an answer
 * means; this only does the asking, for as long as the browser is open: newest first, a few at a time, once per video, and it goes on where it was. History.kt is
 * the same for the phone. It runs in the background, so several open pages never ask twice.
 */
type Rec = Record<string, unknown>;
export interface Learning {
  core: (name: string, args: Rec) => Promise<Rec | null>;
  get: <T>(key: string, otherwise: T) => Promise<T>; set: (key: string, value: unknown) => Promise<void>;
  fetch: typeof fetch; wait: (ms: number) => Promise<void>;
  /** Something the pages show is different now. `history`: also what was watched. */
  told: (history: boolean) => void;
  picture: (page: Response) => Promise<string>;
}
export interface Learner { facts: () => { asking: string; checking: string }; kinds: () => Promise<void>; pictures: () => Promise<void>; stopKinds: () => void; stopPictures: () => void }
const HOUR = 3_600_000;
class Refused extends Error {}

export function learner(on: Learning): Learner {
  let asking = '', checking = '', busyKinds = false, busyPics = false, stopKinds = false, stopPics = false;
  const say = (a: string) => { if (a !== asking) { asking = a; on.told(false); } };

  async function ask(id: string, how: { url: string; mask: string; body: Rec }): Promise<unknown> {
    const r = await on.fetch(how.url, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', 'X-Goog-FieldMask': how.mask }, body: JSON.stringify({ ...how.body, videoId: id }) });
    if (r.status >= 500) throw new Error(`YouTube answered ${r.status}`); if (!r.ok) throw new Refused(`YouTube answered ${r.status}`);
    return r.json().catch(() => { throw new Refused('YouTube sent something else'); });
  }
  async function kinds(): Promise<void> {
    stopKinds = false; if (busyKinds) return; busyKinds = true; let n = 0; // one that was stopped a moment ago simply goes on
    try {
      while (!stopKinds && !(await on.get('askOff', false))) {
        const until = await on.get('askWait', 0), now = Date.now(); if (until > now) { say('wait'); await on.wait(Math.min(until - now, 60_000)); continue; }
        const next = await on.core('toAsk', { limit: 8 }); if (!next) break; const ids = next.ids as string[]; if (!ids.length) break;
        say('on');
        let got: Record<string, unknown> | null;
        try { got = Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await ask(id, next.how as { url: string; mask: string; body: Rec })]))); }
        catch (e) { if (!(e instanceof Refused)) { say('offline'); await on.wait(60_000); continue; } got = null; }
        // a plain "slow down", or no answer about any of them: YouTube is left alone for an hour
        if (!got || (await on.core('said', { answers: got }))?.stop) { await on.set('askWait', Date.now() + HOUR); continue; }
        on.told(++n % 10 === 0); await on.wait(1200);
      }
      if (n) { await on.core('heal', {}); on.told(true); }
    } finally { busyKinds = false; asking = ''; on.told(false); }
  }
  async function pictures(): Promise<void> {
    stopPics = false; if (busyPics) return; busyPics = true; const known = await on.get<Record<string, string>>('avatarChecks', {});
    try {
      const all = ((await on.core('toCheck', { pics: known }))?.channels ?? []) as string[];
      for (let i = 0; i < all.length && !stopPics; i += 8) {
        checking = `Pictures: ${i.toLocaleString('en')} of ${all.length.toLocaleString('en')} channels`; on.told(false);
        const part = all.slice(i, i + 8), found = await Promise.all(part.map(async (id) => {
          const r = await on.fetch(`https://www.youtube.com/channel/${id}`, { credentials: 'omit' }); if (r.status === 429 || r.status >= 500) throw new Refused(`YouTube answered ${r.status}`); return r.ok ? on.picture(r) : '';
        }));
        part.forEach((id, k) => { known[id] = found[k]!; }); await on.set('avatarChecks', known); await on.wait(1500);
      }
    } catch { /* it goes on from here the next time */ } finally { busyPics = false; checking = ''; await on.core('heal', { shorts: await on.get('shortChecks', {}), pics: known }).catch(() => null); on.told(true); }
  }
  return { facts: () => ({ asking, checking }), kinds, pictures, stopKinds: () => { stopKinds = true; say(''); }, stopPictures: () => { stopPics = true; } };
}
