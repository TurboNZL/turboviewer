import type { Watch } from './model.ts';
import { dropTakeoutTwins } from './takeout.ts';
import type { ImportInfo } from './imports.ts';

export const BACKUP_FORMAT = 'turboviewer-backup';
/** 2: adds `imports` (the imported files, so the grouping survives a restore). Version 1 files still load. */
export const BACKUP_VERSION = 2;

export interface Backup { format: typeof BACKUP_FORMAT; version: number; exportedAt: number; watches: Watch[]; imports?: ImportInfo[] }

export function makeBackup(watches: Watch[], now = Date.now(), imports: ImportInfo[] = []): Backup {
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now, watches: [...watches].sort((a, b) => a.ts - b.ts), imports };
}

const isWatch = (w: unknown): w is Watch => {
  const x = w as Partial<Watch>;
  return !!x && typeof x.id === 'string' && typeof x.ts === 'number' && typeof x.ms === 'number' && typeof x.videoId === 'string' && typeof x.title === 'string' && typeof x.channel === 'string';
};

/** Reads a backup. Refuses one written by a newer version (we cannot know what changed) and drops entries that are not watches. */
export function parseBackup(json: unknown): { watches: Watch[]; imports: ImportInfo[]; dropped: number } {
  const b = json as Partial<Backup>;
  if (!b || b.format !== BACKUP_FORMAT || !Array.isArray(b.watches)) throw new Error('This is not a TurboViewer backup.');
  if (typeof b.version !== 'number' || b.version > BACKUP_VERSION) throw new Error(`This backup is from a newer TurboViewer (format ${b.version}); update the extension first.`);
  const watches = b.watches.filter(isWatch);
  const imports = (Array.isArray(b.imports) ? b.imports : []).filter((i): i is ImportInfo => !!i && typeof i.id === 'string' && typeof i.name === 'string' && typeof i.at === 'number');
  return { watches, imports, dropped: b.watches.length - watches.length };
}

/**
 * Merges watches into what is already there. Idempotent by id, so importing the same backup twice, or syncing two devices both ways,
 * changes nothing the second time. Takeout watches that an extension watch already covers are dropped.
 */
export function mergeWatches(have: Watch[], incoming: Watch[]): { merged: Watch[]; added: number } {
  const map = new Map(have.map((w) => [w.id, w]));
  let added = 0;
  for (const w of incoming) {
    const mine = map.get(w.id);
    if (!mine) { map.set(w.id, w); added++; }
    else if (w.asked && !mine.asked && !mine.exact) map.set(w.id, { ...mine, asked: w.asked, kind: w.kind, length: w.length }); // the other device asked YouTube about it
    else if (w.exact && mine.exact && w.ms > mine.ms) map.set(w.id, { ...mine, ...w }); // (24 Dec) a watch synced while it was still playing: the longer one is the whole of it
  }
  const merged = dropTakeoutTwins([...map.values()]).sort((a, b) => a.ts - b.ts);
  return { merged, added: Math.max(0, added - (map.size - merged.length)) };
}

/** Union of two lists of imported files by id; where both have one, the existing record wins (its hidden flag is the user's choice here). */
export function mergeImports(have: ImportInfo[], incoming: ImportInfo[]): ImportInfo[] {
  const ids = new Set(have.map((i) => i.id));
  return [...have, ...incoming.filter((i) => !ids.has(i.id))];
}

// --- encrypted backups: AES-GCM with a key derived from a passphrase (PBKDF2). Runs in browsers and Node 20+ (globalThis.crypto). ---
const b64 = (u: Uint8Array) => { let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const ITER = 250_000;

async function keyFor(pass: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt as BufferSource, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export interface Sealed { format: 'turboviewer-sealed'; version: 1; iter: number; salt: string; iv: string; data: string }

export async function seal(backup: Backup, passphrase: string): Promise<Sealed> {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(passphrase, salt), new TextEncoder().encode(JSON.stringify(backup)));
  return { format: 'turboviewer-sealed', version: 1, iter: ITER, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(data)) };
}

export async function unseal(s: Sealed, passphrase: string): Promise<unknown> {
  if (s.format !== 'turboviewer-sealed') throw new Error('This is not an encrypted TurboViewer backup.');
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(s.iv) as BufferSource }, await keyFor(passphrase, unb64(s.salt)), unb64(s.data) as BufferSource);
    return JSON.parse(new TextDecoder().decode(plain));
  } catch { throw new Error('Wrong passphrase, or the file is damaged.'); }
}
