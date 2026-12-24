import { describe, expect, it } from 'vitest';
import { avatarIn, cardPath, initialDataFromHtml, feedInfo, feedPageOf, pageOfResponse, nextToken, parseFeed, text } from '../src/core/feed.ts';

// Synthetic responses in the shapes YouTube's InnerTube API is publicly known to use (no real titles, channels or ids).
const CH = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const thumbs = (id: string) => ({ thumbnails: [{ url: `https://i.ytimg.com/vi/${id}/default.jpg`, width: 120 }, { url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, width: 480 }, { url: 'https://example.com/x.jpg', width: 999 }] });
const vwc = (id: string, extra: Record<string, unknown> = {}) => ({
  videoWithContextRenderer: {
    videoId: id, headline: { runs: [{ text: `Synthetic video ${id}` }] }, thumbnail: thumbs(id),
    shortBylineText: { runs: [{ text: 'Synthetic channel', navigationEndpoint: { browseEndpoint: { browseId: CH } } }] },
    lengthText: { runs: [{ text: '12:34' }] }, shortViewCountText: { runs: [{ text: '1.2K views' }] }, publishedTimeText: { runs: [{ text: '3 days ago' }] },
    navigationEndpoint: { watchEndpoint: { videoId: id } }, ...extra,
  },
});
const lockup = (id: string, type = 'LOCKUP_CONTENT_TYPE_VIDEO', len = '4:05') => ({
  lockupViewModel: {
    contentId: id, contentType: type,
    contentImage: { thumbnailViewModel: { image: { sources: [{ url: `https://i.ytimg.com/vi/${id}/hq720.jpg`, width: 720 }] }, overlays: [{ thumbnailBottomOverlayViewModel: { badges: [{ thumbnailBadgeViewModel: { text: len, badgeStyle: len ? 'THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT' : 'THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE' } }] } }] } },
    metadata: { lockupMetadataViewModel: {
      title: { content: `Synthetic lockup ${id}` },
      image: { decoratedAvatarViewModel: { rendererContext: { commandContext: { onTap: { innertubeCommand: { browseEndpoint: { browseId: CH } } } } } } },
      metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: 'Synthetic channel B' } }] }, { metadataParts: [{ text: { content: '40K views' } }, { text: { content: '1 year ago' } }] }] } },
    } },
    rendererContext: { commandContext: { onTap: { innertubeCommand: { watchEndpoint: { videoId: id } } } } },
  },
});
const shortLockup = (id: string) => ({
  shortsLockupViewModel: { entityId: `shorts-shelf-item-${id}`, thumbnail: { sources: [{ url: `https://i.ytimg.com/vi/${id}/frame0.jpg`, width: 405 }] },
    onTap: { innertubeCommand: { reelWatchEndpoint: { videoId: id } } }, overlayMetadata: { primaryText: { content: `Synthetic short ${id}` }, secondaryText: { content: '9M views' } } },
});

const home = {
  responseContext: { serviceTrackingParams: [] },
  contents: { singleColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { richGridRenderer: { contents: [
    { richItemRenderer: { content: vwc('aaaaaaaaaa1') } },
    { richItemRenderer: { content: { adSlotRenderer: { fulfillmentContent: vwc('adadadadad1') } } } },
    { richItemRenderer: { content: lockup('aaaaaaaaaa2') } },
    { richSectionRenderer: { content: { richShelfRenderer: { contents: [{ richItemRenderer: { content: shortLockup('aaaaaaaaaa3') } }, { richItemRenderer: { content: { reelItemRenderer: { videoId: 'aaaaaaaaaa4', headline: { simpleText: 'Old short' }, thumbnail: thumbs('aaaaaaaaaa4') } } } }] } } } },
    { richItemRenderer: { content: lockup('PLsyntheticplaylist01', 'LOCKUP_CONTENT_TYPE_PLAYLIST') } },
    { richItemRenderer: { content: lockup('aaaaaaaaaa5', 'LOCKUP_CONTENT_TYPE_VIDEO', '') } },
    { richItemRenderer: { content: vwc('aaaaaaaaaa1') } },
    { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'synthetic' } } } },
  ] } } } }] } },
};

describe('feed parser', () => {
  it('reads every kind of card in page order, skips ads and duplicates, notices more pages', () => {
    const p = parseFeed(home);
    expect(p.cards.map((c) => [c.id, c.kind, c.from])).toEqual([
      ['aaaaaaaaaa1', 'video', 'videoWithContextRenderer'], ['aaaaaaaaaa2', 'video', 'lockupViewModel'], ['aaaaaaaaaa3', 'short', 'shortsLockupViewModel'],
      ['aaaaaaaaaa4', 'short', 'reelItemRenderer'], ['PLsyntheticplaylist01', 'playlist', 'lockupViewModel'], ['aaaaaaaaaa5', 'live', 'lockupViewModel'],
    ]);
    expect(p.more).toBe(true);
    expect(p.append).toBe(false);
    expect(p.cards.some((c) => c.id === 'adadadadad1')).toBe(false);
  });
  it('fills the fields of the old and the new card', () => {
    const [a, b] = parseFeed(home).cards;
    expect(a).toMatchObject({ title: 'Synthetic video aaaaaaaaaa1', channel: 'Synthetic channel', channelId: CH, length: '12:34', views: '1.2K views', age: '3 days ago', thumb: 'https://i.ytimg.com/vi/aaaaaaaaaa1/hqdefault.jpg' });
    expect(b).toMatchObject({ title: 'Synthetic lockup aaaaaaaaaa2', channel: 'Synthetic channel B', channelId: CH, length: '4:05', views: '40K views', age: '1 year ago', thumb: 'https://i.ytimg.com/vi/aaaaaaaaaa2/hq720.jpg' });
  });
  it('treats a reelWatchEndpoint as a Short and a continuation response as appended', () => {
    const p = parseFeed({ onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [vwc('bbbbbbbbbb1', { navigationEndpoint: { reelWatchEndpoint: { videoId: 'bbbbbbbbbb1' } } })] } }] });
    expect(p.append).toBe(true);
    expect(p.more).toBe(false);
    expect(p.cards[0]).toMatchObject({ id: 'bbbbbbbbbb1', kind: 'short' });
  });
  it('reads search results (itemSectionRenderer with videoRenderer)', () => {
    const p = parseFeed({ contents: { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: [{ videoRenderer: { videoId: 'cccccccccc1', title: { runs: [{ text: 'Found' }] }, ownerText: { runs: [{ text: 'Someone' }] }, lengthText: { simpleText: '1:02:03' } } }, { channelRenderer: { channelId: CH } }] } }] } } });
    expect(p.cards).toHaveLength(1);
    expect(p.cards[0]).toMatchObject({ id: 'cccccccccc1', title: 'Found', channel: 'Someone', length: '1:02:03', kind: 'video' });
    expect(p.renderers.channelRenderer).toBe(1);
  });
  it('ignores junk and ids of the wrong form', () => {
    expect(parseFeed(null).cards).toEqual([]);
    expect(parseFeed({ videoRenderer: { videoId: 'short' } }).cards).toEqual([]);
    expect(parseFeed({ contents: { a: { b: [1, 'x', null] } } }).cards).toEqual([]);
  });
  it('text() handles every form', () => {
    expect([text('a'), text({ simpleText: 'b' }), text({ runs: [{ text: 'c' }, { text: 'd' }] }), text({ content: 'e' }), text(5)]).toEqual(['a', 'b', 'cd', 'e', '']);
  });
  it('maps pages and card paths', () => {
    expect(['/', '/feed/subscriptions', '/results', '/@x', '/channel/UCx', '/watch', '/feed/history'].map(feedPageOf)).toEqual(['home', 'subscriptions', 'search', 'channel', 'channel', 'watch', 'history']);
    expect([cardPath({ id: 'x', kind: 'video' }), cardPath({ id: 'x', kind: 'short' }), cardPath({ id: 'x', kind: 'live' }), cardPath({ id: 'x', kind: 'playlist' })]).toEqual(['/watch?v=x', '/shorts/x', '/watch?v=x', '/playlist?list=x']);
  });
  it('reads the 2026 view count (a number beside a play icon) and the token of the suggestions, not of the comments', () => {
    const card = (id: string) => ({ lockupViewModel: { contentId: id, contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', metadata: { lockupMetadataViewModel: { title: { content: 'T' }, metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: 'Chan' } }] }, { metadataParts: [{ text: { content: '10M' }, accessibilityLabel: '10 million views' }, { text: { content: '15y ago' }, accessibilityLabel: '15 years ago' }] }] } } } } } });
    const c = parseFeed(card('abcdefghijk')).cards[0]!;
    expect([c.channel, c.views, c.age]).toEqual(['Chan', '10M views', '15y ago']);
    const tok = (t: string) => ({ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: t } } } });
    expect(nextToken({ contents: { twoColumnWatchNextResults: { results: { x: [tok('comments-token')] }, secondaryResults: { y: [card('abcdefghijk'), tok('upnext-token1')] } } } })).toBe('upnext-token1');
    expect(nextToken({ contents: { singleColumnWatchNextResults: { results: { results: { contents: [{ a: [tok('comments-token')] }, { b: [card('abcdefghijk'), tok('upnext-token2')] }] } } } } })).toBe('upnext-token2');
    expect(nextToken({ contents: [{ continuationItemViewModel: { continuationCommand: { innertubeCommand: { continuationCommand: { token: 'playlist-token' } } } } }] })).toBe('playlist-token');
  });
  it('tells the page from the response when it can', () => {
    expect(pageOfResponse({ endpoint: { browseEndpoint: { browseId: 'FEwhat_to_watch' } } })).toBe('home');
    expect(pageOfResponse({ endpoint: { browseEndpoint: { browseId: 'FEsubscriptions' } } })).toBe('subscriptions');
    expect(pageOfResponse({ endpoint: { browseEndpoint: { browseId: CH } } })).toBe('channel');
    expect(pageOfResponse({ estimatedResults: '100' })).toBe('search');
    expect(pageOfResponse({ contents: {} })).toBe(null);
  });
  it('feedInfo holds only counts and renderer names', () => {
    const p = parseFeed(home);
    const info = feedInfo(p.cards, p.renderers, p.more, 'initial', 1, 0);
    expect(info.kinds).toEqual({ video: 2, short: 2, live: 1, playlist: 1 });
    expect(info.from['video-with-context-renderer']).toBe(1);
    expect(info.renderers['rich-item-renderer']).toBeGreaterThan(0);
    const s = JSON.stringify(info);
    for (const leak of ['Synthetic', 'aaaaaaaaaa', CH, 'views', 'ago']) expect(s).not.toContain(leak);
  });
});

it('channel pictures come only from YouTube\'s avatar hosts', async () => {
  const { synthFeed } = await import('./fixtures/synth.mjs');
  const cards = parseFeed(synthFeed().home).cards.filter((c) => c.kind !== 'short');
  expect(cards.length).toBeGreaterThan(0);
  for (const c of cards) expect(c.avatar).toMatch(/^https:\/\/yt3\.(ggpht|googleusercontent)\.com\//);
  expect(avatarIn({ a: { url: 'https://evil.example/x.jpg', width: 900 }, b: { url: 'https://yt3.ggpht.com/y=s88', width: 88 } })).toBe('https://yt3.ggpht.com/y=s88');
});

describe('initialDataFromHtml', () => {
  it('reads the page data out of a YouTube page and leaves the rest alone', () => {
    const data = { contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { richGridRenderer: { contents: [{ richItemRenderer: { content: { videoRenderer: { videoId: 'abcdefghijk', title: { runs: [{ text: 'A </b> title' }] } } } } }] } } } }] } } };
    const html = `<html><script nonce="x">var ytInitialData = ${JSON.stringify(data)};</script><script>var other = 1;</script></html>`;
    expect(initialDataFromHtml(html)).toEqual(data);
    const parsed = parseFeed(initialDataFromHtml(html));
    expect(parsed.cards.map((c) => c.id)).toEqual(['abcdefghijk']);
  });
  it('accepts the window["ytInitialData"] form and a trailing statement', () => {
    const html = `<script>window["ytInitialData"] = {"a":1};if (window.ytcsi) {window.ytcsi.tick("pdr", null, '');}</script>`;
    expect(initialDataFromHtml(html)).toEqual({ a: 1 });
  });
  it('returns null for a page without it or with broken JSON', () => {
    expect(initialDataFromHtml('<html>nothing</html>')).toBeNull();
    expect(initialDataFromHtml('<script>var ytInitialData = {broken</script>')).toBeNull();
  });
});

describe('viewsIn', () => {
  it('reads the count from an accessible description when the rows have none', async () => {
    const { viewsIn } = await import('../src/core/feed.ts');
    expect(viewsIn({ a: { b: 'Song by Someone 1.2 million views 1 day ago 11 minutes, 4 seconds' } })).toBe('1.2M views');
    expect(viewsIn({ t: '3,401 watching' })).toBe('3,401 watching');
    expect(viewsIn({ t: 'nothing here' })).toBe('');
  });
});
