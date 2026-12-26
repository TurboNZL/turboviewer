import { allWatches, putWatches, getMeta, setMeta, serveDb, local, useHelper, alsoKnown } from './db.ts';
import { learner } from './learn.ts';
import { pictureInPage } from '../core/avatar-repair.ts';
import { helperLine, type Helper, type Line } from './helper-line.ts';
import { makeBackup } from '../core/backup.ts';
import { autoCheckOn, checkInstalled, checkNow, lastState, setBadge, writeSafetyCopy, canUseHelper, findPhones } from './updater.ts';
import { getPeers, linkSetup, linkTick, syncPeer, type Request } from './link-sync.ts';
import type { Watch } from '../core/model.ts';
import { QUALITIES, normalizeLook } from '../core/look.ts';
import { TWITCH_CLIENT_ID, TWITCH_GQL, freshLive, liveNow, liveQuery } from '../core/twitch-live.ts';

/** Writes the watches the content script sends, and opens the stats page from the toolbar button. Nothing leaves the browser. */
type Ctx = { tabId?: number; windowId?: number };
type Api = { runtime: { getContexts?: (f: { contextTypes: string[]; documentUrls?: string[] }) => Promise<Ctx[]> }; tabs: { update: (id: number, o: { active: boolean }) => unknown; query?: (q: { url: string }) => Promise<(Ctx & { id?: number })[]> }; windows?: { update: (id: number, o: { focused: boolean }) => unknown } } & { alarms?: { create: (n: string, o: { periodInMinutes?: number; delayInMinutes?: number }) => void; onAlarm: { addListener: (f: (a: { name: string }) => void) => void } }; runtime: { onMessage: { addListener: (f: (m: unknown, s: unknown, send: (r: unknown) => void) => boolean | void) => void }; getURL: (p: string) => string }; tabs: { create: (o: { url: string }) => void }; action?: { onClicked: { addListener: (f: () => void) => void } } };
const api = ((globalThis as unknown as { browser?: Api }).browser ?? (globalThis as unknown as { chrome: Api }).chrome);

/**
 * The safety copy: a minute after the history changes (and once an hour), the helper outside the browser gets a backup and keeps it in a file,
 * so signing out, clearing site data or removing the extension cannot take the history with it. Does nothing without the helper.
 */
const soon = () => { api.alarms?.create('mirror', { delayInMinutes: 1 }); };
async function mirrorNow(): Promise<void> {
  if (await helper?.moved()) return; // the helper writes the copy itself, from its own file
  if (!(await getMeta('safetyCopy', true))) return;
  const watches = await allWatches();
  if (!watches.length) return; // an emptied history is never allowed to replace the copy
  await writeSafetyCopy(JSON.stringify(makeBackup(watches, Date.now(), await getMeta('imports', []))));
}
api.alarms?.create('mirror-hourly', { periodInMinutes: 60, delayInMinutes: 10 });

// (2026-12-15) Twitch go-live alerts, switched on from the Twitch screen (meta twAlerts {on, logins}): every 5 minutes Twitch's public GraphQL is asked
// which of those channels are live, and a stream that was not live at the last check gets one notification. Nothing but the channel names is sent.
type Notes = { create: (id: string, o: Record<string, unknown>) => void; onClicked: { addListener: (f: (id: string) => void) => void }; clear: (id: string) => void };
const notes = (globalThis as unknown as { chrome?: { notifications?: Notes } }).chrome?.notifications;
async function twitchAlertsNow(): Promise<void> {
  const cfg = await getMeta<{ on?: boolean; logins?: string[] }>('twAlerts', {});
  if (!cfg.on || !Array.isArray(cfg.logins) || !cfg.logins.length || !notes) return;
  const r = await fetch(TWITCH_GQL, { method: 'POST', headers: { 'Client-ID': TWITCH_CLIENT_ID, 'Content-Type': 'text/plain;charset=UTF-8' }, body: liveQuery(cfg.logins, 0), credentials: 'omit' });
  if (!r.ok) return;
  const now = liveNow(await r.json());
  const before = await getMeta<string[] | null>('twAlertLive', null);
  const { fresh, keys } = freshLive(now, before ?? []);
  await setMeta('twAlertLive', keys);
  if (before === null) return; // the first check after turning alerts on only learns who is live already
  for (const l of fresh) notes.create(`tw-live:${l.login}`, { type: 'basic', iconUrl: api.runtime.getURL('icons/icon-128.png'), title: `${l.name} is live`, message: [l.title, l.game].filter(Boolean).join(' · ') || 'Live now', priority: 0 });
}
notes?.onClicked.addListener((id) => {
  const m = /^tw-live:([a-z0-9_]{2,25})$/.exec(id);
  if (m) { api.tabs.create({ url: `https://www.twitch.tv/${m[1]}` }); notes.clear(id); }
});
api.alarms?.create('tw-live', { periodInMinutes: 5, delayInMinutes: 1 });

// (2026-12-15, owner's list: block what is never seen, desktop too) While TurboViewer's page is up in a youtube.com tab, the web fonts and logging
// that YouTube's hidden page asks for are dropped for that tab alone (session rules with tabIds). YouTube's player and video streams are never matched. The rules go when YouTube's page shows again or the tab closes.
type Dnr = { updateSessionRules: (o: { removeRuleIds?: number[]; addRules?: unknown[] }) => Promise<void> };
const dnr = (globalThis as unknown as { chrome?: { declarativeNetRequest?: Dnr } }).chrome?.declarativeNetRequest;
const coverIds = (tab: number) => [0, 1, 2].map((k) => 1_000_000 + tab * 4 + k);
async function coverTab(tab: number, on: boolean): Promise<void> {
  if (!dnr || !Number.isInteger(tab) || tab < 0 || tab > 500_000_000) return;
  const [a, b, c] = coverIds(tab);
  const addRules = on ? [
    // (2026-12-15) TurboViewer's page now lives in the same document, so thumbnails and channel pictures are never blocked here (ours need them);
    // YouTube's own regions are display:none under our page (host.ts), so their lazy pictures never start. Its web fonts are only YouTube's.
    { id: a, priority: 2, action: { type: 'block' }, condition: { tabIds: [tab], initiatorDomains: ['youtube.com'], requestDomains: ['fonts.gstatic.com', 'fonts.googleapis.com'], resourceTypes: ['font', 'stylesheet'] } },
    { id: b, priority: 2, action: { type: 'block' }, condition: { tabIds: [tab], initiatorDomains: ['youtube.com'], regexFilter: '^https://www\\.youtube\\.com/(youtubei/v1/log_event|csi_204|generate_204|api/stats/qoe)', resourceTypes: ['xmlhttprequest', 'ping', 'image', 'other'] } },
    // the seek-bar preview strips of YouTube's own player (our bar shows none) and Google's general logging
    { id: c, priority: 2, action: { type: 'block' }, condition: { tabIds: [tab], initiatorDomains: ['youtube.com'], regexFilter: '^https://(i\\.ytimg\\.com/sb/|play\\.google\\.com/log)', resourceTypes: ['xmlhttprequest', 'ping', 'image', 'other'] } },
  ] : [];
  try { await dnr.updateSessionRules({ removeRuleIds: [a, b, c], addRules }); } catch { /* an older browser: nothing blocked */ }
}
(api as unknown as { tabs: { onRemoved?: { addListener: (f: (id: number) => void) => void } } }).tabs.onRemoved?.addListener((id) => void coverTab(id, false));

// (2026-12-15) the updater helper for TurboViewer's page in youtube.com (a content script cannot open native messaging): the page opens a port named
// native:<host>, the background opens the real one and passes messages both ways. Only our own page, only our helper.
type NPort = { name: string; sender?: { id?: string; url?: string; frameId?: number }; postMessage: (m: unknown) => void; disconnect: () => void; onMessage: { addListener: (f: (m: unknown) => void) => void }; onDisconnect: { addListener: (f: () => void) => void } };
const rx = (globalThis as unknown as { chrome: { runtime: { onConnect?: { addListener: (f: (p: NPort) => void) => void }; connectNative?: (h: string) => NPort; lastError?: { message?: string } } } }).chrome.runtime;
// the lasting line to the helper: the history is in its file, and it listens for the phone while this browser runs (an open line keeps this script alive)
const helper: Helper | null = rx.connectNative ? helperLine(() => rx.connectNative!('com.turbonzl.turboviewer') as unknown as Line, local, { changed: () => changed(), error: () => rx.lastError?.message }) : null;
if (helper) { useHelper(helper); void helper.moved(); api.alarms?.create('helper', { periodInMinutes: 1, delayInMinutes: 1 }); }
/** Asking YouTube what the imported watches were: here, not in a page, so it goes on in the background and never happens twice at once. */
const learning = learner({
  core: async (name, args) => ((await helper?.moved()) ? helper!.core(name, args) : null), get: getMeta, set: setMeta, fetch: (u, o) => fetch(u, o), wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  picture: async (r) => (await pictureInPage(r)) ?? '', told: (history) => { if (history) changed(); else tell({ type: 'learning' }); },
});
if (helper) { alsoKnown(learning.facts); setTimeout(() => void learning.kinds().catch(() => undefined), 20_000); }
rx.onConnect?.addListener((page) => {
  if (page.name !== 'native:com.turbonzl.turboviewer' || !page.sender || !ownPage(page.sender) || !rx.connectNative) return;
  let helper: NPort;
  try { helper = rx.connectNative('com.turbonzl.turboviewer'); } catch (e) { page.postMessage({ type: 'error', msg: String(e) }); page.disconnect(); return; }
  let open = true;
  helper.onMessage.addListener((m) => { if (open) page.postMessage(m); });
  helper.onDisconnect.addListener(() => { if (!open) return; open = false; const msg = rx.lastError?.message; if (msg) page.postMessage({ type: 'error', msg }); page.disconnect(); });
  page.onMessage.addListener((m) => { try { helper.postMessage(m); } catch { /* closed */ } });
  page.onDisconnect.addListener(() => { open = false; try { helper.disconnect(); } catch { /* closed */ } });
});

api.runtime.onMessage.addListener((m, _sender, send) => {
  if ((m as { type?: string })?.type === 'cover') {
    const sender = _sender as { url?: string; tab?: { id?: number } };
    if (!sender?.url?.startsWith('https://www.youtube.com/') || typeof sender.tab?.id !== 'number') { send({ ok: false }); return false; }
    void coverTab(sender.tab.id, !!(m as { on?: unknown }).on); send({ ok: true }); return false;
  }
  const msg = m as { type?: string; watch?: Watch };
  if (msg?.type === 'watch' && msg.watch) {
    // (16 Dec, owner) recording switched off in History: the watch is not kept
    void getMeta('recordOff', false).then((off) => { if (off) { send({ ok: true, off: true }); return; }
    putWatches([msg.watch!]).then(() => { soon(); changed(); send({ ok: true }); }, (e) => send({ ok: false, error: String(e) })); });
    return true; // answer asynchronously
  }
  // the history for the client page shown inside youtube.com (db.ts remote()): the extension's own pages, and TurboViewer's page in youtube.com's
  // top frame (host.ts, 2026-12-15: our content script, which YouTube's own scripts cannot reach; the isolated world is ours alone)
  if ((m as { type?: string })?.type === 'db') {
    const sender = _sender as { id?: string; url?: string; tab?: unknown; frameId?: number };
    if (!ownPage(sender)) { send({ ok: false, error: 'not allowed' }); return false; }
    const d = m as { op: string; args: unknown[] };
    serveDb(d.op, Array.isArray(d.args) ? d.args : []).then((value) => { if (altered(d.op, d.args, value)) changed(); if (d.op === 'core' && ['takeout', 'restore'].includes(String(d.args?.[0]))) void learning.kinds().catch(() => undefined); send({ ok: true, value }); }, (e) => send({ ok: false, error: (e as Error)?.message ?? String(e) }));
    return true;
  }
  // the layout of the page shown inside youtube.com (host.ts), for the next diagnostics report: flat records of numbers and short words only
  if ((m as { type?: string })?.type === 'frame-probe') {
    const sender = _sender as { url?: string };
    if (!sender?.url?.startsWith('https://www.youtube.com/')) { send({ ok: false }); return false; }
    const raw = (m as { probe?: unknown }).probe;
    const probe = (Array.isArray(raw) ? raw : []).slice(0, 30).filter((x) => x && typeof x === 'object').map((x) => Object.fromEntries(Object.entries(x as Record<string, unknown>).slice(0, 24)
      .filter(([k, v]) => /^[a-z][a-z0-9-]{0,40}$/i.test(k) && (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && /^[\w .>-]{0,60}$/.test(v))))));
    void setMeta('frameProbe', { at: Date.now(), version: (api.runtime as unknown as { getManifest: () => { version: string } }).getManifest().version, probe });
    send({ ok: true }); return false;
  }
  // what TurboViewer's player and Shorts screens on youtube.com saw (desktop-own.ts), kept for the next diagnostics report: the same flat, safe values as above
  if ((m as { type?: string })?.type === 'desk-event') {
    const sender = _sender as { url?: string };
    if (!sender?.url?.startsWith('https://www.youtube.com/')) { send({ ok: false }); return false; }
    const raw = (m as { e?: unknown }).e;
    if (!raw || typeof raw !== 'object') { send({ ok: false }); return false; }
    const e = Object.fromEntries(Object.entries(raw as Record<string, unknown>).slice(0, 16)
      .filter(([k, v]) => /^[a-z][a-z0-9-]{0,30}$/i.test(k) && (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && /^[\w .>@:/,-]{0,80}$/.test(v)))));
    void getMeta<Record<string, unknown>[]>('deskEvents', []).then((list) => setMeta('deskEvents', [...(Array.isArray(list) ? list : []), { ...e, at: Date.now() }].slice(-60)));
    send({ ok: true }); return false;
  }
  // (2026-12-15) what TurboViewer's page needs that a content script has no API for (app-prep.ts): only our own page may ask
  if (['reload', 'badge', 'perm-has', 'open-ext', 'xfetch'].includes(String(msg?.type))) {
    const sender = _sender as { id?: string; url?: string; frameId?: number };
    if (!ownPage(sender)) { send({ ok: false, error: 'not allowed' }); return false; }
    return pageHelp(m as Record<string, unknown>, send);
  }
  if (msg?.type === 'learn') {
    if (!ownPage(_sender as { id?: string; url?: string; frameId?: number })) { send({ ok: false, error: 'not allowed' }); return false; }
    const { kinds, on } = m as { kinds?: boolean; on?: boolean };
    if (on) void (kinds ? learning.kinds() : learning.pictures()).catch(() => undefined); else if (kinds) learning.stopKinds(); else learning.stopPictures();
    send({ ok: true }); return false;
  }
  if (msg?.type === 'mirror-soon') { soon(); return false; }
  // (24 Dec) linked devices: Sync now for one of them, and "the list changed" after a pairing
  if (msg?.type === 'link-sync' || msg?.type === 'link-changed') {
    if (!ownPage(_sender as { id?: string; url?: string; frameId?: number })) { send({ ok: false, error: 'not allowed' }); return false; }
    if (msg.type === 'link-changed') { void linkAlarm(); return false; }
    const id = String((m as { id?: unknown }).id ?? '');
    void (async () => ((await helper?.moved()) ? helper!.sync(id) : syncPeer(lanRequest, id, findAll)))().then((r) => { if (r.added) { soon(); changed(); } send({ ok: true, ...r }); }, (e) => send({ ok: false, error: (e as Error).message }));
    return true;
  }
  if (msg?.type === 'look') { getMeta('look', null).then((l) => send(l)); return true; }
  // Settings saved a new look: every youtube.com tab applies it now (they otherwise read it on load and when the tab comes back)
  if (msg?.type === 'look-changed') {
    const tabs = api.tabs as unknown as { query?: (q: { url: string[] }) => Promise<{ id?: number }[]>; sendMessage?: (id: number, m: unknown) => Promise<unknown> };
    void Promise.resolve(tabs.query?.({ url: ['https://www.youtube.com/*', 'https://m.youtube.com/*'] })).then((list) => { for (const t of list ?? []) if (t.id != null) void Promise.resolve(tabs.sendMessage?.(t.id, { type: 'look-changed' })).catch(() => undefined); }).catch(() => undefined);
    return false;
  }
  // the default quality chosen in YouTube's own player menu (quality-menu.ts): only a known level, from a youtube.com page
  if (msg?.type === 'set-quality' && typeof (msg as { q?: unknown }).q === 'string' && QUALITIES.some(([v]) => v === (msg as { q: string }).q)) {
    void getMeta('look', null).then((l) => setMeta('look', { ...normalizeLook(l), quality: (msg as { q: string }).q })).then(() => send(true));
    return true;
  }
  if (msg?.type === 'open-stats') { void openStats(); return false; }
  if (msg?.type === 'device') { Promise.all([getMeta('device', 'This browser'), getMeta('account', '')]).then(([d, a]) => send({ device: d, account: a })); return true; }
  return false;
});

// ---- linked devices (core/link.ts): once a minute, while a linked phone has TurboViewer open on this network, what is new goes both ways ----
linkSetup('computer', () => '');
const lanRequest: Request = async (address, method, path, body) => {
  if (!/^http:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)[\d.]+:\d+$/.test(address)) return null;
  try {
    const r = await fetch(address + path, { method, ...(body === null ? {} : { body, headers: { 'Content-Type': 'text/plain' } }), credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(path.includes('/hello') ? 2500 : 90_000) });
    return r.ok ? await r.text() : null;
  } catch { return null; }
};
const findAll = async (): Promise<string[]> => (canUseHelper() ? (await findPhones(true)).phones.map((p) => p.address) : []);
async function linkAlarm(): Promise<void> {
  if ((await getPeers()).some((p) => p.key && p.kind === 'phone')) api.alarms?.create('link', { periodInMinutes: 1, delayInMinutes: 1 });
  else (api.alarms as unknown as { clear?: (n: string) => void } | undefined)?.clear?.('link');
}
void linkAlarm();

/** An extension page of ours, or our content script in a youtube.com top frame (where TurboViewer's page now lives). */
function ownPage(sender: { id?: string; url?: string; frameId?: number }): boolean {
  if (sender?.id !== (api.runtime as unknown as { id?: string }).id) return false;
  if (sender?.url?.startsWith(api.runtime.getURL(''))) return true;
  return !!sender?.url?.startsWith('https://www.youtube.com/'); // any frame: a preview (embed.ts) is one, and only our own content scripts send with our id
}
type ChromeX = { runtime: { reload: () => void }; action?: { setBadgeText: (o: { text: string }) => unknown; setBadgeBackgroundColor: (o: { color: string }) => unknown }; permissions?: { contains: (p: unknown) => Promise<boolean> } };
/** Calls TurboViewer's page makes from youtube.com (app-prep.ts polyfills them): a fixed list, each checked. */
function pageHelp(m: Record<string, unknown>, send: (r: unknown) => void): boolean {
  const x = (globalThis as unknown as { chrome: ChromeX }).chrome;
  switch (m.type) {
    case 'reload': send({ ok: true }); setTimeout(() => x.runtime.reload(), 50); return false;
    case 'badge':
      if (typeof m.text === 'string' && m.text.length < 8) void x.action?.setBadgeText({ text: m.text });
      if (typeof m.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(m.color)) void x.action?.setBadgeBackgroundColor({ color: m.color });
      send({ ok: true }); return false;
    case 'perm-has': Promise.resolve(x.permissions?.contains(m.p) ?? false).then((v) => send(!!v), () => send(false)); return true;
    case 'open-ext': api.tabs.create({ url: api.runtime.getURL(`stats.html?direct=1&tab=${/^[a-z]{1,12}$/.test(String(m.tab)) ? m.tab : 'data'}`) }); send({ ok: true }); return false;
    case 'xfetch': {
      // only two kinds of address: Twitch's public GraphQL, and a paired device's sync address on the home network (LAN sync, http)
      const url = String(m.url ?? '');
      let u: URL; try { u = new URL(url); } catch { send({ error: 'bad address' }); return false; }
      const lan = u.protocol === 'http:' && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.)[\d.]+$/.test(u.hostname) && u.pathname.startsWith('/turboviewer-sync');
      if (url !== TWITCH_GQL && !lan) { send({ error: 'address not allowed' }); return false; }
      const method = m.method === 'POST' ? 'POST' : 'GET';
      const headers = Object.fromEntries(Object.entries((m.headers && typeof m.headers === 'object' ? m.headers : {}) as Record<string, unknown>).filter(([k, v]) => /^(content-type|client-id)$/i.test(k) && typeof v === 'string').slice(0, 4)) as Record<string, string>;
      const body = method === 'POST' && typeof m.body === 'string' && m.body.length < 20_000_000 ? m.body : undefined;
      fetch(url, { method, headers, body, credentials: 'omit' }).then(async (r) => send({ ok: r.ok, status: r.status, text: await r.text() }), (e) => send({ error: String(e) }));
      return true;
    }
  }
  send({ ok: false }); return false;
}

/** Reading is not changing: every page of the history that was read used to tell all open pages to read it all again, for as long as one was open. */
const altered = (op: string, args: unknown[], value: unknown): boolean => op === 'putWatches' || op === 'removeWatches' || op === 'clearWatches' || (op === 'setMeta' && args?.[0] === 'imports') || (op === 'core' && args?.[0] !== 'said' && !!value && ['changed', 'removed'].some((k) => ((value as Record<string, unknown[]>)[k]?.length ?? 0) > 0));
function changed(): void { tell({ type: 'changed' }); try { new BroadcastChannel('turboviewer').postMessage('changed'); } catch { /* no BroadcastChannel: the page refreshes when shown */ } }
/** To every open page of TurboViewer. */
function tell(m: { type: string }): void {
  // TurboViewer's page in youtube.com tabs (host.ts) is a content script: it hears only messages sent to its tab
  try {
    const tabs = api.tabs as unknown as { query?: (q: { url: string }) => Promise<{ id?: number }[]>; sendMessage?: (id: number, m: unknown) => Promise<unknown> };
    void Promise.resolve(tabs.query?.({ url: 'https://www.youtube.com/*' })).then((list) => { for (const t of list ?? []) if (t.id != null) void Promise.resolve(tabs.sendMessage?.(t.id, m)).catch(() => undefined); }).catch(() => undefined);
  } catch { /* no tabs */ }
  try { void Promise.resolve((api.runtime as unknown as { sendMessage: (m: unknown) => unknown }).sendMessage(m)).catch(() => undefined); } catch { /* nobody listening */ }
}

/** The toolbar button (and the button on youtube.com) switches to the TurboViewer tab that is already open, and opens one only when there is none. */
async function openStats(): Promise<void> {
  // round 12: the client is youtube.com's Home and You (host.ts); the button opens Home (owner, 16 Dec: "left click should open Home, not You"),
  // in the tab already showing TurboViewer if there is one
  const url = 'https://www.youtube.com/';
  let tabs: (Ctx & { id?: number; url?: string })[] = [];
  try { tabs = (await api.tabs.query?.({ url: 'https://www.youtube.com/*' })) ?? []; } catch { /* no access: open a new one */ }
  const ours = tabs.filter((t) => { try { const p = new URL(t.url ?? '').pathname; return p === '/' || p.startsWith('/feed/you'); } catch { return false; } });
  // a tab opened with ?tv=off shows YouTube's own page: not the one to switch to
  const say = (api.tabs as unknown as { sendMessage?: (id: number, m: unknown) => Promise<unknown> }).sendMessage;
  let open: (typeof ours)[number] | undefined;
  for (const t of ours) if (t.id !== undefined && (await Promise.resolve(say?.call(api.tabs, t.id, { type: 'tv-off?' })).catch(() => false)) !== true) { open = t; break; }
  if (open?.id !== undefined) {
    await api.tabs.update(open.id, { active: true });
    if (open.windowId !== undefined) await api.windows?.update(open.windowId, { focused: true });
    return;
  }
  api.tabs.create({ url });
}
/** What the toolbar button opens (Settings → General → Toolbar button); the others are in its right-click menu (round 23: one extension has one button). */
async function openWhat(what: string): Promise<void> {
  if (what === 'twitch') { api.tabs.create({ url: 'https://www.twitch.tv/' }); return; }
  if (what === 'twchat') { api.tabs.create({ url: 'https://www.youtube.com/feed/you?tvtab=tw' }); return; }
  if (what === 'settings') { api.tabs.create({ url: 'https://www.youtube.com/feed/you?tvtab=app' }); return; }
  await openStats();
}
api.action?.onClicked.addListener(() => { void (async () => openWhat(String(await getMeta('opens', 'youtube'))))(); });
type Menus = { removeAll: (f?: () => void) => void; create: (o: { id: string; title: string; contexts: string[] }) => void; onClicked: { addListener: (f: (i: { menuItemId: string | number }) => void) => void } };
const menus = (globalThis as unknown as { chrome?: { contextMenus?: Menus } }).chrome?.contextMenus;
if (menus) {
  menus.removeAll(() => {
    for (const [id, title] of [['settings', 'TurboViewer settings'], ['youtube', 'YouTube'], ['twitch', 'Twitch'], ['twchat', 'Twitch chat (read only)']]) { try { menus.create({ id: 'tv-open-' + id, title: title!, contexts: ['action'] }); } catch { /* already there */ } }
  });
  menus.onClicked.addListener((i) => { const id = String(i.menuItemId); if (id.startsWith('tv-open-')) void openWhat(id.slice(8)); });
}
// Updates: a check every 12 hours (when switched on in Data > Updates) puts an arrow on the toolbar button when a newer release exists.
api.alarms?.create('update-check', { periodInMinutes: 720, delayInMinutes: 5 });
// Installing is always your choice: the Update now button in "This extension" (no automatic installs).
api.alarms?.onAlarm.addListener(async (a) => { if (a.name === 'update-check' && (await autoCheckOn())) await checkNow(); if (a.name === 'helper' && (await helper?.moved())) await helper!.address().catch(() => undefined); /* opens the line again after the helper stopped */ if (a.name === 'link' && !(await helper?.moved())) { const r = await linkTick(lanRequest, findAll).catch(() => null); if (r?.synced) { if (r.added) soon(); changed(); } } if (a.name === 'mirror' || a.name === 'mirror-hourly') await mirrorNow().catch(() => undefined); if (a.name === 'tw-live') await twitchAlertsNow().catch(() => undefined); });
void checkInstalled();
lastState().then(setBadge);
