import type { Watch } from './model.ts';

/** What the page says it is playing. Title and channel often arrive a moment after the video starts, so `update` can fill them in. */
export interface VideoInfo { videoId: string; kind: Watch['kind']; title: string; channel: string; channelId: string | null; length: number | null; avatar?: string | null }

export interface TrackerOptions {
  now: () => number;
  device: string | null;
  onWatch: (w: Watch) => void;
  /** watches shorter than this are noise (a video that was opened and instantly left) and are not recorded */
  minMs?: number;
}

/**
 * Turns the events of a video player into `Watch` records. No DOM in here, so it is tested with a fake clock.
 * One watch = one continuous stay on one video: it ends when another video is loaded, the video ends, or the page goes away.
 * Time counts only while the video is really playing (not paused, buffering, or showing an ad), measured on the wall clock, so
 * playing at 2x counts the real minutes you spent.
 */
export class PlayTracker {
  private info: VideoInfo | null = null;
  /** the video of the watch that just ended: pressing play again on it (a replay, a loop) starts a new watch of the same video */
  private last: VideoInfo | null = null;
  private playingSince: number | null = null;
  private ms = 0;
  private reached = 0;
  private any = false;
  /** when the first second of this watch played: its id comes from this, so progress snapshots and the final record are one record */
  private startedAt: number | null = null;
  private ad = false;
  private readonly minMs: number;
  private readonly o: TrackerOptions;

  constructor(o: TrackerOptions) { this.o = o; this.minMs = o.minMs ?? 1000; }

  /** A video is now in the player. Finishes the previous watch if it was another video. */
  load(info: VideoInfo): void {
    if (this.info && this.info.videoId !== info.videoId) this.finish();
    if (!this.info) { this.info = { ...info }; this.last = null; this.ms = 0; this.reached = 0; this.any = false; this.startedAt = null; }
    else this.update(info);
  }

  /** Fill in details that arrived late (never replaces a known value with an empty one). */
  update(p: Partial<VideoInfo>): void {
    if (!this.info) return;
    const i = this.info;
    if (p.title) i.title = p.title;
    if (p.channel) i.channel = p.channel;
    if (p.channelId) i.channelId = p.channelId;
    if (p.avatar) i.avatar = p.avatar;
    if (p.length && p.length > 0 && Number.isFinite(p.length)) i.length = p.length;
  }

  /** True while an ad is showing in the player: the clock stops, the ad is not the video. */
  setAd(on: boolean, pos = this.reached): void {
    if (on === this.ad) return;
    if (on) this.stop(pos);
    this.ad = on;
  }

  playing(pos: number): void {
    if (!this.info && this.last) { this.info = { ...this.last }; this.ms = 0; this.reached = 0; this.any = false; this.startedAt = null; }
    if (!this.info) return;
    this.note(pos);
    if (this.playingSince === null && !this.ad) { this.playingSince = this.o.now(); this.any = true; if (this.startedAt === null) this.startedAt = this.playingSince; }
  }

  paused(pos: number): void { this.note(pos); this.stop(pos); }
  progress(pos: number): void { this.note(pos); }

  /** The video reached its end: that watch is complete; playing again (a loop, a replay) is a new watch. */
  ended(pos: number): void { this.note(pos); this.finish(); }

  /** Tab closed, page hidden, or the player went away. */
  leave(): void { this.finish(); }

  private note(pos: number): void { if (Number.isFinite(pos) && pos > this.reached && !this.ad) this.reached = pos; }

  private stop(pos: number): void {
    if (this.playingSince !== null) { this.ms += Math.max(0, this.o.now() - this.playingSince); this.playingSince = null; }
    this.note(pos);
  }

  /**
   * The watch so far, or null when there is nothing worth recording yet. Called on a timer while a video plays, so a watch shows up in the
   * stats within seconds instead of after the video is closed; the record has the same id as the final one, so each snapshot replaces the last.
   */
  snapshot(): Watch | null {
    if (!this.info || !this.any) return null;
    const now = this.o.now(), ms = this.ms + (this.playingSince !== null ? Math.max(0, now - this.playingSince) : 0);
    return ms < this.minMs ? null : this.build(this.info, now, ms);
  }

  private build(i: VideoInfo, end: number, ms: number): Watch {
    return {
      id: `ex-${this.startedAt ?? end}-${i.videoId}-${this.o.device ?? 'dev'}`, ts: end, ms: Math.round(ms), exact: true, videoId: i.videoId,
      title: i.title || i.videoId, channel: i.channel || 'Unknown channel', channelId: i.channelId, kind: i.kind, length: i.length,
      reached: this.reached > 0 ? Math.round(this.reached) : null, source: 'extension', device: this.o.device, ...(i.avatar ? { avatar: i.avatar } : {}),
    };
  }

  private finish(): void {
    if (!this.info) return;
    this.stop(this.reached);
    const i = this.info, end = this.o.now();
    this.info = null; this.last = i;
    const keep = this.any && this.ms >= this.minMs, w = keep ? this.build(i, end, this.ms) : null;
    this.ms = 0; this.reached = 0; this.any = false; this.startedAt = null;
    if (w) this.o.onWatch(w);
  }
}
