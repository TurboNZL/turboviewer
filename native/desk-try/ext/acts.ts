// Beside YouTube's page: presses YouTube's own comment buttons and asks for its lists for ours, with the released code.
import { commentAct, type CommentAct } from '../../../src/extension/yt-comments.ts';
import { startActs } from '../../../src/extension/yt-acts.ts';

startActs((type, detail) => document.dispatchEvent(new CustomEvent(type, { detail })));

document.addEventListener('tv-comment', (e) => {
  const a = JSON.parse(String((e as CustomEvent).detail)) as CommentAct;
  const tell = (r: object) => document.dispatchEvent(new CustomEvent('tv-comment-done', { detail: JSON.stringify(r) }));
  void commentAct(document, a).then(tell, () => tell({ n: a.n, ok: false, why: 'refused' }));
});
