import { allWatches, putWatches, getMeta, setMeta } from './db.ts';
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
    putWatches([msg.watch]).then(() => { soon(); try { new BroadcastChannel('turboviewer').postMessage('changed'); } catch { /* no BroadcastChannel: the page refreshes when shown */ } send({ ok: true }); }, (e) => send({ ok: false, error: String(e) }));
    return true; // answer asynchronously
  }
  if (msg?.type === 'mirror-soon') { soon(); return false; }
  if (msg?.type === 'look') { getMeta('look', null).then((l) => send(l)); return true; }
  if (msg?.type === 'open-stats') { void openStats(); return false; }
  if (msg?.type === 'device') { Promise.all([getMeta('device', 'This browser'), getMeta('account', '')]).then(([d, a]) => send({ device: d, account: a })); return true; }
  return false;
});

/** The toolbar button (and the button on youtube.com) switches to the TurboViewer tab that is already open, and opens one only when there is none. */
async function openStats(): Promise<void> {
  const url = api.runtime.getURL('stats.html');
  let found: Ctx | undefined;
  try { found = (await api.runtime.getContexts?.({ contextTypes: ['TAB'], documentUrls: [url] }))?.find((c) => (c.tabId ?? -1) >= 0); } catch { /* older browser */ }
  if (!found) {
    try { const t = (await api.tabs.query?.({ url: `${url}*` }))?.[0]; if (t?.id !== undefined) found = { tabId: t.id, windowId: t.windowId }; } catch { /* no access: open a new one */ }
  }
  if (found?.tabId !== undefined) {
    await api.tabs.update(found.tabId, { active: true });
    if (found.windowId !== undefined) await api.windows?.update(found.windowId, { focused: true });
    return;
  }
  api.tabs.create({ url });
}
api.action?.onClicked.addListener(() => { void openStats(); });

// Updates: a check every 12 hours (when switched on in Data > Updates) puts an arrow on the toolbar button when a newer release exists.
api.alarms?.create('update-check', { periodInMinutes: 720, delayInMinutes: 5 });
// Installing is always your choice: the Update now button in "This extension" (no automatic installs).
api.alarms?.onAlarm.addListener(async (a) => { if (a.name === 'update-check' && (await autoCheckOn())) await checkNow(); if (a.name === 'mirror' || a.name === 'mirror-hourly') await mirrorNow().catch(() => undefined); });
void checkInstalled();
lastState().then(setBadge);
