// In YouTube's own world: reads a video's comments with the same call YouTube's page makes. Reading only.
import { findCommentsToken, parseComments } from '../../../src/core/comments.ts';
import { signedJson } from '../../../src/extension/yt-call.ts';

document.addEventListener('tv-talk', (e) => void (async () => {
  const ask = JSON.parse(String((e as CustomEvent).detail)) as { video: string; next: string; rt: string };
  // signed in where the page is, so that what you have liked shows as liked
  const call = async (body: Record<string, unknown>): Promise<unknown> => {
    const r = await signedJson('/youtubei/v1/next', body, true);
    if (r.why) throw new Error(r.why);
    return r.json;
  };
  let out: object;
  try {
    const token = ask.next || findCommentsToken(await call({ videoId: ask.video }));
    const page = token ? parseComments(await call({ continuation: token })) : null;
    out = page ? { state: 'done', ...page, count: page.count.replace(/\s*comments?$/i, '') } : { state: 'off', items: [] };
  } catch { out = { state: 'done', items: [], failed: true }; }
  document.dispatchEvent(new CustomEvent('tv-talk-done', { detail: JSON.stringify({ ...out, video: ask.video, rt: ask.rt }) }));
})());
