// What a plugin finds ready made. QuickJS is only the language: no window, no files, no network. The one way out is host.fetch, which the engine checks.
(() => {
  const enc = (s) => encodeURIComponent(String(s)).replace(/%20/g, '+');
  globalThis.URLSearchParams = class {
    constructor(init) { this.a = !init ? [] : Array.isArray(init) ? init.map(([k, v]) => [String(k), String(v)]) : typeof init === 'string' ? init.replace(/^\?/, '').split('&').filter(Boolean).map((p) => p.split('=').map((x) => decodeURIComponent((x || '').replace(/\+/g, ' ')))) : Object.entries(init).map(([k, v]) => [k, String(v)]); }
    set(k, v) { this.delete(k); this.a.push([String(k), String(v)]); }
    append(k, v) { this.a.push([String(k), String(v)]); }
    get(k) { const h = this.a.find((x) => x[0] === k); return h ? h[1] : null; }
    has(k) { return this.a.some((x) => x[0] === k); }
    delete(k) { this.a = this.a.filter((x) => x[0] !== k); }
    toString() { return this.a.map(([k, v]) => `${enc(k)}=${enc(v)}`).join('&'); }
  };
  const waiting = new Map(); let n = 0, def = null;
  const ask = (kind, what) => new Promise((ok, no) => { waiting.set(++n, { ok, no }); __ask(n, kind, JSON.stringify(what)); });
  globalThis.__answer = (id, json) => {
    const w = waiting.get(id), a = JSON.parse(json); waiting.delete(id); if (!w) return;
    if (a.error) { w.no(new Error(a.error)); return; }
    w.ok(a);
  };
  const host = {
    fetch: async (url, o = {}) => {
      const r = await ask('fetch', { url: String(url), method: o.method || 'GET', headers: o.headers || {}, body: o.body == null ? null : String(o.body) });
      return { ok: r.status >= 200 && r.status < 300, status: r.status, url: r.url, headers: { get: (k) => r.headers[String(k).toLowerCase()] ?? null }, text: async () => r.body, json: async () => JSON.parse(r.body) };
    },
    wait: (ms) => ask('wait', { ms: Number(ms) || 0 }),
    log: (...a) => __ask(0, 'log', JSON.stringify({ text: a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' ').slice(0, 500) })),
    store: { get: (k) => { const v = __get(String(k)); return v == null ? null : JSON.parse(v); }, set: (k, v) => __set(String(k), v == null ? null : JSON.stringify(v)) },
    settings: {},
  };
  globalThis.console = { log: host.log, warn: host.log, error: host.log };
  globalThis.plugin = (d) => { if (def) throw new Error('plugin() was called twice'); if (!d || typeof d !== 'object') throw new Error('plugin() needs an object'); def = d; };
  globalThis.__manifest = () => { if (!def) throw new Error('the file never called plugin({...})'); const { can = {}, ...rest } = def; return JSON.stringify({ ...rest, can: Object.keys(can).filter((k) => typeof can[k] === 'function') }); };
  globalThis.__call = (name, args, settings, app) => {
    const f = def && def.can && Object.prototype.hasOwnProperty.call(def.can, name) && def.can[name]; if (typeof f !== 'function') throw new Error(`this plugin cannot do "${name}"`);
    host.settings = Object.freeze(JSON.parse(settings)); host.app = Object.freeze(JSON.parse(app));
    globalThis.__out = null;
    Promise.resolve().then(() => f(JSON.parse(args), host)).then((v) => { __out = JSON.stringify({ ok: v === undefined ? null : v }); }, (e) => { __out = JSON.stringify({ error: String((e && e.message) || e).slice(0, 400) }); });
  };
})();
