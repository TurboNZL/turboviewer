import { isUnknownChannel } from './heal.ts';
import type { Watch } from './model.ts';

/** Google's file links a Short and a stream as a plain watch?v= address, so what an imported watch was is not known until YouTube is asked. These rules say
 *  what to ask, what an answer means and what follows from it; the Rust core has the same ones (books.rs), held together by test/vectors.test.ts. */

/** What a watch is known to be: `unchecked` for an imported one nobody asked about yet, `gone` when the video is no longer there to ask about. */
export type Known = 'video' | 'short' | 'live' | 'unchecked' | 'gone';
export const knownKind = (w: Watch): Known => (w.kind !== 'video' || w.source !== 'takeout' ? w.kind : w.asked === 'gone' ? 'gone' : w.asked ? 'video' : 'unchecked');

const worthAsking = (w: Watch) => !w.asked && !w.platform && /^[\w-]{11}$/.test(w.videoId) && ((w.source === 'takeout' && w.kind === 'video') || isUnknownChannel(w.channel));

/** Distinct videos to ask about, newest watch first. */
export function toAsk(all: Watch[]): string[] {
  return [...new Set(all.filter(worthAsking).sort((a, b) => b.ts - a.ts).map((w) => w.videoId))];
}

export interface Said { is: 'video' | 'short' | 'live' | 'gone'; length: number | null; channel: string; channelId: string | null }
/** What YouTube's player answer says about a video. null when it says nothing about it (asked to slow down, to sign in, to prove one is a person). */
export function readAnswer(body: unknown): Said | null {
  const o = (body ?? {}) as { playabilityStatus?: { status?: string }; videoDetails?: { videoId?: string; lengthSeconds?: string; isLiveContent?: boolean; channelId?: string; author?: string }; microformat?: { playerMicroformatRenderer?: { isShortsEligible?: boolean } } };
  const d = o.videoDetails;
  if (!d?.videoId) return o.playabilityStatus?.status === 'ERROR' ? { is: 'gone', length: null, channel: '', channelId: null } : null;
  const n = Number(d.lengthSeconds), is = d.isLiveContent ? 'live' : o.microformat?.playerMicroformatRenderer?.isShortsEligible ? 'short' : 'video';
  return { is, length: is !== 'live' && n > 0 ? n : null, channel: d.author ?? '', channelId: d.channelId || null };
}

/** The watches an answer changes. What was recorded here keeps its own kind and length; only a missing channel is filled in. A length is the video's, never time watched. */
export function applySaid(all: Watch[], said: Record<string, Said>): Watch[] {
  return all.filter((w) => said[w.videoId] && !w.asked && !w.platform).map((w) => {
    const s = said[w.videoId]!, n: Watch = { ...w, asked: s.is };
    if (w.source === 'takeout' && s.is !== 'gone') { if (w.kind === 'video') n.kind = s.is; n.length = w.length ?? s.length; }
    if (isUnknownChannel(w.channel) && s.channel) { n.channel = s.channel; n.channelId = w.channelId ?? s.channelId; }
    return n;
  });
}
