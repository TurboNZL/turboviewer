import type { Watch } from './model.ts';

/** Takeout writes a Short as a plain watch?v= address, so an imported Short looks like a video. Only YouTube knows which ids are Shorts
 *  (a Short's /shorts/<id> address answers; a video's redirects). These helpers pick what is worth asking and apply the answers. */

/** Distinct ids of imported watches still marked as videos that no earlier check has answered, newest first. */
export function idsToCheck(all: Watch[], known: Record<string, boolean>): string[] {
  const seen = new Set<string>(), out: string[] = [];
  const list = all.filter((w) => w.source === 'takeout' && w.kind === 'video' && !(w.videoId in known)).sort((a, b) => b.ts - a.ts);
  for (const w of list) if (!seen.has(w.videoId)) { seen.add(w.videoId); out.push(w.videoId); }
  return out;
}

/** The imported watches of known Shorts that still say "video" (returned changed, ready to store). */
export function applyShortAnswers(all: Watch[], known: Record<string, boolean>): Watch[] {
  return all.filter((w) => w.source === 'takeout' && w.kind === 'video' && known[w.videoId] === true).map((w) => ({ ...w, kind: 'short' as const }));
}
