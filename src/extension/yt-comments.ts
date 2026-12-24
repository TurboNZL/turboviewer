/**
 * Liking, disliking, replying and commenting (24 Dec, owner: "it should simply require loading the script the button press triggers in the backend page"). No
 * call is made here: YouTube's own comments are loaded in its page behind ours, unseen, the comment is found by its id, and YouTube's own button is
 * pressed, so its script does what it always does. The answer is what that button then says. Signed out nothing is pressed (YouTube would open a sign-in
 * box nobody sees). Always YouTube's DESKTOP page: the phone site's comment list only draws the icons. The app keeps a hidden view on it for this
 * (MainActivity.commentCmd, comment-acts.ts), opened at the comment itself (`lc=`), so it is among the first.
 */
export interface CommentAct { act: 'like' | 'dislike' | 'reply' | 'new'; cid?: string; text?: string; n: number }
export interface CommentDone { n: number; ok: boolean; why?: 'signin' | 'gone' | 'refused' | 'off'; liked?: boolean; disliked?: boolean; likes?: string }

const CSS_ID = 'tv-ytc-css';
// Unseen is not `display:none`: YouTube loads comments only when they are laid out and in the window. The part that asks for the next page is kept at the top.
const CSS = 'html.tv-ytc.tv-ytc.tv-ytc.tv-ytc ytd-comments#comments{display:block!important;position:fixed!important;left:0!important;top:0!important;width:640px!important;z-index:-1!important;opacity:0!important;pointer-events:none!important}'
  + 'html.tv-ytc ytd-comments ytd-continuation-item-renderer{position:fixed!important;left:0!important;top:0!important;width:300px!important;height:60px!important;display:block!important}';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function until<T>(f: () => T | null | undefined | false, ms: number, every = 150): Promise<T | null> {
  for (const end = Date.now() + ms; ;) { const v = f(); if (v) return v; if (Date.now() > end) return null; await wait(every); }
}
export const COMMENT_ID = /^[\w-]{10,60}(\.[\w-]{10,60})?$/;
const signedIn = (doc: Document) => /(^|;\s*)(SAPISID|__Secure-3PAPISID)=/.test(doc.cookie);

/** YouTube's element for a comment: its time is a link that names the comment (lc=<id>). */
function find(doc: Document, cid: string): HTMLElement | null {
  for (const a of doc.querySelectorAll<HTMLAnchorElement>('ytd-comments a[href*="lc="]')) {
    if (new URLSearchParams((a.getAttribute('href') ?? '').split('?')[1] ?? '').get('lc') === cid) return a.closest<HTMLElement>('ytd-comment-view-model, ytd-comment-renderer') ?? a.closest<HTMLElement>('ytd-comment-thread-renderer');
  }
  return null;
}
const threadOf = (el: HTMLElement) => el.closest<HTMLElement>('ytd-comment-thread-renderer');
const press = (el: Element | null | undefined): boolean => { const b = (el?.matches('button') ? el : el?.querySelector('button') ?? el) as HTMLElement | null; if (!b) return false; b.click(); return true; };
const label = (b: Element) => `${b.getAttribute('aria-label') ?? ''} ${b.textContent ?? ''}`;
const byLabel = (el: ParentNode, re: RegExp) => [...el.querySelectorAll<HTMLElement>('button')].find((b) => re.test(label(b))) ?? null;
const likeBtn = (el: HTMLElement) => el.querySelector<HTMLElement>('#like-button button') ?? byLabel(el, /^\s*like\b/i);
const dislikeBtn = (el: HTMLElement) => el.querySelector<HTMLElement>('#dislike-button button') ?? byLabel(el, /^\s*dislike\b/i);
const replyBtn = (el: HTMLElement) => el.querySelector<HTMLElement>('#reply-button-end button') ?? byLabel(el, /^\s*reply\b/i);
const on = (b: Element | null) => b?.getAttribute('aria-pressed') === 'true';

let uses = 0;
async function withComments<T>(doc: Document, f: () => Promise<T>): Promise<T> {
  if (!doc.getElementById(CSS_ID)) { const st = doc.createElement('style'); st.id = CSS_ID; st.textContent = CSS; doc.documentElement.appendChild(st); }
  uses++; doc.documentElement.classList.add('tv-ytc');
  try { return await f(); } finally { if (!--uses) doc.documentElement.classList.remove('tv-ytc'); } // YouTube stops loading more; what it loaded stays
}
async function reach(doc: Document, cid: string): Promise<HTMLElement | null> {
  const top = cid.split('.')[0]!, main = await until(() => find(doc, top), 25_000);
  if (!main || top === cid) return main;
  const th = threadOf(main); if (!th) return null; // a reply: its thread is opened first
  for (let i = 0; i < 6; i++) {
    const hit = find(doc, cid); if (hit) return hit;
    press(th.querySelector('#more-replies:not([hidden]) button, #more-replies-sub-thread:not([hidden]) button') ?? th.querySelector('ytd-comment-replies-renderer ytd-continuation-item-renderer button') ?? byLabel(th, /\brepl(y|ies)\b.*\d|\d.*\brepl(y|ies)\b|more repl/i));
    const got = await until(() => find(doc, cid), 3000); if (got) return got;
  }
  return null;
}
/** Writes into YouTube's own box and presses its send button. */
async function write(box: ParentNode, text: string): Promise<boolean> {
  const field = await until(() => box.querySelector<HTMLElement>('#contenteditable-root, textarea, [contenteditable="true"]'), 5000); if (!field) return false;
  if (field instanceof HTMLTextAreaElement || field.tagName === 'TEXTAREA') (field as HTMLTextAreaElement).value = text; else field.textContent = text;
  field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: text }));
  const send = await until(() => { const b = box.querySelector<HTMLElement>('#submit-button button') ?? byLabel(box, /^\s*(comment|reply|send|post)\s*$/i); return b && !b.hasAttribute('disabled') && b.getAttribute('aria-disabled') !== 'true' ? b : null; }, 3000);
  if (!send) return false;
  send.click();
  // YouTube closes or empties its box once it took the text
  return !!(await until(() => !field.isConnected || !(field.textContent || (field as HTMLTextAreaElement).value) || !field.offsetParent, 10_000));
}

export async function commentAct(doc: Document, a: CommentAct): Promise<CommentDone> {
  const no = (why: CommentDone['why']): CommentDone => ({ n: a.n, ok: false, why });
  if (!signedIn(doc)) return no('signin');
  const text = (a.text ?? '').trim().slice(0, 10_000);
  if ((a.act === 'reply' || a.act === 'new') && !text) return no('refused');
  return withComments(doc, async () => {
    if (a.act === 'new') {
      const open = await until(() => doc.querySelector<HTMLElement>('ytd-comment-simplebox-renderer #placeholder-area'), 20_000); if (!open) return no('off');
      open.click();
      return (await write(doc.querySelector('ytd-comment-simplebox-renderer') ?? doc, text)) ? { n: a.n, ok: true } : no('refused');
    }
    if (!a.cid || !COMMENT_ID.test(a.cid)) return no('gone');
    const el = await reach(doc, a.cid); if (!el) return no('gone');
    if (a.act === 'reply') {
      if (!press(replyBtn(el))) return no('off');
      return (await write(el.querySelector('#reply-dialog') ?? el, text)) ? { n: a.n, ok: true } : no('refused');
    }
    const b = a.act === 'like' ? likeBtn(el) : dislikeBtn(el); if (!b) return no('off');
    const was = on(b); b.click();
    const took = await until(() => on(a.act === 'like' ? likeBtn(el) : dislikeBtn(el)) !== was, 4000);
    const likes = (el.querySelector('#vote-count-middle')?.textContent ?? '').trim();
    return { n: a.n, ok: !!took, ...(took ? {} : { why: 'refused' as const }), liked: on(likeBtn(el)), disliked: on(dislikeBtn(el)), ...(/^[\d.,]+\s?[KMB]?$/i.test(likes) || !likes ? { likes } : {}) };
  });
}
