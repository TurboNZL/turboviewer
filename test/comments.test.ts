import { describe, expect, it } from 'vitest';
import { findCommentsToken, parseComments, safePicture, textOf } from '../src/core/comments.ts';

describe('comments', () => {
  it('finds the comments token in a next response, not another continuation', () => {
    const resp = {
      contents: { x: { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'RELATED' } } } } },
      engagementPanels: [
        { engagementPanelSectionListRenderer: { panelIdentifier: 'engagement-panel-structured-description', content: { continuationCommand: { token: 'DESC' } } } },
        { engagementPanelSectionListRenderer: { panelIdentifier: 'engagement-panel-comments-section', content: { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: [{ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'COMMENTS' } } } }] } }] } } } },
      ],
    };
    expect(findCommentsToken(resp)).toBe('COMMENTS');
    expect(findCommentsToken({ a: 1 })).toBe('');
  });

  it('reads the older commentRenderer shape and the next page token', () => {
    const resp = {
      onResponseReceivedEndpoints: [{ reloadContinuationItemsCommand: { continuationItems: [
        { commentsHeaderRenderer: { countText: { runs: [{ text: '1,234' }, { text: ' Comments' }] } } },
        { commentThreadRenderer: { comment: { commentRenderer: { authorText: { simpleText: '@someone' }, contentText: { runs: [{ text: 'Nice ' }, { text: 'video' }] }, voteCount: { simpleText: '12' }, publishedTimeText: { runs: [{ text: '2 days ago' }] }, authorThumbnail: { thumbnails: [{ url: 'https://yt3.ggpht.com/a=s48' }, { url: 'https://yt3.ggpht.com/a=s88' }] } } } } },
        { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'MORE' } } } },
      ] } }],
    };
    const p = parseComments(resp);
    expect(p.count).toBe('1.2K Comments');
    expect(p.next).toBe('MORE');
    expect(p.items).toEqual([{ author: '@someone', text: 'Nice video', likes: '12', when: '2 days ago', avatar: 'https://yt3.ggpht.com/a=s88', replies: '', pinned: false, hearted: false, creator: false }]);
  });

  it('reads the newer entity shape through the thread keys', () => {
    const resp = {
      onResponseReceivedEndpoints: [{ appendContinuationItemsAction: { continuationItems: [
        { commentThreadRenderer: { commentViewModel: { commentViewModel: { commentKey: 'K1' } } } },
        { commentThreadRenderer: { commentViewModel: { commentViewModel: { commentKey: 'K2' } } } },
      ] } }],
      frameworkUpdates: { entityBatchUpdate: { mutations: [
        { entityKey: 'K2', payload: { commentEntityPayload: { properties: { content: { content: 'second' }, publishedTime: '1 hour ago' }, author: { displayName: '@b', avatarThumbnailUrl: 'https://evil.example/x.png' }, toolbar: { likeCountNotliked: '3', replyCount: '1' } } } },
        { entityKey: 'K1', payload: { commentEntityPayload: { properties: { content: { content: 'first' } }, author: { displayName: '@a', avatarThumbnailUrl: 'https://yt3.ggpht.com/z' }, toolbar: {} } } },
      ] } },
    };
    const p = parseComments(resp);
    expect(p.items.map((c) => c.text)).toEqual(['first', 'second']);
    expect(p.items[1]).toMatchObject({ author: '@b', likes: '3', replies: '1', avatar: '' });
    expect(p.items[0]!.avatar).toBe('https://yt3.ggpht.com/z');
    expect(p.next).toBe('');
  });

  it('keeps only YouTube picture hosts and reads text objects', () => {
    expect(safePicture('//yt3.ggpht.com/a')).toBe('https://yt3.ggpht.com/a');
    expect(safePicture('http://yt3.ggpht.com/a')).toBe('');
    expect(safePicture('https://i.ytimg.com/vi/x/hq.jpg')).toBe('https://i.ytimg.com/vi/x/hq.jpg');
    expect(safePicture('javascript:alert(1)')).toBe('');
    expect(textOf({ runs: [{ text: 'a' }, { text: 'b' }] })).toBe('ab');
    expect(textOf(null)).toBe('');
  });
});

describe('pinned comments, creator hearts and replies (round 23, made-up shapes)', () => {
  it('reads them from the older renderer shape', () => {
    const resp = { onResponseReceivedEndpoints: [{ reloadContinuationItemsCommand: { continuationItems: [
      { commentThreadRenderer: {
        comment: { commentRenderer: { authorText: { simpleText: '@maker' }, contentText: { runs: [{ text: 'Pinned hello' }] }, pinnedCommentBadge: {}, authorIsChannelOwner: true,
          actionButtons: { commentActionButtonsRenderer: { creatorHeart: { creatorHeartRenderer: { isHearted: true } } } } } },
        replies: { commentRepliesRenderer: { contents: [{ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'REPLYTOKEN' } } } }] } },
      } },
      { commentThreadRenderer: { comment: { commentRenderer: { authorText: { simpleText: '@viewer' }, contentText: { simpleText: 'Plain' } } } } },
      { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'NEXTPAGE' } } } },
    ] } }] };
    const p = parseComments(resp);
    expect(p.items[0]).toMatchObject({ author: '@maker', pinned: true, hearted: true, creator: true, rt: 'REPLYTOKEN' });
    expect(p.items[1]).toMatchObject({ pinned: false, hearted: false, creator: false });
    expect(p.items[1].rt).toBeUndefined();
    expect(p.next).toBe('NEXTPAGE');
  });
  it('reads them from the entity shape', () => {
    const resp = {
      onResponseReceivedEndpoints: [{ reloadContinuationItemsCommand: { continuationItems: [{ commentThreadRenderer: { commentViewModel: { commentViewModel: { commentKey: 'k1', pinnedText: 'Pinned by @maker' } },
        replies: { commentRepliesRenderer: { subThreads: [{ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'RT1' } } } }] } } } }] } }],
      frameworkUpdates: { entityBatchUpdate: { mutations: [{ entityKey: 'k1', payload: { commentEntityPayload: { properties: { content: { content: 'Hi' }, commentKey: 'k1' }, author: { displayName: '@maker', isCreator: true }, toolbar: { heartState: 'TOOLBAR_HEART_STATE_HEARTED', replyCount: '3' } } } }] } },
    };
    expect(parseComments(resp).items[0]).toMatchObject({ text: 'Hi', pinned: true, hearted: true, creator: true, rt: 'RT1', replies: '3' });
  });
  it('reads YouTube’s id of a comment and whether you liked it, in both shapes', () => {
    const id = 'Ugyy2G5xdRISEhCQmNZ4AaABAg';
    const now = { frameworkUpdates: { entityBatchUpdate: { mutations: [
      { entityKey: 'c1', payload: { commentEntityPayload: { properties: { commentKey: 'c1', commentId: id, toolbarStateKey: 's1', content: { content: 'hi' } }, author: { displayName: 'A' }, toolbar: {} } } },
      { entityKey: 's1', payload: { engagementToolbarStateEntityPayload: { key: 's1', likeState: 'TOOLBAR_LIKE_STATE_LIKED' } } }] } } };
    expect(parseComments(now).items[0]).toMatchObject({ cid: id, liked: true });
    const old = (k: string) => ({ commentThreadRenderer: { comment: { commentRenderer: { commentId: id, contentText: { simpleText: 'hi' }, authorText: { simpleText: 'A' }, actionButtons: { commentActionButtonsRenderer: { [k]: { toggleButtonRenderer: { isToggled: true } } } } } } } });
    expect(parseComments(old('dislikeButton')).items[0]).toMatchObject({ cid: id, disliked: true });
  });
  it('names someone YouTube gives no name by their channel’s address', () => {
    const by = (author: object) => parseComments({ frameworkUpdates: { entityBatchUpdate: { mutations: [{ entityKey: 'c1', payload: { commentEntityPayload: { properties: { commentKey: 'c1', content: { content: 'hi' } }, author: { displayName: '', ...author }, toolbar: {} } } }] } } }).items[0].author;
    const at = (u: string) => ({ channelCommand: { innertubeCommand: { browseEndpoint: { canonicalBaseUrl: u } } } });
    expect(by(at('/user/MadeUpName'))).toBe('MadeUpName'); expect(by(at('/@made-up'))).toBe('@made-up'); expect(by({})).toBe('No name'); expect(by(at('/channel/UCxxxxxxxxxxxxxxxxxxxxxx'))).toBe('No name');
  });
});
