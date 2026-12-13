import { describe, expect, it } from 'vitest';
import { applyAvatarAnswers, channelsToCheck, ogImageOf } from '../src/core/avatar-repair.ts';
import type { Watch } from '../src/core/model.ts';

const UC = (n: string) => 'UC' + n.padEnd(22, 'a');
const w = (id: string, ch: string | null, over: Partial<Watch> = {}): Watch => ({ id, videoId: id, title: 't', channel: 'c', channelId: ch, kind: 'video', source: 'takeout', ts: 1, ...over }) as Watch;

describe('channel picture repair', () => {
  it('reads og:image from a channel page, only on YouTube image hosts', () => {
    expect(ogImageOf('<meta property="og:image" content="https://yt3.googleusercontent.com/abc=s900-c-k">')).toBe('https://yt3.googleusercontent.com/abc=s900-c-k');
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
});
