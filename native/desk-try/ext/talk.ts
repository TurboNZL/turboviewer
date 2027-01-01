// In YouTube's own world: reads a video's comments with the same call YouTube's page makes. Reading only.
import { findCommentsToken, parseComments } from '../../../src/core/comments.ts';

type Cfg = { get(k: string): unknown };
document.addEventListener('tv-talk', (e) => void (async () => {
  const ask = JSON.parse(String((e as CustomEvent).detail)) as { video: string; next: string };
  const cfg = (k: string) => (window as unknown as { ytcfg?: Cfg }).ytcfg?.get(k);
  const call = async (body: object): Promise<unknown> => {
    const r = await fetch('/youtubei/v1/next?prettyPrint=false', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Youtube-Client-Name': String(cfg('INNERTUBE_CONTEXT_CLIENT_NAME')), 'X-Youtube-Client-Version': String(cfg('INNERTUBE_CONTEXT_CLIENT_VERSION')) },
      body: JSON.stringify({ context: cfg('INNERTUBE_CONTEXT'), ...body }),
    });
    if (!r.ok) throw new Error('http ' + r.status);
    return r.json();
  };
  let out: object;
  try {
    const token = ask.next || findCommentsToken(await call({ videoId: ask.video }));
    const page = token ? parseComments(await call({ continuation: token })) : null;
    out = page ? { state: 'done', ...page, count: page.count.replace(/\s*comments?$/i, '') } : { state: 'off', items: [] };
  } catch { out = { state: 'done', items: [], failed: true }; }
  document.dispatchEvent(new CustomEvent('tv-talk-done', { detail: JSON.stringify({ ...out, video: ask.video }) }));
})());
