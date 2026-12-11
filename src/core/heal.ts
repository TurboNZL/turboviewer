import type { Watch } from './model.ts';

/** The placeholder the recorder and the importer write when the page or the file did not say who made the video. */
export const UNKNOWN_CHANNEL = 'Unknown channel';
export const isUnknownChannel = (name: string): boolean => !name.trim() || name === UNKNOWN_CHANNEL;

/**
 * Fills in what other watches already know (channels, and which imported "videos" are really Shorts). A watch recorded before the page's player data was read has "Unknown channel" and no channel
 * id; the same video watched later (or imported from Takeout) names its channel, and a channel's name that appears with an id once
 * belongs to that id everywhere. Returns only the changed copies (same ids), so the caller stores them and the history stays an
 * append-only log: nothing is deleted, an empty field is filled. Never guesses: a name that belongs to two different ids, or a video
 * whose watches disagree, is left alone.
 */
export function healChannels(all: Watch[]): Watch[] {
  const byVideo = new Map<string, { channel: string; channelId: string | null } | null>();
  const idsOfName = new Map<string, Set<string>>();
  for (const w of all) {
    if (isUnknownChannel(w.channel)) continue;
    const seen = byVideo.get(w.videoId), mine = { channel: w.channel, channelId: w.channelId };
    if (seen === undefined) byVideo.set(w.videoId, mine);
    else if (seen) {
      if (seen.channelId && mine.channelId && seen.channelId !== mine.channelId) byVideo.set(w.videoId, null);
      else if (!seen.channelId && mine.channelId) byVideo.set(w.videoId, mine);
    }
    if (w.channelId) { const k = w.channel.toLowerCase(); (idsOfName.get(k) ?? idsOfName.set(k, new Set()).get(k)!).add(w.channelId); }
  }
  // Takeout links a Short as a plain watch?v= address, so an imported Short looks like a video; a recorded watch of the same id knows better
  const shortIds = new Set(all.filter((w) => w.kind === 'short' && w.source !== 'takeout').map((w) => w.videoId));
  const out: Watch[] = [];
  for (const w of all) {
    let { channel, channelId } = w;
    const kind = w.source === 'takeout' && w.kind === 'video' && shortIds.has(w.videoId) ? 'short' : w.kind;
    if (isUnknownChannel(channel)) {
      const v = byVideo.get(w.videoId);
      if (v) { channel = v.channel; channelId = channelId ?? v.channelId; }
    }
    if (!channelId && !isUnknownChannel(channel)) {
      const ids = idsOfName.get(channel.toLowerCase());
      if (ids?.size === 1) channelId = [...ids][0]!;
    }
    if (channel !== w.channel || channelId !== w.channelId || kind !== w.kind) out.push({ ...w, channel, channelId, kind });
  }
  return out;
}

export const countUnknown = (all: Watch[]): number => all.filter((w) => isUnknownChannel(w.channel)).length;
