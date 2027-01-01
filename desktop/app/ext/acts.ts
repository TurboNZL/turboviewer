// Presses YouTube's own comment buttons for ours, with the released code. (YouTube's lists are asked for by main-desk.js, which the extension already runs.)
import { commentAct, type CommentAct } from '../../../src/extension/yt-comments.ts';

document.addEventListener('tv-comment', (e) => {
  const a = JSON.parse(String((e as CustomEvent).detail)) as CommentAct;
  const tell = (r: object) => document.dispatchEvent(new CustomEvent('tv-comment-done', { detail: JSON.stringify(r) }));
  void commentAct(document, a).then(tell, () => tell({ n: a.n, ok: false, why: 'refused' }));
});
