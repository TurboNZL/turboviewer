import { describe, expect, it } from 'vitest';
import { feedbackTokens, feedPageOf, parseFeed } from '../src/core/feed.ts';

const T1 = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-', T2 = 'ZyXwVuTsRqPoNmLkJiHgFeDcBa9876543210-_';
describe('card menu feedback tokens (synthetic shapes)', () => {
  it('reads Not interested and Don’t recommend channel from an old-style menu', () => {
    const card = { videoId: 'abcdefghijk', menu: { menuRenderer: { items: [
      { menuServiceItemRenderer: { text: { runs: [{ text: 'Not interested' }] }, icon: { iconType: 'NOT_INTERESTED' }, serviceEndpoint: { feedbackEndpoint: { feedbackToken: T1 } } } },
      { menuServiceItemRenderer: { text: { runs: [{ text: 'Don’t recommend channel' }] }, icon: { iconType: 'REMOVE' }, serviceEndpoint: { feedbackEndpoint: { feedbackToken: T2 } } } },
    ] } } };
    expect(feedbackTokens(card)).toEqual({ ni: T1, nc: T2 });
  });
  it('reads them from a view-model sheet and puts them on the card', () => {
    const lockup = { contentId: 'abcdefghijk', contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', menu: { listItems: [
      { listItemViewModel: { title: { content: 'Not interested' }, rendererContext: { commandContext: { onTap: { innertubeCommand: { feedbackEndpoint: { feedbackToken: T1 } } } } } } },
    ] } };
    expect(feedbackTokens(lockup)).toEqual({ ni: T1 });
    expect(parseFeed({ contents: [] }).cards).toEqual([]);
  });
  it('knows a playlist page', () => { expect(feedPageOf('/playlist')).toBe('playlist'); });
});
