import type { Watch } from '../core/model.ts';
import { embed } from './embed.ts';
import { SHARED, type Helper, type Local } from './helper-line.ts';

/**
 * In the Android app the stats page runs in a WebView and the app keeps the history in its own SQLite database, because the watches
 * are recorded by a different WebView (YouTube's) that cannot share IndexedDB with this one. The app hands this page `TVNative`;
 * everything below then goes through it. The extension has no TVNative and uses IndexedDB.
 */
interface Native { getWatches(): string; putWatches(json: string): void; removeWatches(json: string): void; clearWatches(): void; getMeta(key: string): string; setMeta(key: string, json: string): void }
const native = (): Native | null => (globalThis as unknown as { TVNative?: Native }).TVNative ?? null;

/** The helper on this computer (helper-line.ts), given by the background, the only place that talks to it: once the history has moved into its file, every call goes there. */
let helper: Helper | null = null;
export function useHelper(h: Helper): void { helper = h; }
const away = async (): Promise<Helper | null> => (helper && (await helper.moved()) ? helper : null);

/** The extension's own IndexedDB: where the history was before the helper kept it, and still is without one. The settings of this browser stay here. */
const NAME = 'turboviewer', VERSION = 2;
/** Twitch watches are kept in a store of their own (owner, 2026-12-15: YouTube and Twitch stats are joined only on screen, never in storage); the list the
 *  page works with is both stores together. */
const TW = 'twitch';
const twitchOne = (w: Watch): boolean => w.platform === 'twitch' || (typeof w.videoId === 'string' && w.videoId.startsWith('tw:'));

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(NAME, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('watches')) db.createObjectStore('watches', { keyPath: 'id' }).createIndex('ts', 'ts');
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      if (!db.objectStoreNames.contains(TW)) {
        db.createObjectStore(TW, { keyPath: 'id' }).createIndex('ts', 'ts');
        // Twitch watches recorded before version 2 move out of the YouTube store
        const tx = r.transaction; const from = tx?.objectStore('watches'), to = tx?.objectStore(TW);
        const cur = from?.openCursor();
        if (cur && to) cur.onsuccess = () => { const c = cur.result; if (!c) return; const w = c.value as Watch; if (twitchOne(w)) { to.put(w); c.delete(); } c.continue(); };
      }
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}


/**
 * When the page is shown inside youtube.com (the extension's takeover of youtube.com's Home, round 12), the browser may give the framed
 * page its own partitioned storage, an empty history. So a framed page asks the background, which owns the real database.
 */
type Op = 'core' | 'address' | 'putWatches' | 'allWatches' | 'watchesPage' | 'removeWatches' | 'clearWatches' | 'getMeta' | 'setMeta';
type Rt = { runtime?: { id?: string; sendMessage: (m: unknown, cb: (r: unknown) => void) => void; lastError?: unknown } };
function remote(): (<T>(op: Op, args: unknown[]) => Promise<T>) | null {
  if (native() || typeof window === 'undefined') return null;
  // (2026-12-15) TurboViewer's page now runs inside youtube.com's own document (host.ts): there IndexedDB is youtube.com's, so it asks too
  let framed = false; try { framed = window.top !== window || location.hostname === 'www.youtube.com' || location.protocol === 'chrome-extension:'; } catch { framed = true; }
  const rt = ((globalThis as unknown as { chrome?: Rt }).chrome ?? (globalThis as unknown as { browser?: Rt }).browser)?.runtime;
  if (!framed || !rt?.id) return null;
  return <T>(op: Op, args: unknown[]) => new Promise<T>((res, rej) => {
    // a call that is never answered must not leave the page blank forever
    const timer = setTimeout(() => rej(new Error(`no answer from the extension's background (${op})`)), 20_000);
    try {
      rt.sendMessage({ type: 'db', op, args }, (r) => {
        clearTimeout(timer);
        const a = r as { ok?: boolean; value?: T; error?: string } | undefined;
        const le = rt.lastError as { message?: string } | undefined;
        if (le || !a?.ok) rej(new Error(a?.error ?? le?.message ?? 'The history could not be reached')); else res(a.value as T);
      });
    } catch (e) { clearTimeout(timer); rej(e instanceof Error ? e : new Error(String(e))); }
  });
}

const done = (t: IDBTransaction) => new Promise<void>((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function putWatches(ws: Watch[]): Promise<void> { if (embed) return;
  const r = remote(); if (r) return r('putWatches', [ws]);
  if (!ws.length) return;
  const n = native(); if (n) { n.putWatches(JSON.stringify(ws)); return; }
  const h = await away(); if (h) return h.put(ws);
  const db = await open(), t = db.transaction(['watches', TW], 'readwrite'), s = t.objectStore('watches'), tw = t.objectStore(TW);
  for (const w of ws) (twitchOne(w) ? tw : s).put(w);
  await done(t); db.close();
}

/** Over messaging the history comes in pages: one message with tens of thousands of watches was too big to rely on (round 13: a blank page in Brave/Helium). */
const PAGE = 4000;
export async function allWatches(): Promise<Watch[]> {
  const r = remote();
  if (r) {
    const out: Watch[] = [];
    for (let off = 0; ; off += PAGE) {
      const part = await r<{ items: Watch[]; total: number }>('watchesPage', [off, PAGE]);
      out.push(...part.items);
      if (!part.items.length || off + PAGE >= part.total) break;
    }
    return out;
  }
  const n = native(); if (n) return (JSON.parse(n.getWatches() || '[]') as Watch[]).sort((a, b) => a.ts - b.ts);
  const h = await away(); return h ? h.all() : idbAll();
}
async function idbAll(): Promise<Watch[]> {
  const db = await open(), t = db.transaction(['watches', TW]);
  const yt = await req(t.objectStore('watches').index('ts').getAll() as IDBRequest<Watch[]>);
  const tw = await req(t.objectStore(TW).index('ts').getAll() as IDBRequest<Watch[]>);
  db.close();
  return tw.length ? [...yt, ...tw].sort((a, b) => a.ts - b.ts) : yt;
}

export async function removeWatches(ids: string[]): Promise<void> { if (embed) return;
  const r = remote(); if (r) return r('removeWatches', [ids]);
  const n = native(); if (n) { n.removeWatches(JSON.stringify(ids)); return; }
  const h = await away(); return h ? h.remove(ids) : idbRemove(ids);
}
async function idbRemove(ids: string[]): Promise<void> {
  const db = await open(), t = db.transaction(['watches', TW], 'readwrite');
  for (const id of ids) { t.objectStore('watches').delete(id); t.objectStore(TW).delete(id); }
  await done(t); db.close();
}

export async function clearWatches(): Promise<void> { if (embed) return;
  const r = remote(); if (r) return r('clearWatches', []);
  const n = native(); if (n) { n.clearWatches(); return; }
  const h = await away(); return h ? h.clear() : idbClear();
}
async function idbClear(): Promise<void> {
  const db = await open(), t = db.transaction(['watches', TW], 'readwrite');
  t.objectStore('watches').clear(); t.objectStore(TW).clear();
  await done(t); db.close();
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const r = remote(); if (r) return r('getMeta', [key, fallback]);
  const n = native(); if (n) { const v = n.getMeta(key); return v === '' ? fallback : (JSON.parse(v) as T); }
  const h = SHARED.includes(key) ? await away() : null; return h ? h.get(key, fallback) : idbGet(key, fallback);
}
async function idbGet<T>(key: string, fallback: T): Promise<T> {
  const db = await open();
  const v = await req(db.transaction('meta').objectStore('meta').get(key));
  db.close();
  return (v === undefined ? fallback : v) as T;
}

export async function setMeta(key: string, value: unknown): Promise<void> { if (embed) return;
  const r = remote(); if (r) return r('setMeta', [key, value]);
  const n = native(); if (n) { n.setMeta(key, JSON.stringify(value) ?? 'null'); return; }
  const h = SHARED.includes(key) ? await away() : null; return h ? h.set(key, value) : idbSet(key, value);
}
async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await open(), t = db.transaction('meta', 'readwrite');
  t.objectStore('meta').put(value, key);
  await done(t); db.close();
}

export const local: Local = { all: idbAll, get: idbGet, set: idbSet, remove: idbRemove, clear: idbClear };

/** The background's side of `remote()`: runs one database call for a framed page. */
let pageCache: { at: number; all: Watch[] } | null = null;
export async function serveDb(op: string, args: unknown[]): Promise<unknown> {
  switch (op) {
    case 'putWatches': return putWatches(args[0] as Watch[]);
    case 'allWatches': return allWatches();
    case 'watchesPage': {
      // the framed page asks page by page: read the history once and keep it for a few seconds
      if (!pageCache || Date.now() - pageCache.at > 10_000 || Number(args[0]) === 0) pageCache = { at: Date.now(), all: await allWatches() };
      const off = Math.max(0, Number(args[0]) || 0), n = Math.min(10_000, Math.max(1, Number(args[1]) || PAGE));
      return { items: pageCache.all.slice(off, off + n), total: pageCache.all.length };
    }
    case 'removeWatches': return removeWatches(args[0] as string[]);
    case 'clearWatches': return clearWatches();
    case 'getMeta': return getMeta(String(args[0]), args[1]);
    case 'setMeta': return setMeta(String(args[0]), args[1]);
    case 'core': return coreHere(String(args[0]), (args[1] ?? {}) as Record<string, unknown>);
    // where a linked phone finds this computer, once the helper listens
    case 'address': { const h = await away(); return h ? h.address() : ''; }
    default: throw new Error('unknown call');
  }
}
/** The rules in the helper; null while the history is not there. A question about a screen (`app` is in it) also gets the settings the screens read. */
let keys: string[] | null = null, known: () => Record<string, unknown> = () => ({});
/** What only the background knows goes with every question about a screen. */
export function alsoKnown(f: () => Record<string, unknown>): void { known = f; }
async function coreHere(name: string, a: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const h = await away(); if (!h) return null;
  if (!a.app) return h.core(name, a);
  keys ??= (await h.core('screenKeys', {})).keys as string[];
  const kept: Record<string, unknown> = {}; for (const k of keys) { const v = await getMeta<unknown>(k, null); if (v !== null) kept[k] = v; }
  return h.core(name, { ...a, app: { ...known(), ...(a.app as Record<string, unknown>) }, kept });
}
export const askCore = (name: string, a: Record<string, unknown> = {}): Promise<Record<string, unknown> | null> => { const r = remote(); return r ? r('core', [name, a]) : coreHere(name, a); };
/** This computer's address on the home network when its helper listens there, else ''. */
export async function homeAddress(): Promise<string> { const r = remote(); return (r ? r<string>('address', []) : serveDb('address', []) as Promise<string>).catch(() => ''); }
