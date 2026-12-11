import type { Watch } from './model.ts';

/** One imported file. The numbers are not stored: they are counted from the watches that carry its id, so they stay true after edits. */
export interface ImportInfo { id: string; name: string; at: number; kind: 'takeout'; hidden?: boolean; account?: string }

/** The same file (same name and size) always gets the same id, so importing it again is one import, not two. */
export function importIdFor(name: string, size: number): string {
  let h = 0x811c9dc5;
  for (const c of `${name}|${size}`) { h ^= c.codePointAt(0)!; h = Math.imul(h, 0x01000193) >>> 0; }
  return `imp-${h.toString(36)}`;
}

/** Imported watches from before files were tracked have no file id; they form one group of their own so they are listed too. */
export const LEGACY_ID = '~earlier';
/** What the extension or app recorded itself: a group to assign a profile to, never hidden or removed as a file. */
export const RECORDED_ID = '~recorded';
/** Which group a watch belongs to: its file, the earlier imports, or what was recorded here. */
export const groupOf = (w: Watch): string => (w.importId ? w.importId : w.source === 'takeout' ? LEGACY_ID : RECORDED_ID);

export interface ImportGroup { account: string; id: string; name: string; at: number | null; count: number; from: number | null; to: number | null; hidden: boolean; known: boolean; kind: 'file' | 'earlier' | 'recorded' }

/** The imported files as a list, newest import first, with what each one holds right now. */
export function groupImports(watches: Watch[], infos: ImportInfo[]): ImportGroup[] {
  const by = new Map<string, ImportGroup>();
  const known = new Map(infos.map((i) => [i.id, i]));
  for (const i of infos) by.set(i.id, { account: i.account ?? '', id: i.id, name: i.name, at: i.at, count: 0, from: null, to: null, hidden: !!i.hidden, known: true, kind: i.id === LEGACY_ID ? 'earlier' : 'file' });
  for (const w of watches) {
    const id = groupOf(w);
    const g = by.get(id) ?? (id === RECORDED_ID
      ? { account: '', id, name: 'Recorded on this device', at: null, count: 0, from: null, to: null, hidden: false, known: true, kind: 'recorded' as const }
      : id === LEGACY_ID
      ? { account: '', id, name: 'Earlier imports (file not recorded)', at: null, count: 0, from: null, to: null, hidden: false, known: false, kind: 'earlier' as const }
      : { account: '', id, name: 'Imported file', at: null, count: 0, from: null, to: null, hidden: false, known: known.has(id), kind: 'file' as const });
    g.count++; g.from = g.from === null ? w.ts : Math.min(g.from, w.ts); g.to = g.to === null ? w.ts : Math.max(g.to, w.ts);
    // a group with no file record takes the profile its watches carry, when they all agree
    if (!known.has(id) && w.account !== undefined) g.account = g.count === 1 ? w.account : g.account === w.account ? g.account : '';
    by.set(g.id, g);
  }
  // recorded first, then files newest first
  return [...by.values()].sort((a, b) => (a.kind === 'recorded' ? -1 : 0) - (b.kind === 'recorded' ? -1 : 0) || (b.at ?? 0) - (a.at ?? 0));
}

export const hiddenIds = (infos: ImportInfo[]): Set<string> => new Set(infos.filter((i) => i.hidden).map((i) => i.id));
/** The watches that count in the stats: everything except what belongs to a hidden file. */
export const visibleWatches = (watches: Watch[], infos: ImportInfo[]): Watch[] => { const h = hiddenIds(infos); return h.size ? watches.filter((w) => w.source !== 'takeout' || !h.has(groupOf(w))) : watches; };

/** Adds or updates one import record (importing the same file again keeps its hidden flag). */
export function upsertImport(infos: ImportInfo[], next: ImportInfo): ImportInfo[] {
  const old = infos.find((i) => i.id === next.id);
  return [...infos.filter((i) => i.id !== next.id), { ...next, ...(old?.hidden ? { hidden: true } : {}), ...(old?.account && !next.account ? { account: old.account } : {}) }];
}

/** Takes a file's watches out and forgets the file. */
export function removeImport(watches: Watch[], infos: ImportInfo[], id: string): { watches: Watch[]; infos: ImportInfo[]; removed: number } {
  const keep = watches.filter((w) => id === RECORDED_ID || groupOf(w) !== id);
  return { watches: keep, infos: infos.filter((i) => i.id !== id), removed: watches.length - keep.length };
}
