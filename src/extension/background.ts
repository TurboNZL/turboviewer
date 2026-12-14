import { allWatches, putWatches, getMeta, setMeta, serveDb } from './db.ts';
import { makeBackup } from '../core/backup.ts';
import { autoCheckOn, checkInstalled, checkNow, lastState, setBadge, writeSafetyCopy } from './updater.ts';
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

// (2026-12-15, owner's list: block what is never seen, desktop too) While TurboViewer's own screens cover a youtube.com tab, the pictures, fonts and logging
// that YouTube's covered page asks for are dropped for that tab alone (session rules with tabIds). Our own pages ask from the extension's origin, so
// they are never matched; YouTube's player and video streams are never matched either. The rules go when YouTube's page shows again or the tab closes.
type Dnr = { updateSessionRules: (o: { removeRuleIds?: number[]; addRules?: unknown[] }) => Promise<void> };
const dnr = (globalThis as unknown as { chrome?: { declarativeNetRequest?: Dnr } }).chrome?.declarativeNetRequest;
const coverIds = (tab: number) => [1_000_000 + tab * 2, 1_000_001 + tab * 2];
async function coverTab(tab: number, on: boolean): Promise<void> {
  if (!dnr || !Number.isInteger(tab) || tab < 0 || tab > 500_000_000) return;
  const [a, b] = coverIds(tab);
  const addRules = on ? [
    { id: a, priority: 2, action: { type: 'block' }, condition: { tabIds: [tab], initiatorDomains: ['youtube.com'], requestDomains: ['i.ytimg.com', 'i1.ytimg.com', 'i9.ytimg.com', 'yt3.ggpht.com', 'yt3.googleusercontent.com', 'fonts.gstatic.com', 'fonts.googleapis.com'], resourceTypes: ['image', 'font', 'stylesheet'] } },
    { id: b, priority: 2, action: { type: 'block' }, condition: { tabIds: [tab], initiatorDomains: ['youtube.com'], regexFilter: '^https://www\\.youtube\\.com/(youtubei/v1/log_event|csi_204|generate_204)', resourceTypes: ['xmlhttprequest', 'ping', 'image', 'other'] } },
  ] : [];
  try { await dnr.updateSessionRules({ removeRuleIds: [a, b], addRules }); } catch { /* an older browser: nothing blocked */ }
}
(api as unknown as { tabs: { onRemoved?: { addListener: (f: (id: number) => void) => void } } }).tabs.onRemoved?.addListener((id) => void coverTab(id, false));

api.runtime.onMessage.addListener((m, _sender, send) => {
  if ((m as { type?: string })?.type === 'cover') {
    const sender = _sender as { url?: string; tab?: { id?: number } };
    if (!sender?.url?.startsWith('https://www.youtube.com/') || typeof sender.tab?.id !== 'number') { send({ ok: false }); return false; }
    void coverTab(sender.tab.id, !!(m as { on?: unknown }).on); send({ ok: true }); return false;
  }
  const msg = m as { type?: string; watch?: Watch };
  if (msg?.type === 'watch' && msg.watch) {
    putWatches([msg.watch]).then(() => { soon(); changed(); send({ ok: true }); }, (e) => send({ ok: false, error: String(e) }));
    return true; // answer asynchronously
  }
  // the history for the client page shown inside youtube.com (db.ts remote()): only the extension's own pages may ask, never a content script
  if ((m as { type?: string })?.type === 'db') {
    const sender = _sender as { id?: string; url?: string; tab?: unknown };
    const own = api.runtime.getURL('');
    if (sender?.id !== (api.runtime as unknown as { id?: string }).id || !sender?.url?.startsWith(own)) { send({ ok: false, error: 'not allowed' }); return false; }
    const d = m as { op: string; args: unknown[] };
    serveDb(d.op, Array.isArray(d.args) ? d.args : []).then((value) => { if (d.op !== 'allWatches' && d.op !== 'getMeta') changed(); send({ ok: true, value }); }, (e) => send({ ok: false, error: String(e) }));
    return true;
  }
  // the layout of the page shown inside youtube.com (takeover.ts), for the next diagnostics report: flat records of numbers and short words only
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
  if (msg?.type === 'mirror-soon') { soon(); return false; }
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

function changed(): void {
  try { new BroadcastChannel('turboviewer').postMessage('changed'); } catch { /* no BroadcastChannel: the page refreshes when shown */ }
  try { void Promise.resolve((api.runtime as unknown as { sendMessage: (m: unknown) => unknown }).sendMessage({ type: 'changed' })).catch(() => undefined); } catch { /* nobody listening */ }
}

/** The toolbar button (and the button on youtube.com) switches to the TurboViewer tab that is already open, and opens one only when there is none. */
async function openStats(): Promise<void> {
  // round 12: the client is youtube.com's Home and You (takeover.ts); the button opens You, in the tab already showing TurboViewer if there is one
  const url = 'https://www.youtube.com/feed/you';
  let tabs: (Ctx & { id?: number; url?: string })[] = [];
  try { tabs = (await api.tabs.query?.({ url: 'https://www.youtube.com/*' })) ?? []; } catch { /* no access: open a new one */ }
  const open = tabs.find((t) => { try { const p = new URL(t.url ?? '').pathname; return p === '/' || p.startsWith('/feed/you'); } catch { return false; } });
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
api.alarms?.onAlarm.addListener(async (a) => { if (a.name === 'update-check' && (await autoCheckOn())) await checkNow(); if (a.name === 'mirror' || a.name === 'mirror-hourly') await mirrorNow().catch(() => undefined); if (a.name === 'tw-live') await twitchAlertsNow().catch(() => undefined); });
void checkInstalled();
lastState().then(setBadge);
