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
  it('reads the hide and mark-as-read tokens from a notification', () => {
    const hide = 'H'.repeat(30), rd = 'R'.repeat(30);
    const n = parseNotifications({ notificationRenderer: { shortMessage: { simpleText: 'x' }, recordClickEndpoint: { recordNotificationInteractionsEndpoint: { serializedInteractionsRequest: rd } },
      contextualMenu: { menuRenderer: { items: [{ menuServiceItemRenderer: { serviceEndpoint: { feedbackEndpoint: { feedbackToken: hide } } } }, { menuServiceItemRenderer: { serviceEndpoint: { feedbackEndpoint: { feedbackToken: 'bad token!' } } } }] } } } });
    expect(n[0]).toMatchObject({ hide, rd });
  });
  it('never takes the menu’s hide request for the one that marks as read, whichever comes first', () => {
    const rec = (t: string) => ({ recordNotificationInteractionsEndpoint: { serializedInteractionsRequest: t } }), h = 'H'.repeat(30), r = 'R'.repeat(30);
    const n = parseNotifications({ notificationRenderer: { shortMessage: { simpleText: 'x' }, contextualMenu: { menuRenderer: { items: [{ menuServiceItemRenderer: { serviceEndpoint: rec(h) } }] } }, recordClickEndpoint: rec(r) } });
    expect([n[0]!.rd, n[0]!.hideRec, n[0]!.hide]).toEqual([r, h, undefined]);
    expect(parseNotifications({ notificationRenderer: { shortMessage: { simpleText: 'x' }, contextualMenu: rec(h) } })[0]!.rd).toBeUndefined();
  });
  it('copes with nothing', () => { expect(parseNotifications(null)).toEqual([]); expect(parseNotifications({})).toEqual([]); });
});
