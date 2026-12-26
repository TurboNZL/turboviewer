import { isTwitchId, twitchChannelUrl, twitchWatchUrl } from './twitch.ts';
import { backendDate } from './dates.ts';

/**
 * One watch of one video. The extension records them exactly (`exact: true`, real seconds watched); a Google Takeout import only knows
 * that a video was opened at a time (`exact: false`, `ms` 0), so time-based stats ignore those and count-based stats include them.
 */
export interface Watch {
  /** stable id, so importing or syncing the same watch twice changes nothing */
  id: string;
  /** when the watch ended (extension) or started (Takeout), ms since epoch */
  ts: number;
  /** milliseconds actually watched; 0 when unknown */
  ms: number;
  exact: boolean;
  videoId: string;
  title: string;
  channel: string;
  channelId: string | null;
  kind: 'video' | 'short' | 'live';
  /** the video's length in seconds, when known */
  length: number | null;
  /** the furthest point reached, in seconds, when known */
  reached: number | null;
  source: 'extension' | 'takeout';
  /** which device recorded it (a name the user chose), for sync and "where do I watch" */
  device: string | null;
  /** which imported file this came from (Takeout), so a file can be listed, hidden or removed as a group */
  importId?: string;
  /** the channel's picture address (yt3.ggpht.com), when the page showed one; only shown if the person turns channel pictures on */
  avatar?: string;
  /** a label the user gave the Google account this was watched with (never read from Google), so history can be told apart */
  account?: string;
  /** where it was watched; absent = YouTube (every watch before Twitch support), 'twitch' = twitch.tv (ids start with `tw:`, see core/twitch.ts) */
  platform?: 'twitch';
  /** what YouTube said this video is, when it was asked (core/kinds.ts). An imported "video" without it is not checked yet: the file does not tell a Short or a stream from a video */
  asked?: 'video' | 'short' | 'live' | 'gone';
  /** Twitch: the stream's category (game) when the page showed it */
  category?: string;
}

export const DAY = 86_400_000;

/** Share of the video that was watched (0..1), when it can be told. */
export function completion(w: Watch): number | null {
  if (!w.exact || !w.length || w.length <= 0 || w.kind === 'live') return null;
  return Math.min(1, Math.max(0, (w.reached ?? w.ms / 1000) / w.length));
}

export const watchUrl = (w: Pick<Watch, 'videoId' | 'kind'>) => (isTwitchId(w.videoId) ? twitchWatchUrl(w.videoId) : w.kind === 'short' ? `https://www.youtube.com/shorts/${w.videoId}` : `https://www.youtube.com/watch?v=${w.videoId}`);
export const channelUrl = (channelId: string | null) => (channelId ? (isTwitchId(channelId) ? twitchChannelUrl(channelId) : `https://www.youtube.com/channel/${channelId}`) : null);
/** A YouTube thumbnail address; '' for a Twitch watch (no picture of a past moment of a live stream exists). */
export const thumbUrl = (videoId: string) => (isTwitchId(videoId) ? '' : `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`);

/** The backend day key, "2026/03/01" (TurboSuite date rule). */
export const dayKey = (ts: number) => backendDate(ts);
export const mondayFirst = (d: Date) => (d.getDay() + 6) % 7;
export const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'am' : 'pm'}`;
export const formatDuration = (ms: number): string => {
  const m = Math.round(ms / 60_000);
  if (m < 1) return `${Math.round(ms / 1000)} s`;
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return h < 48 ? `${h} h${r ? ` ${r} min` : ''}` : `${Math.round(h / 24 * 10) / 10} days`;
};

/** Only a channel picture from YouTube's own picture hosts is kept (nothing else is ever loaded into the stats page). */
export const safeAvatar = (u: unknown): string | null => (typeof u === 'string' && u.length <= 300 && /^https:\/\/yt3\.(ggpht|googleusercontent)\.com\/[\w\-./=%~:+,]+$/.test(u) ? u : null);
