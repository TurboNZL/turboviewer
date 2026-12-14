import { describe, expect, it } from 'vitest';
import { parseNotifications } from '../src/core/notifications.ts';

// a made-up answer in the shape YouTube's web page gets (multiPageMenuRenderer > sections > items > notificationRenderer)
const menu = { actions: [{ openPopupAction: { popup: { multiPageMenuRenderer: { sections: [{ multiPageMenuNotificationSectionRenderer: { items: [
  { notificationRenderer: { shortMessage: { simpleText: 'Channel A uploaded: Video one' }, sentTimeText: { simpleText: '2 hours ago' }, read: false,
    thumbnail: { thumbnails: [{ url: 'https://yt3.ggpht.com/abc=s88' }] }, videoThumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg' }] },
    navigationEndpoint: { watchEndpoint: { videoId: 'aaaaaaaaaaa' } } } },
  { notificationRenderer: { shortMessage: { runs: [{ text: 'Channel B ' }, { text: 'posted' }] }, sentTimeText: { simpleText: '1 day ago' }, read: true,
    thumbnail: { thumbnails: [{ url: 'https://evil.example/x.png' }] }, navigationEndpoint: { commandMetadata: { webCommandMetadata: { url: 'https://evil.example/' } } } } },
  { continuationItemRenderer: {} },
] } }] } } } }] };

describe('notifications', () => {
  it('reads rows and keeps only YouTube pictures and paths', () => {
    const n = parseNotifications(menu);
    expect(n).toHaveLength(2);
    expect(n[0]).toEqual({ text: 'Channel A uploaded: Video one', when: '2 hours ago', path: '/watch?v=aaaaaaaaaaa', thumb: 'https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg', avatar: 'https://yt3.ggpht.com/abc=s88', read: false });
    expect(n[1]).toMatchObject({ text: 'Channel B posted', path: '', avatar: '', read: true });
  });
  it('copes with nothing', () => { expect(parseNotifications(null)).toEqual([]); expect(parseNotifications({})).toEqual([]); });
});
