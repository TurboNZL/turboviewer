/**
 * The lasting line to the helper (native/helper, version 7 and newer), held by the background: the history lives in the helper's file, and while the line is
 * open the helper listens on the home network for the person's phone. Every message has a number `n`, and its answer the same one; a long answer comes in parts.
 */
import type { Watch } from '../core/model.ts';

export interface Line { postMessage: (m: unknown) => void; disconnect: () => void; onMessage: { addListener: (f: (m: unknown) => void) => void }; onDisconnect: { addListener: (f: () => void) => void } }
/** The browser's own database, as it was before the history moved. */
export interface Local { all: () => Promise<Watch[]>; get: <T>(k: string, d: T) => Promise<T>; set: (k: string, v: unknown) => Promise<void>; remove: (ids: string[]) => Promise<void>; clear: () => Promise<void> }
export interface Helper {
  /** Whether the history is in the helper's file. The first call moves it there when it can. */
  moved: () => Promise<boolean>;
  all: () => Promise<Watch[]>; put: (l: Watch[]) => Promise<void>; remove: (ids: string[]) => Promise<void>; clear: () => Promise<void>;
  get: <T>(k: string, d: T) => Promise<T>; set: (k: string, v: unknown) => Promise<void>;
  /** Asks the rules (native/core) something; they run in the helper, on the file. */
  core: (name: string, args: Rec) => Promise<Rec>;
  sync: (id: string) => Promise<{ added: number; name: string }>; address: () => Promise<string>;
}
/** What belongs to the history or to this computer, not to one browser; the rest of the settings stays with the browser. */
export const SHARED = ['imports', 'avatarChecks', 'shortChecks', 'profiles', 'pairedDevices', 'linkId'];
type Rec = Record<string, unknown>;
const MOVED = 'historyMoved', OUTBOX = 'outbox', FEW = 1000;

/** Two browsers may each have had some of it: what the file has stays, what is new is added. */
export function joined(key: string, file: unknown, mine: unknown): unknown {
  if (file == null) return mine; if (mine == null) return file;
  if (key === 'imports') return Array.isArray(file) && Array.isArray(mine) ? [...file, ...(mine as Rec[]).filter((i) => !(file as Rec[]).some((f) => f.id === i.id))] : file;
  if (key === 'profiles') return Array.isArray(file) && Array.isArray(mine) ? [...new Set([...file, ...mine])] : file;
  // a phone knows this computer by the id the file has; one that was paired with this browser's own id has to be paired once more (it stays in the list, without its key)
  if (key === 'pairedDevices') return Array.isArray(file) && Array.isArray(mine) ? [...file, ...(mine as Rec[]).filter((p) => !(file as Rec[]).some((f) => f.id === p.id)).map(({ key: _, ...p }) => p)] : file;
  if (key === 'avatarChecks' || key === 'shortChecks') return { ...(mine as Rec), ...(file as Rec) };
  return file;
}

export function helperLine(open: () => Line, local: Local, on: { changed: () => void; error?: () => string | undefined }): Helper {
  let line: Line | null = null, ready: Promise<number> | null = null, n = 0, moving: Promise<boolean> | null = null, queue: Promise<unknown> = Promise.resolve(), called = 'A computer';
  const waiting = new Map<number, { yes: (v: Rec) => void; no: (e: Error) => void; parts: string[]; timer: ReturnType<typeof setTimeout> }>();
  // the history as last read, so that a watch every few seconds does not mean reading everything again. `stamp`: [changes by others, changes on this line]
  let kept: { list: Watch[]; stamp: [number, number] } | null = null;

  const drop = (why: string) => { line = null; ready = null; kept = null; for (const [k, w] of waiting) { waiting.delete(k); clearTimeout(w.timer); w.no(new Error(why)); } };
  const raw = (m: Rec, ms = 60_000): Promise<Rec> => new Promise((yes, no) => {
    const id = ++n; const timer = setTimeout(() => { waiting.delete(id); no(new Error('TurboViewer’s helper did not answer.')); }, ms);
    waiting.set(id, { yes, no, parts: [], timer });
    try { line!.postMessage({ ...m, n: id }); } catch (e) { waiting.delete(id); clearTimeout(timer); no(e as Error); }
  });
  /** Opens the line when it is closed; resolves to the helper's version. */
  const connect = (): Promise<number> => (ready ??= (async () => {
    await null; // so that a failure below clears `ready` after it was set
    let l: Line; try { l = open(); } catch (e) { ready = null; throw e; }
    line = l;
    l.onDisconnect.addListener(() => { if (line === l) drop(on.error?.() || 'TurboViewer’s helper stopped.'); });
    l.onMessage.addListener((x) => {
      let m = x as Rec;
      if (m.type === 'changed') { kept = null; on.changed(); return; }
      const w = waiting.get(Number(m.n)); if (!w) return;
      if (m.type === 'part') { w.parts[Number(m.i)] = String(m.data); if (Number(m.i) + 1 < Number(m.of)) return; m = JSON.parse(w.parts.join('')) as Rec; }
      waiting.delete(Number(m.n)); clearTimeout(w.timer); if (m.type === 'error') w.no(new Error(String(m.msg))); else w.yes(m);
    });
    try {
      const h = await raw({ type: 'hello' }, 10_000), v = Number(h.helper) || 0;
      called = [h.browser, h.distro].filter(Boolean).join(' on ') || called;
      if (v >= 7 && (await local.get(MOVED, 0))) void stay(); return v;
    } catch (e) { ready = null; throw e; }
  })());
  /** The helper listens for linked devices and goes round them for as long as the line is open. */
  const stay = async (): Promise<unknown> => raw({ type: 'stay', name: await local.get('device', '') || called }).catch(() => undefined);
  const db = async <T>(op: string, ...args: unknown[]): Promise<T> => { await connect(); return (await raw({ type: 'db', op, args })).value as T; };
  /** One after the other: writes and the reads that decide what is written never overlap. */
  const turn = <T>(f: () => Promise<T>): Promise<T> => { const r = queue.then(f, f); queue = r.catch(() => undefined); return r; };
  const get = async (k: string): Promise<unknown> => (await db<{ value: unknown }>('getMeta', k)).value;

  async function copyIn(): Promise<void> {
    const list = await local.all();
    for (let i = 0; i < list.length; i += FEW) await db('moveIn', list.slice(i, i + FEW));
    for (let i = 0; i < list.length; i += FEW) {
      const gone = await db<string[]>('missing', list.slice(i, i + FEW).map((w) => [w.id, w.ms]));
      if (gone.length) throw new Error(`${gone.length} watches did not arrive in the helper’s file; the history stays in the browser.`);
    }
  }
  async function move(): Promise<boolean> {
    if (await local.get(MOVED, 0)) return true;
    let v = 0; try { v = await connect(); } catch { return false; }
    if (v < 7) { line?.disconnect(); drop('An older helper.'); return false; } // everything stays as it was
    try {
      await copyIn();
      for (const k of SHARED) { const mine = await local.get<unknown>(k, null); if (mine === null) continue; const file = await get(k), next = joined(k, file, mine); if (JSON.stringify(next) !== JSON.stringify(file)) await db('setMeta', k, next); }
      await local.set(MOVED, Date.now()); await local.set('moveProblem', ''); void stay(); return true;
    } catch (e) { await local.set('moveProblem', (e as Error).message); return false; }
  }
  /** Asked again after a failure (the next call), never twice at once. */
  const moved = (): Promise<boolean> => (moving ??= move().then((ok) => { if (!ok) setTimeout(() => { moving = null; }, 600_000); return ok; }, (e) => { moving = null; throw e; }));

  /** Watches recorded while the helper was away. */
  async function flush(): Promise<void> {
    const out = await local.get<Watch[]>(OUTBOX, []); if (!out.length) return;
    await db('moveIn', out); await local.set(OUTBOX, []); kept = null;
  }
  const stamp = () => db<[number, number]>('stamp');
  /** After a write of ours: the list kept here stays good when nobody else wrote. */
  async function wrote(f: (l: Watch[]) => void): Promise<void> {
    if (!kept) return; const s = await stamp();
    if (s[0] === kept.stamp[0] && s[1] === kept.stamp[1] + 1) { f(kept.list); kept.stamp = s; } else kept = null;
  }
  return {
    moved,
    all: () => turn(async () => {
      await flush(); const s = await stamp(); if (kept && kept.stamp[0] === s[0] && kept.stamp[1] === s[1]) return [...kept.list];
      const list: Watch[] = []; let at: unknown = null; do { const p: { items: Watch[]; next: unknown } = await db('watchesPage', at); list.push(...p.items); at = p.next; } while (at);
      const e = await stamp(); kept = e[0] === s[0] && e[1] === s[1] ? { list, stamp: e } : null; return [...list];
    }),
    put: (l) => turn(async () => {
      if (!l.length) return;
      try { await flush(); for (let i = 0; i < l.length; i += FEW) { const some = l.slice(i, i + FEW); await db('putWatches', some); await wrote((all) => { for (const w of some) { const at = all.findIndex((x) => x.id === w.id); if (at >= 0) all[at] = w; else { all.push(w); all.sort((a, b) => a.ts - b.ts); } } }); } }
      catch (e) { // a recorder's watch is kept here until the helper is back; an import says what went wrong
        if (l.length > 20) throw e; const ids = new Set(l.map((w) => w.id)); await local.set(OUTBOX, [...(await local.get<Watch[]>(OUTBOX, [])).filter((w) => !ids.has(w.id)), ...l]);
      }
    }),
    // what the person deletes also goes from the copy the browser still has
    remove: (ids) => turn(async () => { await db('removeWatches', ids); const s = new Set(ids); await wrote((all) => { for (let i = all.length; i--;) if (s.has(all[i]!.id)) all.splice(i, 1); }); await local.remove(ids); const out = await local.get<Watch[]>(OUTBOX, []); if (out.length) await local.set(OUTBOX, out.filter((w) => !s.has(w.id))); }),
    clear: () => turn(async () => { await db('clearWatches'); kept = null; await local.clear(); await local.set(OUTBOX, []); }),
    get: async <T>(k: string, d: T) => ((await get(k)) ?? d) as T,
    set: async (k, v) => { await db('setMeta', k, v); },
    sync: async (id) => { await connect(); const r = await raw({ type: 'sync', id }, 180_000); kept = null; return { added: Number(r.added) || 0, name: String(r.name ?? '') }; },
    core: (name, args) => turn(async () => { await flush(); return db<Rec>('core', name, args); }),
    address: () => db<string>('address'),
  };
}
