/**
 * comment-acts.js: the script of the Android app's hidden comment page (MainActivity.commentCmd), YouTube's desktop video page in a view nobody sees. It presses
 * YouTube's own buttons for a comment (yt-comments.ts) and hands the answer to the app. The video there never plays: this page is only for its comments.
 */
import { commentAct, type CommentAct, type CommentDone } from './yt-comments.ts';

type W = Window & { __tvCommentAct?: (json: string) => void; TVBridge?: { commentDone?: (j: string) => void } };
const w = window as unknown as W;
if (!w.__tvCommentAct) {
  const quiet = () => { for (const v of document.querySelectorAll('video')) { v.muted = true; if (!v.paused) v.pause(); } };
  document.addEventListener('play', quiet, true); setInterval(quiet, 1000);
  w.__tvCommentAct = (json) => {
    let a: CommentAct & { v?: string }; try { a = JSON.parse(json) as typeof a; } catch { return; }
    const tell = (r: CommentDone) => { try { w.TVBridge?.commentDone?.(JSON.stringify({ id: a.v ?? '', done: r })); } catch { /* the app is gone */ } };
    void commentAct(document, a).then(tell, () => tell({ n: a.n, ok: false, why: 'refused' }));
  };
}
