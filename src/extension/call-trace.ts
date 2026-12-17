/**
 * (17 Dec, owner: "update the diagnostic recording recipe and tell me what to do so it can find what calls it needs to make") Runs in youtube.com's
 * own page world (main-desk.ts). It notes the calls YouTube's own page makes when you like a comment, open its replies or post a reply, so TurboViewer
 * can make the same calls from its own buttons instead of guessing them.
 *
 * Nothing that identifies you or anything you wrote is kept: for each call only its endpoint path, the NAMES of the keys in what it sent and got back
 * (strings as their length only; the `context` block not at all), and, for each long token it sent, the key path in YouTube's own page data where that
 * token came from (key names only). The notes stay on this computer (youtube.com's localStorage, the last 40, for a day) and reach a recording through the feedback
 * toolbar's breadcrumbs (`yt-call`, replayed when a recording starts; plugins-boot.ts).
 */
const TRACED = /^\/youtubei\/v1\/(comment\/|like\/|feedback\b|next\b)/;
export const CALLS_KEY = 'tv-yt-calls';
export const LOADS_KEY = 'tv-yt-trace-loads';
export const TRACE_V = 4;
const KEY_OK = /^[A-Za-z_$][\w$]{0,60}$/;

/** The shape of a value: key names kept, strings as "s<length>", numbers "n", booleans "b", arrays as [length, shape of the first]. */
export function shapeOf(v: unknown, depth = 6): unknown {
  if (v === null) return 'null';
  if (typeof v === 'string') return 's' + v.length;
  if (typeof v === 'number') return 'n';
  if (typeof v === 'boolean') return 'b';
  if (Array.isArray(v)) return depth <= 0 ? ['a' + v.length] : [v.length, shapeOf(v[0], depth - 1)];
  if (typeof v !== 'object') return typeof v;
  if (depth <= 0) return 'o';
  const out: Record<string, unknown> = {};
  let n = 0;
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (n++ >= 30) { out['…'] = 'more'; break; }
    if (k === 'context') { out.context = 'o'; continue; }
    out[KEY_OK.test(k) ? k : '*'] = shapeOf(x, depth - 1);
  }
  return out;
}

/** The long strings a request sends (tokens), never the text you typed. */
export function tokensIn(v: unknown, out: string[] = [], key = '', depth = 0): string[] {
  if (out.length >= 6 || depth > 8) return out;
  if (typeof v === 'string') { if (v.length >= 16 && !/text|comment(?!Id)|query/i.test(key) && /^[\w%=+/.-]+$/.test(v)) out.push(v); return out; }
  if (Array.isArray(v)) { for (const x of v) tokensIn(x, out, key, depth + 1); return out; }
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v as Record<string, unknown>)) { if (k !== 'context') tokensIn(x, out, k, depth + 1); }
  return out;
}

/** Where in an object a string sits, as a path of key names ("a.b[].c"), or '' when it is not there. */
export function pathOf(root: unknown, want: string, budget = { n: 300_000 }): string {
  const walk = (v: unknown, path: string, depth: number): string => {
    if (--budget.n < 0 || depth > 60) return '';
    if (typeof v === 'string') return v === want ? path || '.' : '';
    if (Array.isArray(v)) { for (const x of v) { const p = walk(x, path + '[]', depth + 1); if (p) return p; } return ''; }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const p = walk(x, path + (path ? '.' : '') + (KEY_OK.test(k) ? k : '*'), depth + 1); if (p) return p;
    }
    return '';
  };
  return walk(root, '', 0);
}

export interface CallNote { at: number; path: string; page: string; sent: unknown; from: string[]; status?: number; got?: unknown }

export function startCallTrace(w: Window & { ytInitialData?: unknown }, fire: (type: string, detail: string) => void): (o: unknown) => void {
  const ring: unknown[] = [];
  const seen = (o: unknown): void => {
    const x = o as Record<string, unknown> | null;
    if (!x || typeof x !== 'object' || !(x.frameworkUpdates || x.onResponseReceivedEndpoints || x.contents || x.continuationContents)) return;
    ring.push(o); if (ring.length > 25) ring.shift();
  };
  const store = (n: CallNote): void => {
    try {
      const day = Date.now() - 864e5;
      const list = (JSON.parse(w.localStorage.getItem(CALLS_KEY) || '[]') as CallNote[]).filter((c) => c.at > day);
      list.push(n);
      w.localStorage.setItem(CALLS_KEY, JSON.stringify(list.slice(-40)));
    } catch { /* storage full or off */ }
    fire('tv-yt-call', JSON.stringify(n));
  };
  const page = () => { const p = w.location.pathname; return p === '/' ? 'home' : (p.split('/')[1] || 'other').slice(0, 20); };
  const note = (url: string, body: unknown, res: Promise<{ status: number; json?: unknown }> | null, bodyOnly = false): void => {
    let path = '';
    if (bodyOnly) path = url;
    else { try { path = new URL(url, w.location.href).pathname; } catch { return; } }
    if (!bodyOnly && !TRACED.test(path)) return;
    let sent: unknown = null;
    try { sent = typeof body === 'string' ? JSON.parse(body) : null; } catch { sent = null; }
    // a plain "next" is the watch page itself; only its continuations (comments, replies) matter here
    if (path === '/youtubei/v1/next' && !(sent as { continuation?: unknown } | null)?.continuation) return;
    const from: string[] = [];
    const roots = [w.ytInitialData, ...ring.slice().reverse()];
    for (const t of tokensIn(sent)) {
      let where = '';
      for (const r of roots) { where = pathOf(r, t); if (where) break; }
      from.push(where || 'not found');
    }
    const n: CallNote = { at: Date.now(), path, page: page(), sent: shapeOf(sent), from };
    if (!res) { store(n); return; }
    res.then((r) => { n.status = r.status; if (r.json !== undefined) n.got = shapeOf(r.json, 4); store(n); }, () => { n.status = -1; store(n); });
  };

  // (17 Dec, the owner's first recording held none: likely made in another tab) the notes are kept in youtube.com's own storage, so every tab sees
  // them; TurboViewer's isolated world asks for them with a plain event (its own localStorage is not the page's)
  w.document?.addEventListener('tv-yt-calls-ask', () => { try { fire('tv-yt-calls-list', w.localStorage.getItem(CALLS_KEY) || '[]'); } catch { fire('tv-yt-calls-list', '[]'); } });

  // (17 Dec, third recording empty too) every page load that runs this tracer is noted (time, page kind, ?tv=off, this tracer's version), so a recording
  // can tell whether the tab where the calls were made ran it at all (a tab opened before an update keeps the old scripts until it is reloaded)
  const loadAt = Date.now();
  try {
    const day = Date.now() - 864e5;
    const loads = (JSON.parse(w.localStorage.getItem(LOADS_KEY) || '[]') as { at: number }[]).filter((c) => c.at > day);
    loads.push({ at: loadAt, page: page(), off: /[?&]tv=off\b/.test(w.location.search), tv: TRACE_V } as never);
    w.localStorage.setItem(LOADS_KEY, JSON.stringify(loads.slice(-20)));
  } catch { /* storage off */ }
  // (17 Dec, fifth recording: the tracer ran on /?tv=off, the owner liked, replied and opened replies there, yet nothing was noted) counts per page
  // load of which way YouTube's own calls went, written onto this load's entry every few seconds: so the next recording says whether they pass
  // through window.fetch, XMLHttpRequest or neither, and whether our fetch is still the page's fetch
  const count: Record<string, number> = { fetch: 0, fetchYt: 0, xhrYt: 0, beaconYt: 0, bodies: 0 };
  let lastCount = '';
  const saveCount = () => {
    const c = JSON.stringify({ ...count, ours: w.fetch === ourFetch ? 1 : 0 });
    if (c === lastCount) return;
    lastCount = c;
    try {
      const loads = JSON.parse(w.localStorage.getItem(LOADS_KEY) || '[]') as { at: number; n?: unknown }[];
      const me = loads.find((l) => l.at === loadAt);
      if (me) { me.n = JSON.parse(c); w.localStorage.setItem(LOADS_KEY, JSON.stringify(loads)); }
    } catch { /* storage off */ }
  };
  w.setInterval?.(saveCount, 4000);
  w.document?.addEventListener('tv-yt-loads-ask', () => { try { fire('tv-yt-loads-list', w.localStorage.getItem(LOADS_KEY) || '[]'); } catch { fire('tv-yt-loads-list', '[]'); } });

  const origFetch = w.fetch;
  const ourFetch = function (input: RequestInfo | URL, init?: RequestInit) {
    const p = origFetch.call(w, input, init) as Promise<Response>;
    try {
      count.fetch!++;
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
      if (/\/youtubei\/v1\//.test(url)) count.fetchYt!++;
      if (TRACED.test((() => { try { return new URL(url, w.location.href).pathname; } catch { return ''; } })())) {
        const body = init?.body ?? null;
        const bodyP = typeof body === 'string' ? Promise.resolve(body) : input instanceof Request ? input.clone().text() : Promise.resolve('');
        void bodyP.then((b) => note(url, b, p.then(async (r) => ({ status: r.status, json: await r.clone().json().catch(() => undefined) })))).catch(() => undefined);
      }
    } catch { /* never break the page */ }
    return p;
  } as typeof fetch;
  // a page may refuse a fetch that does not look like the browser's own and fall back to another way of sending (unproven for YouTube); ours
  // answers like the original when asked what it is
  try { const native = Function.prototype.toString.call(origFetch); Object.defineProperty(ourFetch, 'toString', { value: () => native }); Object.defineProperty(ourFetch, 'name', { value: 'fetch' }); } catch { /* ignore */ }
  w.fetch = ourFetch;

  // the body YouTube builds for its own calls goes through JSON.stringify whatever sends it afterwards: an innertube body (one with
  // context.client) is noted here by its key names, so the shapes arrive even when the call itself goes past fetch and XMLHttpRequest
  const J = (w as unknown as { JSON?: JSON }).JSON ?? JSON;
  const stringify = J.stringify;
  let lastBody = 0;
  J.stringify = function (this: unknown, v: unknown, ...rest: unknown[]) {
    const out = (stringify as (...a: unknown[]) => string).call(this, v, ...rest);
    try {
      const o = v as { context?: { client?: unknown } } | null;
      if (o && typeof o === 'object' && o.context && typeof o.context === 'object' && o.context.client) {
        count.bodies!++;
        const keys = Object.keys(o).filter((k) => k !== 'context');
        if (keys.some((k) => /action|comment|reply|like|target|create|delete|feedback/i.test(k)) || (keys.includes('continuation') && page() === 'watch')) {
          const now = Date.now();
          if (now - lastBody > 50) { lastBody = now; pendingBody = { keys: keys.join(','), at: now }; setTimeout(() => noteBody(o, out), 400); }
        }
      }
    } catch { /* never break the page */ }
    return out;
  } as typeof J.stringify;
  let pendingBody: { keys: string; at: number } | null = null;
  const noteBody = (o: unknown, text: string) => {
    // the call itself was noted by fetch or XMLHttpRequest when its body matches one stored in the last second
    try {
      const day = Date.now() - 864e5;
      const list = (JSON.parse(w.localStorage.getItem(CALLS_KEY) || '[]') as CallNote[]).filter((c) => c.at > day);
      const same = list.some((c) => Date.now() - c.at < 2000 && JSON.stringify(c.sent) === JSON.stringify(shapeOf(o)));
      if (same) return;
    } catch { /* ignore */ }
    note('/youtubei/v1/(body only)', text, null, true);
    pendingBody = null;
  };

  const X = (w as unknown as { XMLHttpRequest?: typeof XMLHttpRequest }).XMLHttpRequest?.prototype;
  if (X) {
    const open = X.open, send = X.send;
    X.open = function (this: XMLHttpRequest & { __tvUrl?: string }, ...a: unknown[]) { try { this.__tvUrl = String(a[1]); } catch { /* ignore */ } return (open as (...x: unknown[]) => void).apply(this, a); } as typeof X.open;
    X.send = function (this: XMLHttpRequest & { __tvUrl?: string }, body?: Document | XMLHttpRequestBodyInit | null) {
      try {
        const url = this.__tvUrl;
        if (url && /\/youtubei\/v1\//.test(url)) {
          count.xhrYt!++;
          const xhr = this;
          note(url, body, new Promise((ok) => xhr.addEventListener('loadend', () => { let j: unknown; try { j = JSON.parse(xhr.responseText); } catch { j = undefined; } ok({ status: xhr.status, json: j }); }, { once: true })));
        }
      } catch { /* ignore */ }
      return send.call(this, body);
    };
  }
  const nav = (w as unknown as { navigator?: Navigator }).navigator;
  if (nav?.sendBeacon) {
    const beacon = nav.sendBeacon.bind(nav);
    try { nav.sendBeacon = (url: string | URL, data?: BodyInit | null) => { try { if (/\/youtubei\/v1\//.test(String(url))) count.beaconYt!++; } catch { /* ignore */ } return beacon(url, data); }; } catch { /* read-only */ }
  }
  return seen;
}
