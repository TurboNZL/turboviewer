/**
 * Twitch, the second platform (docs/twitch-plan.md, phase 1: recording in the browser extension). A Twitch watch is a normal `Watch` with
 * `platform: 'twitch'` and ids that start with `tw:`, so they can never meet a YouTube id (a Twitch login can look like an 11-character video id):
 *   live stream  videoId `tw:<login>`        kind 'live'   channelId `tw:<login>`
 *   past stream  videoId `tw:v<number>`      kind 'video'  channelId `tw:<login>` when the page shows it
 *   clip         videoId `tw:c<slug>`        kind 'short'
 * Old backups and old builds read such a watch as any other (the field is optional, absent = YouTube).
 */
import type { Watch } from './model.ts';

export const TW = 'tw:';
export const isTwitchId = (id: string | null | undefined): boolean => typeof id === 'string' && id.startsWith(TW);
export const isTwitch = (w: Pick<Watch, 'videoId'> & { platform?: Watch['platform'] }): boolean => w.platform === 'twitch' || isTwitchId(w.videoId);

/** Twitch logins are 4 to 25 letters, digits or underscores; a first path part that is one of Twitch's own pages is not a channel. */
const LOGIN = /^[a-z0-9_]{3,25}$/i;
const NOT_CHANNELS = new Set(['directory', 'settings', 'search', 'downloads', 'subscriptions', 'inventory', 'wallet', 'p', 'jobs', 'turbo', 'friends', 'messages', 'drops', 'privacy', 'videos', 'following', 'login', 'signup', 'logout', 'prime', 'store', 'broadcast', 'moderator', 'u', 'popout', 'embed', 'bits', 'team', 'collections', 'clip', 'clips', 'event', 'products', 'redeem', 'security', 'legal', 'help', 'creatorcamp', 'dashboard', 'activate', 'twitch', 'user', 'notifications', 'payments']);

export interface TwitchPage { videoId: string; kind: Watch['kind']; channelId: string | null; login: string | null }

/** What a twitch.tv address is playing: a live channel, a past stream or a clip; null for every other page. */
export function twitchFromUrl(href: string): TwitchPage | null {
  let u: URL; try { u = new URL(href); } catch { return null; }
  if (!/(^|\.)twitch\.tv$/.test(u.hostname)) return null;
  const parts = u.pathname.split('/').filter(Boolean);
  if (u.hostname === 'clips.twitch.tv' && parts[0] && /^[\w-]{3,120}$/.test(parts[0])) return { videoId: `${TW}c${parts[0]}`, kind: 'short', channelId: null, login: null };
  if (parts[0] === 'videos' && /^\d{4,14}$/.test(parts[1] ?? '')) return { videoId: `${TW}v${parts[1]}`, kind: 'video', channelId: null, login: null };
  const login = (parts[0] ?? '').toLowerCase();
  if (!LOGIN.test(login) || NOT_CHANNELS.has(login)) return null;
  if (parts[1] === 'clip' && /^[\w-]{3,120}$/.test(parts[2] ?? '')) return { videoId: `${TW}c${parts[2]}`, kind: 'short', channelId: `${TW}${login}`, login };
  if (parts[1] === 'v' && /^\d{4,14}$/.test(parts[2] ?? '')) return { videoId: `${TW}v${parts[2]}`, kind: 'video', channelId: `${TW}${login}`, login };
  // a channel's own page plays its live stream; its sub-pages (about, schedule, videos ...) play nothing
  if (parts.length === 1) return { videoId: `${TW}${login}`, kind: 'live', channelId: `${TW}${login}`, login };
  return null;
}

/** The address of a Twitch watch or channel. */
export function twitchWatchUrl(videoId: string): string {
  const id = videoId.slice(TW.length);
  if (id.startsWith('v') && /^v\d+$/.test(id)) return `https://www.twitch.tv/videos/${id.slice(1)}`;
  if (id.startsWith('c')) return `https://clips.twitch.tv/${encodeURIComponent(id.slice(1))}`;
  return `https://www.twitch.tv/${encodeURIComponent(id)}`;
}
export const twitchChannelUrl = (channelId: string) => `https://www.twitch.tv/${encodeURIComponent(channelId.slice(TW.length))}`;
