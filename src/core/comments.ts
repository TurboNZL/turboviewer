/**
 * Comments for TurboViewer's own Shorts screen, read from YouTube's data responses (the `next` response of a video and its comment
 * continuations), not from YouTube's page. Two shapes are in use: the older `commentRenderer` objects, and the newer `commentViewModel`
 * keys whose text lives in `frameworkUpdates.entityBatchUpdate.mutations[].payload.commentEntityPayload`. Both are read; anything that
 * is not plainly a comment is skipped. Pure functions, unit tested with made-up shapes (the real ones are unverified until a device runs them).
 */
import { shortCount } from './numbers.ts';

/** cid: YouTube's id of the comment, and whether you liked or disliked it (24 Dec). pinned: the channel pinned it; hearted: the creator gave it a heart; creator: written by the video's channel; rt: the token that loads its replies (round 23). */
/** YouTube gives some old accounts no name: what their channel's address calls them (/user/Name, /@handle), else that they have none. */
function nameless(go: unknown): string {
  const url = JSON.stringify(go ?? null).match(/"canonicalBaseUrl":"\/(?:user\/|c\/|(?=@))([^"\/\\]{1,60})"/);
  return url ? url[1] : 'No name';
}
export interface Comment { author: string; text: string; likes: string; when: string; avatar: string; replies: string; pinned?: boolean; hearted?: boolean; creator?: boolean; rt?: string; cid?: string; liked?: boolean; disliked?: boolean }
export interface CommentPage { items: Comment[]; next: string; count: string }

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

/** The text of YouTube's `{simpleText}` or `{runs: [{text}]}` or `{content}` objects. */
export function textOf(v: unknown): string {
  if (typeof v === 'string') return v;
  if (!isObj(v)) return '';
  if (typeof v.simpleText === 'string') return v.simpleText;
  if (typeof v.content === 'string') return v.content;
  if (Array.isArray(v.runs)) return v.runs.map((r) => (isObj(r) && typeof r.text === 'string' ? r.text : '')).join('');
  return '';
}

/** Only YouTube's own picture hosts, always https (the overlay shows them as <img>). */
export function safePicture(u: unknown): string {
  if (typeof u !== 'string') return '';
  const url = u.startsWith('//') ? 'https:' + u : u;
  try {
    const p = new URL(url);
    return p.protocol === 'https:' && /(^|\.)(ggpht\.com|googleusercontent\.com|ytimg\.com)$/.test(p.hostname) ? p.href : '';
  } catch { return ''; }
}

function lastThumb(v: unknown): string {
  const list = isObj(v) && Array.isArray(v.thumbnails) ? v.thumbnails : Array.isArray(v) ? v : [];
  const t = list[list.length - 1] ?? list[0];
  return isObj(t) ? safePicture(t.url) : '';
}

function walk(v: unknown, visit: (o: Obj, path: string) => boolean | void, path = '', depth = 0): void {
  if (depth > 40) return;
  if (Array.isArray(v)) { for (const x of v) walk(x, visit, path, depth + 1); return; }
  if (!isObj(v)) return;
  if (visit(v, path) === true) return;
  for (const k of Object.keys(v)) walk(v[k], visit, path + '/' + k, depth + 1);
}

/** The continuation token that loads the first page of comments, from a `next` response (watch page or Short). */
export function findCommentsToken(resp: unknown): string {
  let token = '';
  walk(resp, (o) => {
    if (token) return true;
    const id = [o.panelIdentifier, o.sectionIdentifier, o.targetId, o.identifier].filter((x) => typeof x === 'string').join(' ');
    if (!/comment/i.test(id)) return;
    walk(o, (inner) => {
      if (token) return true;
      const cmd = isObj(inner.continuationCommand) ? inner.continuationCommand : null;
      if (cmd && typeof cmd.token === 'string' && cmd.token) { token = cmd.token; return true; }
    });
    return true;
  });
  return token;
}

/** The comments in a continuation response, the token for the next page ('' when there is none) and the total count when given. */
export function parseComments(resp: unknown): CommentPage {
  const items: Comment[] = [];
  let next = '', count = '';
  // newer shape: the entity store, keyed by comment key
  const entities = new Map<string, Obj>(), states = new Map<string, string>();
  walk(resp, (o) => {
    const p = isObj(o.payload) ? o.payload : null;
    if (p && isObj(p.engagementToolbarStateEntityPayload)) { const t = p.engagementToolbarStateEntityPayload, k = typeof t.key === 'string' ? t.key : typeof o.entityKey === 'string' ? o.entityKey : ''; if (k && typeof t.likeState === 'string') states.set(k, t.likeState); return true; }
    if (p && isObj(p.commentEntityPayload)) {
      const c = p.commentEntityPayload;
      const key = typeof o.entityKey === 'string' ? o.entityKey : isObj(c.properties) && typeof c.properties.commentKey === 'string' ? c.properties.commentKey : '';
      if (key) entities.set(key, c);
      return true;
    }
  });
  const fromEntity = (c: Obj): Comment | null => {
    const pr = isObj(c.properties) ? c.properties : {}, au = isObj(c.author) ? c.author : {}, tb = isObj(c.toolbar) ? c.toolbar : {};
    const text = textOf(pr.content);
    if (!text) return null;
    const hearted = tb.heartState === 'TOOLBAR_HEART_STATE_HEARTED' || (isObj(tb.heartState) && tb.heartState.hearted === true);
    const cid = typeof pr.commentId === 'string' && /^[\w.-]{10,130}$/.test(pr.commentId) ? pr.commentId : '', st = states.get(typeof pr.toolbarStateKey === 'string' ? pr.toolbarStateKey : '') ?? '';
    return { ...(cid ? { cid } : {}), ...(/_LIKED$/.test(st) ? { liked: true } : /_DISLIKED$/.test(st) ? { disliked: true } : {}), author: textOf(au.displayName) || nameless(au.channelCommand), text, likes: shortCount(textOf(tb.likeCountNotliked) || textOf(tb.likeCountLiked)), when: textOf(pr.publishedTime), avatar: safePicture(au.avatarThumbnailUrl), replies: shortCount(textOf(tb.replyCount)), pinned: !!textOf(pr.pinnedText), hearted, creator: au.isCreator === true };
  };
  const fromRenderer = (r: Obj): Comment | null => {
    const text = textOf(r.contentText);
    if (!text) return null;
    let hearted = false;
    walk(r.actionButtons, (o) => { if (isObj(o.creatorHeartRenderer)) { hearted = o.creatorHeartRenderer.isHearted === true; return true; } });
    // (the phone's site still sends this shape) which of its two buttons is pressed says whether you liked or disliked it
    const btns = isObj(r.actionButtons) && isObj(r.actionButtons.commentActionButtonsRenderer) ? r.actionButtons.commentActionButtonsRenderer : {};
    const pressed = (k: string) => { const b = btns[k]; return isObj(b) && isObj(b.toggleButtonRenderer) && b.toggleButtonRenderer.isToggled === true; };
    const cid = typeof r.commentId === 'string' && /^[\w.-]{10,130}$/.test(r.commentId) ? r.commentId : '';
    return { ...(cid ? { cid } : {}), ...(pressed('likeButton') ? { liked: true } : pressed('dislikeButton') ? { disliked: true } : {}), author: textOf(r.authorText) || nameless(r.authorEndpoint), text, likes: shortCount(textOf(r.voteCount)), when: textOf(r.publishedTimeText), avatar: lastThumb(r.authorThumbnail), replies: shortCount(textOf(r.replyCount)), pinned: !!r.pinnedCommentBadge, hearted, creator: r.authorIsChannelOwner === true };
  };
  const seen = new Set<string>();
  walk(resp, (o, path) => {
    if (isObj(o.commentThreadRenderer)) {
      const t = o.commentThreadRenderer;
      let c: Comment | null = null;
      const vm = isObj(t.commentViewModel) && isObj(t.commentViewModel.commentViewModel) ? t.commentViewModel.commentViewModel : isObj(t.commentViewModel) ? t.commentViewModel : null;
      if (vm && typeof vm.commentKey === 'string' && entities.has(vm.commentKey)) c = fromEntity(entities.get(vm.commentKey)!);
      if (!c && isObj(t.comment) && isObj(t.comment.commentRenderer)) c = fromRenderer(t.comment.commentRenderer);
      if (c) {
        if (vm && textOf(vm.pinnedText)) c.pinned = true;
        // the token that loads this comment's replies (only inside the thread's own replies part, never the page's next page)
        walk(t.replies, (inner) => { const cc = isObj(inner.continuationCommand) ? inner.continuationCommand : null; if (cc && typeof cc.token === 'string' && cc.token) { c!.rt = cc.token; return true; } });
        items.push(c); seen.add(c.author + '\n' + c.text);
      }
      return true;
    }
    if (isObj(o.commentRenderer) && !path.includes('commentThreadRenderer')) {
      const c = fromRenderer(o.commentRenderer);
      if (c && !seen.has(c.author + '\n' + c.text)) { items.push(c); seen.add(c.author + '\n' + c.text); }
      return true;
    }
    if (isObj(o.continuationItemRenderer) && !next) {
      walk(o.continuationItemRenderer, (inner) => {
        const cmd = isObj(inner.continuationCommand) ? inner.continuationCommand : null;
        if (cmd && typeof cmd.token === 'string' && cmd.token) { next = cmd.token; return true; }
      });
      return true;
    }
    if (isObj(o.commentsHeaderRenderer) && !count) { count = shortCount(textOf(o.commentsHeaderRenderer.countText) || textOf(o.commentsHeaderRenderer.commentsCount)); return true; }
  });
  // an entity store with no thread objects (some responses only carry the store): take its comments in order
  if (!items.length) for (const c of entities.values()) { const x = fromEntity(c); if (x) items.push(x); }
  return { items, next, count };
}

/** Which comment the replies belong to, in the asker's own words: a short name (the extension) or the token itself (the app). It only comes back with them. */
export const replyKey = (k: unknown): string => (typeof k === 'string' && /^[\w%=.-]{1,6000}$/.test(k) ? k : '');
