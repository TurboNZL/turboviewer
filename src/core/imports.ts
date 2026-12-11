import type { Watch } from './model.ts';

/** One imported file. The numbers are not stored: they are counted from the watches that carry its id, so they stay true after edits. */
export interface ImportInfo { id: string; name: string; at: number; kind: 'takeout'; hidden?: boolean; account?: string }

/** The same file (same name and size) always gets the same id, so importing it again is one import, not two. */
export function importIdFor(name: string, size: number): string {
  let h = 0x811c9dc5;
  for (const c of `${name}|${size}`) { h ^= c.codePointAt(0)!; h = Math.imul(h, 0x01000193) >>> 0; }
  return `imp-${h.toString(36)}`;
}

export interface ImportGroup { account: string; id: string; name: string; at: number | null; count: number; from: number | null; to: number | null; hidden: boolean; known: boolean }

/** The imported files as a list, newest import first, with what each one holds right now. */
export function groupImports(watches: Watch[], infos: ImportInfo[]): ImportGroup[] {
  const by = new Map<string, ImportGroup>();
  const known = new Map(infos.map((i) => [i.id, i]));
  for (const i of infos) by.set(i.id, { account: i.account ?? '', id: i.id, name: i.name, at: i.at, count: 0, from: null, to: null, hidden: !!i.hidden, known: true });
  for (const w of watches) {
    if (!w.importId) continue;
    const g = by.get(w.importId) ?? { account: '', id: w.importId, name: 'Imported file', at: null, count: 0, from: null, to: null, hidden: false, known: known.has(w.importId) };
    g.count++; g.from = g.from === null ? w.ts : Math.min(g.from, w.ts); g.to = g.to === null ? w.ts : Math.max(g.to, w.ts);
    by.set(g.id, g);
  }
  return [...by.values()].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
}

export const hiddenIds = (infos: ImportInfo[]): Set<string> => new Set(infos.filter((i) => i.hidden).map((i) => i.id));
/** The watches that count in the stats: everything except what belongs to a hidden file. */
export const visibleWatches = (watches: Watch[], infos: ImportInfo[]): Watch[] => { const h = hiddenIds(infos); return h.size ? watches.filter((w) => !w.importId || !h.has(w.importId)) : watches; };

/** Adds or updates one import record (importing the same file again keeps its hidden flag). */
export function upsertImport(infos: ImportInfo[], next: ImportInfo): ImportInfo[] {
  const old = infos.find((i) => i.id === next.id);
  return [...infos.filter((i) => i.id !== next.id), { ...next, ...(old?.hidden ? { hidden: true } : {}), ...(old?.account && !next.account ? { account: old.account } : {}) }];
}

/** Takes a file's watches out and forgets the file. */
export function removeImport(watches: Watch[], infos: ImportInfo[], id: string): { watches: Watch[]; infos: ImportInfo[]; removed: number } {
  const keep = watches.filter((w) => w.importId !== id);
  return { watches: keep, infos: infos.filter((i) => i.id !== id), removed: watches.length - keep.length };
}
