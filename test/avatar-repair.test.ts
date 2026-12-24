import { describe, expect, it } from 'vitest';
import { applyAvatarAnswers, channelsToCheck, ogImageOf, pictureInPage } from '../src/core/avatar-repair.ts';
import type { Watch } from '../src/core/model.ts';

const UC = (n: string) => 'UC' + n.padEnd(22, 'a');
const w = (id: string, ch: string | null, over: Partial<Watch> = {}): Watch => ({ id, videoId: id, title: 't', channel: 'c', channelId: ch, kind: 'video', source: 'takeout', ts: 1, ...over }) as Watch;

describe('channel picture repair', () => {
  it('reads og:image from a channel page, only on YouTube image hosts', () => {
    expect(ogImageOf('<meta property="og:image" content="https://yt3.googleusercontent.com/abc=s900-c-k">')).toBe('https://yt3.googleusercontent.com/abc=s176-c-k');
    expect(ogImageOf('<meta content="https://yt3.ggpht.com/x" property="og:image">')).toBe('https://yt3.ggpht.com/x');
    expect(ogImageOf('<meta property="og:image" content="https://evil.example/x.png">')).toBeNull();
  });
  it('asks for channels with no picture and no earlier answer, most watched first', () => {
    const all = [w('a', UC('1')), w('b', UC('1')), w('c', UC('2')), w('d', UC('3'), { avatar: 'https://yt3.ggpht.com/p' }), w('e', null)];
    expect(channelsToCheck(all, { [UC('2')]: '' })).toEqual([UC('1')]);
  });
  it('gives every watch of a channel its picture', () => {
    const all = [w('a', UC('1')), w('b', UC('1')), w('c', UC('2'))];
    expect(applyAvatarAnswers(all, { [UC('1')]: 'https://yt3.ggpht.com/p' }).map((x) => x.id)).toEqual(['a', 'b']);
  });
  it('reads on until the picture, far into a big page and across the parts it comes in', async () => {
    const page = 'x'.repeat(900_000) + '<meta property="og:image" content="https://yt3.googleusercontent.com/ytc/abc=s900-c-k-c0x00ffffff-no-rj">' + 'y'.repeat(2_000_000);
    const bytes = new TextEncoder().encode(page); let at = 0, read = 0;
    const body = new ReadableStream<Uint8Array>({ pull(c) { if (at >= bytes.length) { c.close(); return; } c.enqueue(bytes.slice(at, at + 90_001)); at += 90_001; read++; } });
    expect(await pictureInPage(new Response(body))).toBe('https://yt3.googleusercontent.com/ytc/abc=s176-c-k-c0x00ffffff-no-rj');
    expect(read).toBeLessThan(14);
  });
});
