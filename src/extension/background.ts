import { allWatches, putWatches, getMeta, setMeta, serveDb } from './db.ts';
import { makeBackup } from '../core/backup.ts';
import { autoCheckOn, checkInstalled, checkNow, lastState, setBadge, writeSafetyCopy } from './updater.ts';
import type { Watch } from '../core/model.ts';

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

api.runtime.onMessage.addListener((m, _sender, send) => {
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
  if (msg?.type === 'mirror-soon') { soon(); return false; }
  if (msg?.type === 'look') { getMeta('look', null).then((l) => send(l)); return true; }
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
api.action?.onClicked.addListener(() => { void openStats(); });
// right-click on the toolbar button: TurboViewer in a tab of its own, outside youtube.com (owner, round 13)
type Menus = { contextMenus?: { create: (o: { id: string; title: string; contexts: string[] }, cb?: () => void) => void; onClicked: { addListener: (f: (i: { menuItemId: string | number }) => void) => void } } };
const menus = (api as unknown as Menus).contextMenus;
if (menus) {
  try { menus.create({ id: 'tv-own-tab', title: 'Open TurboViewer in its own tab', contexts: ['action'] }, () => { void (globalThis as unknown as { chrome?: { runtime?: { lastError?: unknown } } }).chrome?.runtime?.lastError; }); } catch { /* already there */ }
  menus.onClicked.addListener((i) => { if (i.menuItemId === 'tv-own-tab') api.tabs.create({ url: api.runtime.getURL('stats.html?direct=1&tab=you') }); });
}

// Updates: a check every 12 hours (when switched on in Data > Updates) puts an arrow on the toolbar button when a newer release exists.
api.alarms?.create('update-check', { periodInMinutes: 720, delayInMinutes: 5 });
// Installing is always your choice: the Update now button in "This extension" (no automatic installs).
api.alarms?.onAlarm.addListener(async (a) => { if (a.name === 'update-check' && (await autoCheckOn())) await checkNow(); if (a.name === 'mirror' || a.name === 'mirror-hourly') await mirrorNow().catch(() => undefined); });
void checkInstalled();
lastState().then(setBadge);
