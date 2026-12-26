/** What is decided about the video or Short that plays, apart from any page. Tests: test/playing.test.ts. */

/**
 * Whether a video is live right now. While it loads its length is not known (NaN), which says nothing: only YouTube's own word for this video, or a length
 * without an end, makes it live. A live stream that can be wound back has a length like any other video.
 */
export const isLive = (length: number, said: boolean | undefined): boolean => said === true || length === Infinity;

/** What the page draws belongs to the video it was drawn for (`drawn`, '' when the page does not say): the last one's picture is not this one's. */
export const drawnFor = (drawn: string, id: string): boolean => !drawn || drawn === id;

/**
 * The Shorts in the order they are swiped through: the way back, and what comes next. Going back does not change what lies ahead: the Short just left is the next one
 * again, whatever YouTube has lined up since.
 */
export class ShortsLine {
  private way: string[] = []; private at = -1; private queue: string[] = [];
  /** What YouTube lines up, in its order. */
  add(ids: string[]): void { for (const id of ids) if (/^[\w-]{6,20}$/.test(id) && !this.queue.includes(id)) { this.queue.push(id); if (this.queue.length > 200) this.queue.shift(); } }
  get known(): number { return this.queue.length; }
  /** This one is on screen now. */
  arrive(id: string): void {
    if (!id || this.way[this.at] === id) return;
    if (this.way[this.at - 1] === id) { this.at--; return; }
    if (this.way[this.at + 1] === id) { this.at++; return; }
    this.way.splice(this.at + 1); this.way.push(id); if (this.way.length > 100) this.way.shift();
    this.at = this.way.length - 1;
  }
  back(n = 3): string[] { return this.way.slice(Math.max(0, this.at - n), Math.max(0, this.at)).reverse(); }
  ahead(n = 3): string[] {
    const out = this.way.slice(this.at + 1, this.at + 1 + n); let last = out[out.length - 1] ?? this.way[this.at] ?? '';
    while (out.length < n) {
      const fresh = (x: string) => !this.way.includes(x) && !out.includes(x), i = this.queue.indexOf(last);
      const next = (i >= 0 ? this.queue.slice(i + 1).find(fresh) : undefined) ?? this.queue.find(fresh);
      if (!next) break; out.push(next); last = next;
    }
    return out;
  }
}
