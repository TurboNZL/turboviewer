/** YouTube's own calls, made from its page world with the page's sign-in (www.youtube.com in the extension, m.youtube.com in the app). */
async function authHeader(): Promise<string> {
  const jar = new Map(document.cookie.split(/;\s*/).map((c) => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)] as [string, string]; }));
  const sid = jar.get('SAPISID') || jar.get('__Secure-3PAPISID');
  if (!sid) return '';
  const ts = Math.floor(Date.now() / 1000), origin = location.origin;
  const hash = async (v: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${ts} ${v} ${origin}`)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const h = await hash(sid);
  const p1 = jar.get('__Secure-1PAPISID'), p3 = jar.get('__Secure-3PAPISID');
  return `SAPISIDHASH ${ts}_${h}` + (p1 ? ` SAPISID1PHASH ${ts}_${await hash(p1)}` : '') + (p3 ? ` SAPISID3PHASH ${ts}_${await hash(p3)}` : '');
}
/** One of YouTube's own signed-in calls (Watch later, dislike, feedback, a playlist); its answer, or a short reason (a word, for the page to show). */
export async function signedJson(path: string, body: Record<string, unknown>, anon = false): Promise<{ json?: unknown; why: string }> {
  try {
    const cfg = (window as unknown as { ytcfg?: { get: (k: string) => unknown } }).ytcfg;
    const ctx = cfg?.get('INNERTUBE_CONTEXT');
    if (!ctx) return { why: 'not ready' };
    const auth = await authHeader();
    if (!auth && !anon) return { why: 'not signed in' };
    const headers: Record<string, string> = {
      'content-type': 'application/json', ...(auth ? { authorization: auth } : {}), 'x-origin': location.origin,
      'x-goog-authuser': String(cfg!.get('SESSION_INDEX') ?? '0'),
      'x-youtube-client-name': String(cfg!.get('INNERTUBE_CONTEXT_CLIENT_NAME') ?? '1'), 'x-youtube-client-version': String(cfg!.get('INNERTUBE_CONTEXT_CLIENT_VERSION') ?? ''),
    };
    const page = cfg!.get('DELEGATED_SESSION_ID'); if (typeof page === 'string' && page) headers['x-goog-pageid'] = page;
    const r = await fetch(path + '?prettyPrint=false', { method: 'POST', credentials: 'include', headers, body: JSON.stringify({ context: ctx, ...body }) });
    if (!r.ok) return { why: `refused ${r.status}` };
    // read here, marked as our own call: meta.js hands every answer the page reads to the feed collector, which would file it under the page on screen
    const t = await r.text(), w = window as unknown as { __tvOwnCall?: boolean };
    w.__tvOwnCall = true;
    try { return { json: JSON.parse(t) as unknown, why: '' }; } finally { w.__tvOwnCall = false; }
  } catch { return { why: 'failed' }; }
}
export async function signedCall(path: string, body: Record<string, unknown>): Promise<string> {
  const r = await signedJson(path, body);
  if (r.why) return r.why;
  const st = (r.json as { status?: string } | null)?.status;
  return st === undefined || st === 'STATUS_SUCCEEDED' ? '' : 'refused';
}
