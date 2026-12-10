import type { Watch } from '../core/model.ts';

/** The extension's own IndexedDB. The background script writes watches; the stats page reads and imports. Same origin, same database. */
const NAME = 'turboviewer', VERSION = 1;

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(NAME, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('watches')) db.createObjectStore('watches', { keyPath: 'id' }).createIndex('ts', 'ts');
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

const done = (t: IDBTransaction) => new Promise<void>((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function putWatches(ws: Watch[]): Promise<void> {
  if (!ws.length) return;
  const db = await open(), t = db.transaction('watches', 'readwrite'), s = t.objectStore('watches');
  for (const w of ws) s.put(w);
  await done(t); db.close();
}

export async function allWatches(): Promise<Watch[]> {
  const db = await open();
  const out = await req(db.transaction('watches').objectStore('watches').index('ts').getAll() as IDBRequest<Watch[]>);
  db.close();
  return out;
}

export async function removeWatches(ids: string[]): Promise<void> {
  const db = await open(), t = db.transaction('watches', 'readwrite');
  for (const id of ids) t.objectStore('watches').delete(id);
  await done(t); db.close();
}

export async function clearWatches(): Promise<void> {
  const db = await open(), t = db.transaction('watches', 'readwrite');
  t.objectStore('watches').clear();
  await done(t); db.close();
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const db = await open();
  const v = await req(db.transaction('meta').objectStore('meta').get(key));
  db.close();
  return (v === undefined ? fallback : v) as T;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  const db = await open(), t = db.transaction('meta', 'readwrite');
  t.objectStore('meta').put(value, key);
  await done(t); db.close();
}
