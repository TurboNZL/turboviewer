import { expect, test } from 'vitest';
import { cleanAct } from '../src/extension/yt-acts.ts';

test('only pages TurboViewer has a list for are asked of YouTube', () => {
  for (const id of ['/feed/subscriptions', '/feed/playlists', '/channel/UC' + 'a'.repeat(22), '/@some.name', '/c/Name', '/user/Name']) expect(cleanAct({ a: 'page', id, n: 1 })).toEqual({ a: 'page', id, n: 1 });
  for (const id of ['/feed/history', '/@a/b', '/@a?x=1', 'https://example.com/@a', '/youtubei/v1/browse', '']) expect(cleanAct({ a: 'page', id, n: 1 })).toBeNull();
});
test('the next part is asked for by the list, never by a token', () => {
  expect(cleanAct({ a: 'more', id: 'LL', n: 2, token: 'x' })).toEqual({ a: 'more', id: 'LL', n: 2 });
  expect(cleanAct({ a: 'more', id: '', n: 2 })).toBeNull();
});
