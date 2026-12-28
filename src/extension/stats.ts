import { embed } from './embed.ts'; // first: a preview's look is in place before the engine reads it
import { themeSelects, themes, watchThemeTokens } from './appearance.ts';
import { TWITCH_CLIENT_ID, TWITCH_GQL, liveQuery, parseFollows, parseLive, watchedLogins } from '../core/twitch-live.ts';
import type { LiveRow } from '../core/twitch-live.ts';
import type { Note } from '../core/notifications.ts';
import { QUALITIES, CAPTION_BG_COLOURS, CAPTION_FONTS, CAPTION_SIZES, CAPTION_TEXT_COLOURS, DEFAULT_CAPTIONS, CAPTION_KEYS, captionFamily, captionShadow, captionVariant, lookDefaults, normalizeLook, rgba, type CaptionKey, type Look, type ThemeTokens } from '../core/look.ts';
import { DAY, channelUrl, completion, formatDuration, thumbUrl, watchUrl, type Watch } from '../core/model.ts';
import { fileDate, humanDate, humanDateTime } from '../core/dates.ts';
import { twitchLogin, type ChatMessage } from '../core/twitch-chat.ts';
import { openChat, type ChatHandle } from './twitch-chat.ts';
import { isTwitchId } from '../core/twitch.ts';
import { RANGES, computeStats, timeSeries, type Stats, type TopRow } from '../core/stats.ts';
import { computeInsights } from '../core/insights.ts';
import { DEFAULT_FILTER, activeCount, filterRange, filterWatches, type Filter } from '../core/filter.ts';
import { dropTakeoutTwins, parseTakeout } from '../core/takeout.ts';
import { makeBackup, mergeImports, mergeWatches, parseBackup, seal, unseal, type Sealed } from '../core/backup.ts';
import { SYNC_PATH, makeCode, normalizeAddress, normalizeCode, pairingLink, parsePairingLink } from '../core/sync.ts';
import { readLink, type Peer } from '../core/link.ts';
import { answerLink, getPeers, linkSetup, linkTick, newKey, remember, sealed, selfId, setPeers, syncPeer, takeIn, type Request } from './link-sync.ts';
import { NO_ACCOUNT, cleanAccount, listAccounts, reassign } from '../core/accounts.ts';
import { countUnknown, healChannels } from '../core/heal.ts';
import { applyShortAnswers, idsToCheck } from '../core/shorts-repair.ts';
import { applyAvatarAnswers, channelsToCheck, pictureInPage } from '../core/avatar-repair.ts';
import { LEGACY_ID, RECORDED_ID, groupOf, groupImports, importIdFor, removeImport, upsertImport, visibleWatches, type ImportInfo } from '../core/imports.ts';
import { allWatches, askCore, clearWatches, getMeta, putWatches, removeWatches, setMeta } from './db.ts';
import { findPhones, listenForPhone, type Phone, readSafetyCopy, safetyCopy, type SafetyCopy, autoCheckOn, canUseHelper, helperInfo, installViaHelper, type HelperInfo, canUpdateInPlace, checkNow, currentVersion, installUpdate, isUpdate, lastState, nativeApp, pickFolder, storedFolderName, type UpdateState } from './updater.ts';
import { qrSvg } from './qr.ts';
import { cleanAct, cleanDone } from './yt-acts.ts';
import { cardPath, initialDataFromHtml, parseFeed, type FeedCard } from '../core/feed.ts';
import { navItems, placeIndicator, setActive, type Screen } from './shell.ts';
import { navNow, wearKeptNav, wearNav } from './desk-nav.ts';
import { wirePreviews, type PreviewProbe } from './preview.ts';
import { screens, type Deed, type Screens } from '../desk/described.ts';
import { readZip } from '../core/zip.ts';
import { calendar, clockChart, esc, hourChart, series, split, weekdayChart } from './charts.ts';

type Tab = 'overview' | 'top' | 'activity' | 'insights' | 'history' | 'data' | 'app' | 'yt' | 'twitch' | 'plugins' | 'you' | 'home' | 'tw';
const TABS: [Tab, string][] = [['overview', 'Overview'], ['top', 'Top'], ['activity', 'Activity'], ['insights', 'Insights'], ['history', 'History'], ['data', 'Data'], ['app', 'General'], ['yt', 'YouTube'], ['twitch', 'Twitch'], ['plugins', 'Plugins'], ['tw', 'Twitch']];

/** Where each tab lives: the app's screens (the dock's or the side bar's entries) and the in-page tabs each one has. */
const screenOf = (t: Tab): Screen => (t === 'home' || t === 'tw' ? 'home' : t === 'you' ? 'you' : t === 'data' || t === 'app' || t === 'yt' || t === 'twitch' || t === 'plugins' ? 'settings' : 'stats');
/** Settings tabs: General (shared: appearance, updates, what opens, pairing), one per service, and the history's Data (round 23). */
const SETTINGS_TABS = (t: Tab) => t === 'app' || t === 'yt' || t === 'twitch' || t === 'plugins' || t === 'data';
const SUBTABS: Partial<Record<Screen, Tab[]>> = { stats: ['overview', 'top', 'activity', 'insights', 'history'], settings: ['app', 'yt', 'twitch', 'plugins'] }; // (24 Dec, owner) Data is all YouTube's: a page of its own under the YouTube tab
const lastTab: Partial<Record<Screen, Tab>> = { stats: 'overview', settings: 'app' };
/** The extension's page shows the engine's app shell (side bar or tab bar); the Android app has its own dock. */
const inExtension = () => !(globalThis as unknown as { TVNative?: unknown }).TVNative;
/**
 * (2026-12-15, the desktop rebuild) On a computer this page IS youtube.com's page: host.ts gives it a <body> of its own in youtube.com's document and hides
 * YouTube's, and app.ts runs this script there (the extension's isolated world). `hosted` is that case; `framed` is any case where youtube.com's page is
 * the one around us (hosted, or the older form in an iframe): YouTube's pages then open in the same tab, as on YouTube.
 */
const hosted = location.hostname === 'www.youtube.com';
const framed = hosted || (() => { try { return window.top !== window; } catch { return true; } })();
type HostWin = { __tvHost?: (m: Record<string, unknown>) => void; __tvFromHost?: ((d: unknown) => void)[]; __tvStartTab?: string };
const hw = window as unknown as HostWin;
/** Whether YouTube's page behind this one can be asked for signed things (yt-acts.ts): inside youtube.com, and in the app on YouTube's desktop site. */
const appAct = (): ((json: string) => void) | null => { const n = (globalThis as unknown as { TVNative?: { ytAct?: (j: string) => void; deskSite?: () => boolean } }).TVNative; return n?.ytAct && n.deskSite?.() ? (j) => n.ytAct!(j) : null; };
const canAct = framed || !!appAct();
const fromApp: ((d: unknown) => void)[] = [];
(window as unknown as { __tvActDone?: (json: string) => void }).__tvActDone = (json) => { try { const d = { tvActDone: cleanDone(json) }; for (const f of fromApp) f(d); } catch { /* not an answer */ } };
/** A message for the youtube.com side (host.ts): a plain call when hosted, a postMessage to the page around the frame otherwise. */
function toHost(m: Record<string, unknown>): void {
  if (!framed) { const a = cleanAct(m.tvAct as Parameters<typeof cleanAct>[0]), go = appAct(); if (a && go) go(JSON.stringify(a)); return; }
  if (hosted) { try { hw.__tvHost?.(m); } catch (e) { console.warn('[TurboViewer]', e); } return; }
  try { window.parent.postMessage(m, 'https://www.youtube.com'); } catch { /* the page is gone */ }
}
/** What the youtube.com side says to this page. */
function onHost(f: (d: unknown) => void): void {
  if (!framed) { fromApp.push(f); return; }
  if (hosted) { (hw.__tvFromHost ??= []).push(f); return; }
  window.addEventListener('message', (e) => { if (e.origin === 'https://www.youtube.com' && e.source === window.parent) f(e.data); });
}
/** An address inside the extension (hosted, location is youtube.com's, so a relative address would be YouTube's). */
function extUrl(path: string): string {
  const rt = (globalThis as unknown as { chrome?: { runtime?: { getURL?: (p: string) => string } } }).chrome?.runtime;
  return hosted && rt?.getURL ? rt.getURL(path) : new URL(path, location.href).href;
}
type XAnswer = { ok: boolean; status: number; text: string };
/**
 * A request this page cannot make from youtube.com (hosted): Twitch's GraphQL (another site) and the devices on the local network (plain http from an https
 * page). The background makes it with the extension's own permissions and hands back the status and the text; anywhere else it is a plain fetch.
 */
async function xfetch(url: string, init: { method?: string; headers?: Record<string, string>; body?: string; cache?: RequestCache } = {}): Promise<XAnswer> {
  if (!hosted) { const r = await fetch(url, init); return { ok: r.ok, status: r.status, text: await r.text() }; }
  const rt = (globalThis as unknown as { chrome?: { runtime?: { sendMessage: (m: unknown) => Promise<unknown> } } }).chrome?.runtime;
  const a = await rt?.sendMessage({ type: 'xfetch', url, method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body ?? '' }) as Partial<XAnswer & { error: string }> | undefined;
  if (!a || a.error) throw new Error(a?.error || 'no answer');
  return { ok: !!a.ok, status: Number(a.status) || 0, text: String(a.text ?? '') };
}
function openYoutube(path: string): void {
  const url = `https://www.youtube.com${path}`;
  // inside youtube.com (host.ts): YouTube's page moves underneath with its own navigation and this page stays where it is (no new document)
  if (framed) { toHost({ tvGo: path }); return; }
  // the extension page opened by itself (Open it as an extension page): this tab goes to youtube.com, where TurboViewer is the page again
  if (location.protocol === 'chrome-extension:') { location.assign(url); return; }
  window.open(url, '_blank', 'noopener');
}

interface DiagSettings { on: boolean; repo: string; token: string; history: boolean; toolbar?: boolean }
const DEFAULT_DIAG: DiagSettings = { on: false, repo: 'TurboNZL/turbofeedback', token: '', history: false };
const urlTab = hosted ? (hw.__tvStartTab ?? null) : new URLSearchParams(location.search).get('tab');
const state = {
  feed: null as null | { cards: FeedCard[]; more: boolean; at: number },
  feedState: '' as '' | 'loading' | 'empty' | 'failed' | 'permission', feedMsg: '',
  tab: (TABS.some(([id]) => id === urlTab) || urlTab === 'home' || urlTab === 'you' ? urlTab : 'overview') as Tab, filter: { ...DEFAULT_FILTER } as Filter, all: [] as Watch[], imports: [] as ImportInfo[], update: null as UpdateState | null, autoUpdate: true, helper: undefined as HelperInfo | null | undefined, safety: undefined as SafetyCopy | null | undefined, safetyOn: true, persisted: undefined as boolean | undefined, copied: false, updateProblem: '', folder: '', updateMsg: '', updateBusy: false, thumbs: true, channelPics: true, opens: 'youtube' as Opens, appFlags: { ownHome: true, ownShorts: true, deskSite: true } as Record<string, boolean>, frameProbe: null as { at: number; version: string; probe: Record<string, unknown>[] } | null, previewProbe: null as PreviewProbe | null, deskEvents: [] as Record<string, unknown>[], look: normalizeLook(null) as Look, sync: { address: '', code: '', asking: '', busy: false, msg: '', addrIn: '', codeIn: '', phones: [] as Phone[], finding: false, searched: false, qr: null as null | { link: string; stop: () => void }, pending: null as null | { body: string; code: string; key: string; device: string; count: number }, reply: null as null | ((yes: boolean) => void), auto: false, lastAsker: '' }, paired: [] as Peer[], twChat: { status: '', msg: '', login: '', msgs: [] as ChatMessage[], h: null as ChatHandle | null }, device: 'This browser', account: '', profiles: [] as string[], importAccount: '',
  top: { kind: 'channels' as 'channels' | 'videos' | 'categories', by: 'plays' as 'plays' | 'ms' }, metric: 'auto' as 'auto' | 'plays' | 'ms', historyLimit: 100, notice: null as { kind: 'ok' | 'bad'; text: string } | null,
};

/** Finding the Shorts among imported watches (Takeout calls every one a plain video): asks YouTube about each distinct id, a batch at a time. */
const shortsFix = { running: false, stop: false, total: 0, done: 0, found: 0, msg: '' };
async function findShorts(): Promise<void> {
  if (shortsFix.running) return;
  const known = await getMeta<Record<string, boolean>>('shortChecks', {});
  const ids = idsToCheck(state.all, known);
  Object.assign(shortsFix, { running: true, stop: false, total: ids.length, done: 0, found: 0, msg: '' });
  render();
  const BATCH = 30;
  for (let i = 0; i < ids.length && !shortsFix.stop; i += BATCH) {
    const batch = ids.slice(i, i + BATCH);
    let r: { shorts: string[]; checked: number; error: string };
    try {
      const n = appNative();
      if (n?.checkShorts) r = JSON.parse(await new Promise<string>((res) => setTimeout(() => res(n.checkShorts!(JSON.stringify(batch))), 0)));
      else r = await checkShortsExt(batch);
    } catch (err) { r = { shorts: [], checked: 0, error: String((err as Error)?.message || err).slice(0, 80) }; }
    if (r.error) { shortsFix.msg = `Stopped: ${r.error}. Tap Find Shorts again to carry on where it stopped.`; break; }
    for (const id of batch) known[id] = r.shorts.includes(id);
    shortsFix.done += batch.length; shortsFix.found += r.shorts.length;
    await setMeta('shortChecks', known);
    const changed = applyShortAnswers(state.all, known);
    if (changed.length) { await putWatches(changed); const by = new Map(changed.map((w) => [w.id, w])); state.all = state.all.map((w) => by.get(w.id) ?? w); }
    if (state.tab === 'data') render();
    await new Promise((res) => setTimeout(res, 1500)); // gentle on YouTube (owner 2026-12-14: afraid of being rate limited)
  }
  shortsFix.running = false;
  if (!shortsFix.msg) shortsFix.msg = shortsFix.stop ? 'Stopped.' : `Done: ${shortsFix.found} Shorts found among ${shortsFix.done} videos.`;
  render();
}
/** The browser extension asks youtube.com itself (it holds that host permission): a Short's address answers, a video's redirects. */
async function checkShortsExt(ids: string[]): Promise<{ shorts: string[]; checked: number; error: string }> {
  const shorts: string[] = []; let checked = 0, error = '';
  const queue = ids.slice();
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let id = queue.shift(); id && !error; id = queue.shift()) {
      try {
        const res = await fetch(`https://www.youtube.com/shorts/${id}`, { redirect: 'manual', credentials: 'omit' });
        if (res.status === 429 || res.status >= 500) error = `YouTube answered ${res.status}`;
        else { if (res.ok) shorts.push(id); checked++; }
      } catch { error = 'the browser did not let this page ask youtube.com (allow the YouTube site access for the extension)'; }
    }
  }));
  return { shorts, checked, error };
}

/** One channel's picture, read from its page when the person opens that channel from the stats (owner, round 22), kept like the Data card's answers. */
async function pictureFor(id: string): Promise<void> {
  try {
    const n = appNative();
    const r: { pics: Record<string, string>; error: string } = n?.fetchPictures ? JSON.parse(await new Promise<string>((res) => setTimeout(() => res(n.fetchPictures!(JSON.stringify([id]))), 0))) : await fetchPicturesExt([id]);
    const url = r.pics[id];
    if (!url) return;
    const known = await getMeta<Record<string, string>>('avatarChecks', {});
    known[id] = url;
    await setMeta('avatarChecks', known);
    const changed = applyAvatarAnswers(state.all, known);
    if (changed.length) { await putWatches(changed); const by = new Map(changed.map((w) => [w.id, w])); state.all = state.all.map((w) => by.get(w.id) ?? w); render(); }
  } catch { /* the picture stays missing; the Data card can still find it */ }
}

/** Finding channel pictures for imported watches (Takeout names a channel but gives no picture): each channel's page names it as og:image. No developer API, no key. */
const picsFix = { running: false, stop: false, total: 0, done: 0, found: 0, msg: '' };
async function findPictures(): Promise<void> {
  if (picsFix.running) return;
  const known = await getMeta<Record<string, string>>('avatarChecks', {});
  // (24 Dec) until now the computer read too little of each page and kept "no picture" for every channel: those are asked again, once
  if ((await getMeta('avatarChecksV', 1)) < 2) { for (const id of Object.keys(known)) if (!known[id]) delete known[id]; await setMeta('avatarChecksV', 2); }
  const ids = channelsToCheck(state.all, known);
  Object.assign(picsFix, { running: true, stop: false, total: ids.length, done: 0, found: 0, msg: '' });
  render();
  const BATCH = appNative()?.fetchPictures ? 10 : 12;
  for (let i = 0; i < ids.length && !picsFix.stop; i += BATCH) {
    const batch = ids.slice(i, i + BATCH);
    let r: { pics: Record<string, string>; checked: number; error: string };
    try {
      const n = appNative();
      if (n?.fetchPictures) r = JSON.parse(await new Promise<string>((res) => setTimeout(() => res(n.fetchPictures!(JSON.stringify(batch))), 0)));
      else r = await fetchPicturesExt(batch);
    } catch (err) { r = { pics: {}, checked: 0, error: String((err as Error)?.message || err).slice(0, 80) }; }
    if (r.error) { picsFix.msg = `Stopped: ${r.error}. Tap Find pictures again to carry on where it stopped.`; break; }
    for (const id of batch) known[id] = r.pics[id] ?? '';
    picsFix.done += batch.length; picsFix.found += Object.keys(r.pics).length;
    await setMeta('avatarChecks', known);
    const changed = applyAvatarAnswers(state.all, known);
    if (changed.length) { await putWatches(changed); const by = new Map(changed.map((w) => [w.id, w])); state.all = state.all.map((w) => by.get(w.id) ?? w); }
    if (state.tab === 'data') render();
    await new Promise((res) => setTimeout(res, 1500));
  }
  picsFix.running = false;
  if (!picsFix.msg) picsFix.msg = picsFix.stop ? 'Stopped.' : `Done: ${picsFix.found} pictures found for ${picsFix.done} channels.`;
  render();
}
async function fetchPicturesExt(ids: string[]): Promise<{ pics: Record<string, string>; checked: number; error: string }> {
  const pics: Record<string, string> = {}; let checked = 0, error = '';
  const queue = ids.slice();
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let id = queue.shift(); id && !error; id = queue.shift()) {
      try {
        const res = await fetch(`https://www.youtube.com/channel/${id}`, { credentials: 'omit' });
        if (res.status === 429 || res.status >= 500) { error = `YouTube answered ${res.status}`; continue; }
        if (res.ok) { const u = await pictureInPage(res); if (u) pics[id] = u; }
        checked++;
      } catch { error = 'the browser did not let this page ask youtube.com'; }
    }
  }));
  return { pics, checked, error };
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const initial = (s: string) => esc((s.trim()[0] ?? '?').toUpperCase());
const dur = (ms: number) => (ms > 0 ? formatDuration(ms) : '—');

/** Fills in channels that other watches already name (and stores the fix), so "Unknown channel" shrinks as the history learns. */
async function heal(): Promise<number> {
  const fixed = healChannels(state.all);
  const cache = await getMeta<Record<string, boolean>>('shortChecks', {});
  const byId = new Map(fixed.map((w) => [w.id, w]));
  for (const w of applyShortAnswers(state.all.map((x) => byId.get(x.id) ?? x), cache)) byId.set(w.id, w);
  const pcache = await getMeta<Record<string, string>>('avatarChecks', {});
  for (const w of applyAvatarAnswers(state.all.map((x) => byId.get(x.id) ?? x), pcache)) byId.set(w.id, w);
  fixed.length = 0; fixed.push(...byId.values());
  if (!fixed.length) return 0;
  await putWatches(fixed);
  const by = new Map(fixed.map((w) => [w.id, w]));
  state.all = state.all.map((w) => by.get(w.id) ?? w);
  return fixed.length;
}

/** Looks at the safety copy outside the browser; when this history is empty but the copy is not, says so on the first screen. */
async function refreshSafety(): Promise<void> {
  state.safety = await safetyCopy();
  if (state.safety && state.safety.count > 0 && state.all.length === 0 && !state.notice) state.notice = { kind: 'bad', text: `This history is empty, but a safety copy outside the browser has ${state.safety.count} watches (saved ${humanDateTime(state.safety.at)}). Open Data → Safety copy to restore it.` };
  if (state.tab === 'data' || state.all.length === 0) render();
}

// ---------- screens the core describes (native/core, run by the helper on its file): Stats and You; the page never holds the history for them ----------
let coreOn = false, historyRead = false, told: Screens | null = null, about: { name: string; id: string; title: string } | null = null;
/** The whole history in this page: for what is not described yet (Data, imports, restores). Without the helper, always. */
async function needHistory(): Promise<void> { if (historyRead) return; state.all = dropTakeoutTwins(await allWatches()); historyRead = true; if (!coreOn) await heal(); }
const described = (): string => (coreOn && (screenOf(state.tab) === 'stats' ? 'stats' : screenOf(state.tab) === 'settings' ? 'settings' : state.tab === 'you' && !list ? 'you' : '')) || '';
async function deed(d: Deed): Promise<void> {
  const t = (k: string) => String(d[k] ?? '');
  switch (d.do) {
    case 'keep': await keep(t('key'), d.value); return;
    case 'say': toast(t('text')); return;
    case 'change': void work(t('doing'), async () => { await askCore(t('name'), d.args as Record<string, unknown>); if (d.said) toast(t('said')); }); return;
    case 'visit': { const p = t('place'); if (p === 'twitch') { state.tab = 'tw'; render(); } else signIn(({ twitchSignIn: 'twitch', twitchSite: 'twitch', switchAccount: 'youtube-switch', switchChannel: 'youtube-channel' } as Record<string, string>)[p] ?? 'youtube'); return; }
    case 'play': openYoutube(t('path')); return;
    case 'list': case 'channel': openPath(t('path'), t('title') || t('name')); return;
    case 'twitch': openTwitchChannel(t('login')); return;
    case 'screen': about = { name: t('name'), id: t('id'), title: t('title') }; render(); jumpTop(); return;
    case 'switch': if (t('name') === 'alerts') await setTwAlerts(d.on === true); return; // the others are a phone's
    case 'clear': void work('Deleting', async () => { await clearWatches(); await setMeta('imports', []); toast('The history on this computer is deleted'); }); return;
    case 'chooseFile': chooseFile(); return;
    case 'saveBackup': void work('Writing the backup', async () => { download(`turboviewer-backup-${fileDate(Date.now())}.json`, await askCore('backup', { pass: t('pass'), app: facts() })); toast('The backup is saved'); }); return;
    case 'unlock': { const f = locked; if (d.pass == null) { locked = null; workError = ''; } else if (f) void work('Opening the backup', () => bringBack(f, t('pass'))); return; }
    case 'lookUp': case 'stopLookUp': await tellBackground({ type: 'learn', kinds: d.kinds === true, on: d.do === 'lookUp' }); return;
    case 'update': void (d.get ? getUpdate() : lookForUpdate()); return;
    case 'showCode': void showQr(); return;
    case 'hideCode': state.sync.qr?.stop(); state.sync.qr = null; state.sync.msg = ''; return;
    case 'answer': { const y = state.sync, yes = d.yes === true; if (y.pending) { if (yes) void acceptPairing(); else { y.pending = null; y.msg = ''; } } else { y.reply?.(yes); y.asking = ''; } return; }
    case 'findDevices': void searchPhones(); return;
    case 'askDevice': state.sync.addrIn = t('address'); void askPair(); return;
    case 'sync': { state.paired = await getPeers(); const p = state.paired.find((x) => x.id === d.id); if (p) void syncNow(p); return; }
    default: toast('That is not on the computer yet.');
  }
}
/** A setting is written down and used from now on. */
async function keep(key: string, v: unknown): Promise<void> {
  if (key === 'look') { state.look = normalizeLook(v); await saveLook(); return; }
  await setMeta(key, v);
  if (key === 'thumbs') state.thumbs = v !== false; else if (key === 'channelPics') state.channelPics = v !== false; else if (key === 'recordOff') recordOff = v === true;
  else if (key === 'autoUpdate') state.autoUpdate = v !== false; else if (key === 'device') state.device = String(v || defaultDevice()); else if (key === 'account') state.account = String(v ?? '');
  else if (key === 'nav') wearNav(v);
  else if (key === 'pairedDevices') { state.paired = await getPeers(); await linkOpen(); }
}
// what is being done to the history, in words, what went wrong, and a backup that waits for its password
let doing = '', workError = '', locked: string | null = null;
async function work(what: string, f: () => Promise<void>): Promise<void> {
  doing = what; workError = ''; void told?.refresh();
  try { await f(); state.imports = await getMeta<ImportInfo[]>('imports', []); } catch (e) { workError = (e as Error).message; }
  historyRead = false; doing = ''; void told?.refresh();
}
const tellBackground = async (m: Record<string, unknown>): Promise<unknown> => { const rt = (globalThis as unknown as { chrome?: { runtime?: { sendMessage?: (m: unknown) => Promise<unknown> } } }).chrome?.runtime; return Promise.resolve(rt?.sendMessage?.(m)).catch(() => undefined); };
function chooseFile(): void {
  const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,.zip,application/json,application/zip';
  i.onchange = () => { const f = i.files?.[0]; if (f) void work('Reading the file', () => bringIn(f)); }; i.click();
}
/** A backup, or Google's history as JSON or in its zip. */
async function bringIn(f: File): Promise<void> {
  let text: string; const head = new Uint8Array(await f.slice(0, 2).arrayBuffer());
  if (head[0] === 0x50 && head[1] === 0x4b) {
    const e = (await readZip(new Uint8Array(await f.arrayBuffer()), { files: 5000, bytes: 400_000_000 })).find((x) => /\.json$/i.test(x.path) && /watch|history/i.test(x.path));
    if (!e) throw new Error('No watch history in JSON was found in this zip. In Takeout choose JSON for the History format.'); text = new TextDecoder().decode(e.data);
  } else text = await f.text();
  if (!text.trimStart().startsWith('[')) return bringBack(text, '');
  let all: unknown[]; try { all = JSON.parse(text) as unknown[]; } catch { throw new Error('This file is not JSON. In Takeout choose JSON for the History format.'); }
  // in parts: one message to the helper holds only so much, and a long history is tens of thousands of lines
  let added = 0, found = 0, none: Error | null = null;
  for (let i = 0; i < all.length; i += 5000) {
    if (all.length > 5000) { doing = `Adding what is in it, ${Math.round((i / all.length) * 100)}%`; void told?.refresh(); }
    try { const r = await askCore('takeout', { name: f.name, size: f.size, text: JSON.stringify(all.slice(i, i + 5000)), account: '' }); added += Number(r?.added) || 0; found += Number(r?.found) || 0; } catch (e) { none = e as Error; if (!/No watched videos/.test(none.message)) throw e; }
  }
  if (!found) throw none ?? new Error('No watched videos were found in this file.');
  toast(`Added ${added.toLocaleString('en')} watch${added === 1 ? '' : 'es'} of ${found.toLocaleString('en')} in the file`);
}
async function bringBack(text: string, pass: string): Promise<void> {
  const r = await askCore('restore', { text, pass, app: facts() }); if (r?.needsPass) { locked = text; return; }
  locked = null; const set = (r?.deeds ?? []) as Deed[]; for (const d of set) await deed(d); const n = Number(r?.added) || 0;
  toast(`Added ${n.toLocaleString('en')} watch${n === 1 ? '' : 'es'}${set.length ? ' and the settings' : ''} from the backup`);
}
// ---- updates, as the described Settings shows them ----
let upNow: { status: string; message?: string } | null = null;
async function lookForUpdate(): Promise<void> { upNow = { status: 'checking' }; void told?.refresh(); state.update = await checkNow(); upNow = state.update.error ? { status: 'error', message: state.update.error } : isUpdate(state.update) ? null : { status: 'none' }; void told?.refresh(); }
async function getUpdate(): Promise<void> { upNow = { status: 'downloading' }; void told?.refresh(); try { await installViaHelper(() => undefined); } catch (e) { upNow = { status: 'error', message: (e as Error).message }; void told?.refresh(); } }
/** What only the page knows. */
function facts(): Record<string, unknown> {
  const y = state.sync, at = y.qr ? parsePairingLink(y.qr.link) : null, good = /^(Paired|Synced|Got) /.test(y.msg), busy = y.finding ? 'Looking for devices' : y.busy ? y.msg || 'Pairing' : '';
  return {
    desk: true, device: state.device, version: currentVersion(), signedIn: ytSigned() === true, twitchIn: false, doing, error: workError, locked: locked !== null, ...(twAlertsOn === null ? {} : { alerts: twAlertsOn }),
    update: { version: state.update?.latest?.version ?? '', ...(upNow ?? (isUpdate(state.update) ? { status: 'found' } : state.updateProblem ? { status: 'error', message: state.updateProblem } : { status: '' })) },
    link: { busy, error: busy || good ? '' : y.msg, said: good ? y.msg : '', code: at?.code ?? '', address: at ? `${at.host}:${at.port}` : '', found: y.searched || y.phones.length ? y.phones : null, asking: y.asking || (y.pending?.device ?? null) },
  };
}
/** Parts of a described screen that are a whole thing of the page's own. */
function ownPart(name: string, box: HTMLElement): (() => void) | void {
  if (name === 'looks') { const p = document.createElement('turbo-themes-picker'); p.setAttribute('sections', 'ui,theme');
    // on youtube.com our styles stand beside <head> and only reach our own body; the picker's preview copies what is in <head>, so it gets them here
    const root = document.documentElement, same = (): void => { if (root.classList.contains('tv-host')) p.querySelectorAll('iframe').forEach((f) => {
      const d = f.contentDocument, own = d?.head.querySelector('[data-own]'); if (!d?.body || !own) return; d.documentElement.classList.add('tv-host'); d.body.id = document.body.id; let i = 0;
      root.querySelectorAll<HTMLStyleElement>(':scope > style:not(#tv-host-css)').forEach((x) => { const k = `doc${i++}`; let c = d.head.querySelector<HTMLStyleElement>(`[data-doc="${k}"]`); if (!c) { c = d.createElement('style'); c.dataset.doc = k; d.head.insertBefore(c, own); } if (c.textContent !== x.textContent) c.textContent = x.textContent; });
    }); };
    const seen = new MutationObserver(same); seen.observe(p, { childList: true, subtree: true }); root.querySelectorAll(':scope > style').forEach((x) => seen.observe(x, { childList: true, characterData: true, subtree: true }));
    box.append(p); same(); setTimeout(themeSelects, 0); return () => seen.disconnect(); }
  if (name === 'packs') { box.innerHTML = packsPart(); return; }
  if (name === 'plugins') {
    let off: (() => void) | null = null, gone = false; void plugins().then((p) => { if (gone) return; if (p) off = p.mountPluginsTab(box); else box.textContent = 'The plugins could not be loaded.'; });
    return () => { gone = true; off?.(); };
  }
}
/** Our addresses for the places within a described screen. */
const PLACES: Partial<Record<Tab, string>> = { app: 'appearance', yt: 'youtube', data: 'data', plugins: 'plugins', overview: 'overview', top: 'top', activity: 'when', insights: 'insights', history: 'history' };
let placed = '';
function drawDescribed(view: HTMLElement, name: string): void {
  let box = view.querySelector<HTMLElement>(':scope > .dk-page');
  if (!box || !told) { box = document.createElement('div'); box.className = 'dk-page'; view.replaceChildren(box); told?.close(); placed = ''; told = screens(box, facts, deed, (text) => toast(text), { own: ownPart, shown: (n, tab) => {
    if ((n !== 'stats' && n !== 'settings') || screenOf(state.tab) !== n) return; const at = (Object.keys(PLACES) as Tab[]).find((k) => PLACES[k] === tab && screenOf(k) === n); placed = tab; if (at && at !== state.tab) { state.tab = lastTab[screenOf(at)] = at; syncUrl(at); document.body.dataset.tab = at; }
  } }); }
  const packsBox = view.querySelector<HTMLElement>('.dk-own-packs'); if (packsBox) { const h = packsPart(); if (packsBox.dataset.was !== h) { packsBox.dataset.was = h; packsBox.innerHTML = h; } }
  if (about && name === 'stats') void told.show(about.name, about.id, { title: about.title, run: () => { about = null; render(); jumpTop(); } }); else { const place = PLACES[state.tab]; if (place && place !== placed) { placed = place; void told.show(name); void told.go(place); } else void told.show(name); }
}

/** Why the history could not go into the helper's file; it is then still in the browser, and used from there. */
let stuck = '';
async function load(): Promise<void> {
  coreOn = !nativeApp() && !!(await askCore('screenKeys').catch(() => null));
  if (!coreOn) { await needHistory(); stuck = nativeApp() ? '' : String(await getMeta('moveProblem', '')); } else void (async () => { await askCore('heal', { shorts: await getMeta('shortChecks', {}), pics: await getMeta('avatarChecks', {}) }); })().catch(() => undefined);
  state.imports = await getMeta<ImportInfo[]>('imports', []);
  state.paired = await getPeers();
  state.twChat.login = await getMeta('twChatLogin', '');
  void helperInfo().then(async (h) => {
    state.helper = h;
    // the helper can read the distribution's own name; an untouched default "Linux on X" becomes "Arch Linux on X"
    // an untouched default name ("Linux on Google Chrome", or one an older version made from them) gets the distro and the real browser
    const untouched = state.device === defaultDevice() || (!!h?.distro && state.device === defaultDevice(h.distro));
    if (h && (h.distro || h.browser) && untouched) { const nm = defaultDevice(h.distro, h.browser); if (nm !== state.device) { state.device = nm; await setMeta('device', state.device); } }
    if (state.tab === 'app' || state.tab === 'yt') render();
  });
  state.safetyOn = await getMeta('safetyCopy', true);
  recordOff = await getMeta('recordOff', false);
  void refreshSafety();
  // ask the browser not to evict this extension's storage (the extension also holds the unlimitedStorage permission)
  // (not awaited: inside youtube.com's frame the browser may never answer)
  void Promise.resolve(navigator.storage?.persist?.()).then((p) => { state.persisted = p ?? undefined; }, () => undefined);
  state.updateProblem = await getMeta('updateProblem', '');
  state.update = await lastState(); state.autoUpdate = await autoCheckOn(); state.folder = await storedFolderName();
  state.thumbs = await getMeta('thumbs', true); // on by default since round 10 (owner)
  { const o = await getMeta<string>('opens', 'youtube'); state.opens = o === 'settings' || o === 'twitch' ? o : 'youtube'; }
  if (inExtension()) wearNav(await getMeta<string>('nav', 'rail'));
  state.channelPics = await getMeta('channelPics', true);
  for (const k of Object.keys(state.appFlags)) state.appFlags[k] = await getMeta(k, true);
  state.deskEvents = await getMeta<Record<string, unknown>[]>('deskEvents', []);
  state.frameProbe = await getMeta<{ at: number; version: string; probe: Record<string, unknown>[] } | null>('frameProbe', null);
  state.previewProbe = await getMeta<PreviewProbe | null>('previewProbe', null);
  { const d = await getMeta('device', ''); state.device = d && d !== 'This browser' ? d : defaultDevice(); }
  state.account = await getMeta('account', '');
  { const p = await getMeta<unknown>('profiles', []); state.profiles = Array.isArray(p) ? p.filter((n): n is string => typeof n === 'string' && !!cleanAccount(n)) : []; }
  state.look = normalizeLook(await getMeta<unknown>('look', null));
  state.importAccount = await getMeta('importAccount', '');
  state.filter = { ...DEFAULT_FILTER, ...(await getMeta<Partial<Filter>>('filter', {})) };
}

let loadError = '';
const saveFilter = () => setMeta('filter', state.filter);
const saveImports = () => setMeta('imports', state.imports);
/** What the stats are computed from: everything except the files the user has hidden. */
const visible = () => visibleWatches(state.all, state.imports);

// ---------- pieces ----------
function tiles(s: Stats): string {
  const t = (v: string, l: string) => `<div class="tile card"><b>${v}</b><span>${l}</span></div>`;
  return `<div class="tiles">${t(String(s.plays), 'watches')}${t(s.ms ? formatDuration(s.ms) : '—', 'time watched' + (s.estimatedPlays ? ' (measured)' : ''))}${t(String(s.distinctVideos), 'different videos')}${t(String(s.distinctChannels), 'channels')}${t(`${s.currentStreak} day${s.currentStreak === 1 ? '' : 's'}`, `current streak · best ${s.longestStreak.days}`)}${t(s.avgMsPerDay ? formatDuration(s.avgMsPerDay) : '—', 'per day on average')}</div>`;
}

function topRows(rows: TopRow[], kind: 'channels' | 'videos' | 'categories', by: 'plays' | 'ms', n = 10): string {
  if (!rows.length) return '<p class="muted">Nothing yet.</p>';
  const list = [...rows].sort((a, b) => b[by] - a[by] || b.plays - a.plays).slice(0, n);
  return `<ul class="list">${list.map((r, i) => {
    const href = kind === 'categories' ? `https://www.twitch.tv/search?term=${encodeURIComponent(r.label)}` : kind === 'videos' ? watchUrl({ videoId: r.videoId ?? '', kind: 'video' }) : channelUrl(r.channelId) ?? `https://www.youtube.com/results?search_query=${encodeURIComponent(r.label)}`;
    const pic = kind === 'channels' && state.channelPics && r.pic ? `<img class="thumb avatar-img" loading="lazy" referrerpolicy="no-referrer" src="${esc(r.pic)}" alt="">` : kind === 'videos' && state.thumbs && r.videoId && thumbUrl(r.videoId) ? `<img class="thumb" loading="lazy" referrerpolicy="no-referrer" src="${thumbUrl(r.videoId)}" alt="">` : `<span class="avatar">${initial(r.label)}</span>`;
    // a channel with no picture yet: opening its page also fetches the picture from that page (owner, round 22)
    const chpic = kind === 'channels' && !r.pic && r.channelId && /^UC[\w-]{22}$/.test(r.channelId) ? ` data-chpic="${esc(r.channelId)}"` : '';
    return `<li class="row"><span class="rank">${i + 1}</span>${pic}<div class="grow"><div class="t"><a href="${esc(href)}"${chpic} target="_blank" rel="noreferrer noopener">${esc(r.label)}</a></div>${kind === 'videos' ? `<div class="s">${esc(r.sub)}</div>` : ''}</div><div class="num"><b>${r.plays}</b> watches${r.ms > 0 ? `<br>${dur(r.ms)}` : ''}</div></li>`;
  }).join('')}</ul>`;
}

function empty(): string {
  return `<div class="empty"><h2>No history yet</h2><p class="muted">Watch something on YouTube with this extension on, and it appears here. To bring in your past,<br>import your Google Takeout watch history.</p><p><button class="btn btn-accent" data-go="data">Import history</button></p></div>`;
}

/** A small notice on every tab when a newer release is out; the Data tab has the controls. */
function updateBanner(): string {
  // the Updates card lives on This App (owner, round 13: the button opened Data)
  return isUpdate(state.update) && state.tab !== 'app' ? `<div class="notice" role="status">TurboViewer ${esc(state.update.latest.version)} is available (you have ${esc(currentVersion())}). <button class="btn" data-go="app" data-anchor="updates">Update</button></div>` : '';
}


/** Which installer fits this computer: Windows gets the PowerShell one (install.ps1), Linux the bash one; macOS has none yet. */
function desktopOs(): 'windows' | 'linux' | 'mac' | 'other' {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const p = `${nav.userAgentData?.platform ?? ''} ${navigator.platform ?? ''} ${navigator.userAgent}`.toLowerCase();
  return p.includes('win') ? 'windows' : p.includes('mac') ? 'mac' : p.includes('linux') || p.includes('x11') ? 'linux' : 'other';
}
/** The one-time setup of the updater helper: the command downloads the latest release, installs it and registers the helper. */
function installCommand(_rel: { version: string; zipUrl: string | null }): string {
  return desktopOs() === 'windows'
    ? 'irm https://raw.githubusercontent.com/TurboNZL/turboviewer/main/install.ps1 | iex'
    : 'curl -fsSL https://raw.githubusercontent.com/TurboNZL/turboviewer/main/install.sh | bash';
}
function helperSteps(rel: { version: string; zipUrl: string | null }): string {
  const os = desktopOs();
  if (os === 'mac') return '<p>Updating from here needs the TurboViewer helper, which is not made for macOS yet. Download the new release from GitHub and load it again.</p>';
  const cmd = installCommand(rel);
  const where = os === 'windows' ? 'Windows: paste this in PowerShell (Start menu, type PowerShell)' : 'Linux: paste this in a terminal';
  return `<p>To update from here, install the TurboViewer helper once on this computer (${where}):</p><pre class="cmd"><code id="updCmd">${esc(cmd)}</code></pre><div class="form"><button class="btn" id="updCopy">${state.copied ? 'Copied' : 'Copy command'}</button><button class="btn" id="updRetry">I've installed it</button></div><p class="muted">It asks which browser and profile, installs TurboViewer and the helper, and starts that profile with the extension loaded. After that, the Update now button here installs updates by itself.</p>`;
}

function updatesCard(): string {
  const u = state.update, newer = isUpdate(u), inPlace = canUpdateInPlace();
  const head = newer ? `<p><b>Version ${esc(u.latest.version)}</b> is available. You have ${esc(currentVersion())}.</p>${u.latest.notes ? `<p class="muted">${esc(u.latest.notes.slice(0, 400))}</p>` : ''}` : `<p>You have the latest version (${esc(currentVersion())}).${u?.checkedAt ? ` <span class="muted">Checked ${humanDateTime(u.checkedAt)}.</span>` : ''}</p>${u?.error ? `<p class="muted">The last check failed: ${esc(u.error)}</p>` : ''}`;
  const app = nativeApp();
  const how = !newer ? '' : app
    ? (u.latest.apkUrl ? `<div class="form"><button class="btn btn-accent" id="updApk"${state.updateBusy ? ' disabled' : ''}>Download and install ${esc(u.latest.version)}</button></div><p class="muted">The app downloads the update from GitHub; Android then asks you to confirm the install. The first time it may ask to allow installs from TurboViewer.</p>` : `<p class="muted">The Android app file is not attached to this release yet. It is added a few minutes after the release appears: tap Check now again shortly.</p>`)
    : state.helper
    ? `<div class="form"><button class="btn btn-accent" id="updNow"${state.updateBusy ? ' disabled' : ''}>Update now to ${esc(u.latest.version)}</button></div><p class="muted">The TurboViewer helper downloads the release from GitHub, checks it, puts it in ${esc(state.helper.folder)} and the extension reloads. No save boxes.</p>`
    : canUseHelper()
    ? `${helperSteps(u.latest)}${inPlace ? `<p class="muted">Or, in this browser, pick the extension's folder once and install from here:</p><div class="form"><button class="btn" id="updPick">${state.folder ? `Folder: ${esc(state.folder)} (change)` : 'Choose the extension folder'}</button><button class="btn" id="updInstall"${state.folder && !state.updateBusy ? '' : ' disabled'}>Install ${esc(u.latest.version)}</button></div>` : ''}`
    : `<div class="form"><a class="btn btn-accent" style="text-decoration:none" href="${esc(u.latest.zipUrl ?? u.latest.page)}" target="_blank" rel="noreferrer noopener">Download ${esc(u.latest.version)}</a></div><p class="muted">This browser cannot write to the extension folder: download the zip and replace the files, or install with the one-command installer (it updates by itself after that).</p>`;
  return `<h2 id="updates">Updates</h2><div class="card">${head}${how}${state.updateMsg ? `<div class="notice" role="status">${esc(state.updateMsg)}</div>` : ''}
    ${state.updateProblem ? `<div class="notice bad" role="status">${esc(state.updateProblem)}</div>` : ''}
    ${sw('autoUpdate', state.autoUpdate, 'Check for updates every 12 hours')}<div class="form"><button class="btn" id="updCheck"${state.updateBusy ? ' disabled' : ''}>Check now</button></div>
    <p class="muted">A check is one anonymous request to this project's GitHub releases page, with nothing about you in it. Turn it off and nothing is ever sent.</p></div>`;
}

/** "Watching now": the newest measured watch was updated in the last 15 seconds. */
function nowWatching(now: number): string {
  const w = [...state.all].reverse().find((x) => x.exact);
  if (!w || now - w.ts > 15_000) return '';
  return `<div class="notice ok live" role="status"><b>● Watching now</b> · ${esc(w.title)} <span class="muted">· ${esc(w.channel)} · ${formatDuration(w.ms)} so far</span></div>`;
}

// ---------- the You screen (the Android app's own page; YouTube's library stays behind its links) ----------
// ---------- signing in and notifications (2026-12-15, owner: "do notifications, and also provide a way to sign in") ----------
const YT_SIGNIN = 'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F';
const TW_SIGNIN = 'https://www.twitch.tv/login';
/** Who is signed in: the app reads its own cookies (TVNative.signedIn); the extension learns it from YouTube's answer to the notifications call. */
let who: { yt?: boolean; tw?: boolean } = {};
let notes: { state: '' | 'loading' | 'ok' | 'failed' | 'signin'; items: Note[]; at: number; why: string } = { state: '', items: [], at: 0, why: '' };
function signedState(): void {
  try { const j = appNative()?.signedIn?.(); if (j) who = JSON.parse(j) as typeof who; } catch { /* not in the app */ }
}
function loadNotes(force = false): void {
  if (!canAct) return; // the call is YouTube's own, made by its page
  if (!force && (notes.state === 'loading' || (notes.at && Date.now() - notes.at < 5 * 60_000))) return;
  notes.state = 'loading'; notes.at = Date.now();
  const n = ++actSeq; actWaiting.set(n, 'notes');
  toHost({ tvAct: { a: 'notes', n } });
}
const YT_CHOOSER = 'https://accounts.google.com/AccountChooser?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F';
const YT_CHANNELS = 'https://www.youtube.com/channel_switcher?next=%2F';
/** Sign in, or pick another account (2026-12-15, owner: "add sign-in/account picker entry points"): `youtube` signs in, `youtube-switch` opens
 *  Google's account chooser, `youtube-channel` YouTube's own channel switcher (brand accounts), `twitch` Twitch's sign-in. */
function signIn(which: string): void {
  closeAcctMenu();
  if (appNative()?.signIn) { appNative()!.signIn!(which); return; }
  const url = which === 'twitch' ? TW_SIGNIN : which === 'youtube-switch' ? YT_CHOOSER : which === 'youtube-channel' ? YT_CHANNELS : YT_SIGNIN;
  if (which !== 'twitch' && framed) { try { window.top!.location.href = url; return; } catch { /* the browser refused: a new tab */ } }
  window.open(url, '_blank', 'noopener');
}
const canSignIn = () => framed || !!appNative()?.signIn;
/** YouTube's state: true signed in, false not, undefined not known yet. */
function ytSigned(): boolean | undefined {
  signedState();
  return who.yt ?? (notes.state === 'signin' ? false : notes.state === 'ok' ? true : undefined);
}
/** The rows of the account picker, shared by the Accounts card and the menu on the search bar. */
function acctRows(): string {
  const yt = ytSigned(), tw = who.tw;
  const btn = (id: string, label: string, main = false) => `<button type="button" class="btn${main ? ' btn-accent' : ' btn-ghost'}" data-signin="${id}">${label}</button>`;
  const status = (on: boolean | undefined) => on === true ? 'Signed in' : on === false ? 'Not signed in' : 'Sign in to see your own feeds and lists';
  return `<div class="row acct"><div class="grow"><b>YouTube</b><div class="s muted">${status(yt)}</div></div><div class="acct-btns">${yt ? `${btn('youtube-switch', 'Switch account')}${appNative() ? '' : btn('youtube-channel', 'Switch channel')}` : btn('youtube', 'Sign in', true)}</div></div>
  <div class="row acct"><div class="grow"><b>Twitch</b><div class="s muted">${status(tw)}</div></div><div class="acct-btns">${btn('twitch', tw ? 'Switch account' : 'Sign in', !tw)}</div></div>`;
}
function accountCard(): string {
  if (!canSignIn()) return '';
  return `<h2>Accounts</h2><div class="card">${acctRows()}<p class="muted small">You sign in on YouTube’s and Twitch’s own pages. TurboViewer never sees your password.</p></div>`;
}
/** The account button at the end of the search field (Home and You): a small menu with the same rows. */
let acctMenu: HTMLElement | null = null;
function closeAcctMenu(): void { acctMenu?.remove(); acctMenu = null; document.querySelector('[data-acct]')?.setAttribute('aria-expanded', 'false'); }
function toggleAcctMenu(btn: HTMLElement): void {
  if (acctMenu) { closeAcctMenu(); return; }
  const m = document.createElement('div');
  // (16 Dec, owner: "this is where the notifications panel is meant to be - there's already account sign in in settings") on youtube.com the
  // button opens the notifications; in the app (no signed call path for them yet) it keeps the account rows
  const bell = canAct;
  m.className = 'card tv-acct-menu'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', bell ? 'Notifications' : 'Accounts');
  btn.closest('.tv-search')?.appendChild(m);
  m.classList.toggle('tv-notes', bell);
  btn.setAttribute('aria-expanded', 'true');
  acctMenu = m;
  if (bell) loadNotes();
  fillAcctMenu();
}
/** How many notifications are unread, on the bell. */
function notesCount(): void {
  const n = notes.items.filter((x) => !x.read).length;
  const c = document.querySelector<HTMLElement>('[data-acct] .tv-bell-n'); if (c) { c.hidden = !n; c.textContent = n > 9 ? '9+' : String(n); }
}
function fillAcctMenu(): void {
  notesCount();
  if (!acctMenu) return;
  acctMenu.innerHTML = canAct ? notesBody(true) : `${acctRows()}<p class="muted small">Your history in TurboViewer stays the same whichever account you use.</p>`;
}
const NOTE_SETTINGS = 'https://www.youtube.com/account_notifications';
/** (16 Dec, owner) mark as read and remove, per notification, when YouTube gave the notification those tokens */
function noteBtns(x: Note, i: number): string {
  const read = !x.read && x.rd ? `<button class="btn btn-ghost note-btn" data-note-read="${i}" aria-label="Mark as read" title="Mark as read">${icon('<path d="M20 6 9 17l-5-5"/>')}</button>` : '';
  const hide = x.hide || x.hideRec ? `<button class="btn btn-ghost note-btn" data-note-hide="${i}" aria-label="Remove this notification" title="Remove">${icon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>')}</button>` : '';
  return read || hide ? `<span class="note-btns">${read}${hide}</span>` : '';
}
function noteAct(x: Note, what: 'read' | 'hide'): void {
  const token = what === 'read' ? x.rd : x.hide ?? x.hideRec; if (!token || !canAct) return;
  const n = ++actSeq; actWaiting.set(n, 'noteact');
  toHost({ tvAct: { a: what === 'hide' && x.hide ? 'fb' : 'noteRead', token, n } }); // both are YouTube's "interaction" request, but for a feedback token
  if (what === 'read') x.read = true; else notes.items = notes.items.filter((y) => y !== x);
  setTimeout(() => { actWaiting.delete(n); }, 12_000);
}
const NOTE_BELL = '<path d="M10.27 21a2 2 0 0 0 3.46 0"/><path d="M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33"/>';
function noteRow(x: Note, i: number): string {
  const face = state.channelPics && x.avatar ? `<img class="avatar avatar-img" loading="lazy" referrerpolicy="no-referrer" src="${esc(x.avatar)}" alt="">` : `<span class="avatar">${icon(NOTE_BELL)}</span>`;
  const pic = state.thumbs && x.thumb ? `<img class="thumb" loading="lazy" referrerpolicy="no-referrer" src="${esc(x.thumb)}" alt="">` : '';
  return `<li class="row note${x.read ? '' : ' unread'}${x.path ? ' note-link' : ''}" data-ni="${i}"${x.path ? ` data-yt="${esc(x.path)}" role="link" tabindex="0"` : ''}><i class="note-dot"${x.read ? '' : ' title="New"'}></i>${face}<div class="grow"><div class="t">${esc(x.text)}</div><div class="s">${esc(x.when)}</div></div>${pic}${noteBtns(x, i)}</li>`;
}
/** (24 Dec, owner: "make the notification ui and ux better") new ones first under their own heading, a dot on what is unread, a sign-in button where one is
 *  needed, and the actions as icons that stay at the top while the list scrolls. */
function notesBody(menu = false): string {
  const all = notes.items.map((x, i) => ({ x, i })), fresh = all.filter((n) => !n.x.read), old = all.filter((n) => n.x.read);
  const part = (t: string, l: typeof all) => (l.length ? `<h3 class="note-part">${t}</h3><ul class="list note-list">${l.map((n) => noteRow(n.x, n.i)).join('')}</ul>` : '');
  const say = (t: string, more = '', btn = '') => `<div class="note-empty">${icon(NOTE_BELL)}<b>${t}</b>${more ? `<p class="muted">${more}</p>` : ''}${btn}</div>`;
  const body = !all.length && (notes.state === 'loading' || notes.state === '') ? '<div class="note-skel"></div>'.repeat(4)
    : notes.state === 'signin' ? say('Sign in to see your notifications', 'They come from your YouTube account.', '<button class="btn btn-accent" data-signin="youtube">Sign in to YouTube</button>')
    : notes.state === 'failed' && !all.length ? say('YouTube did not answer', esc(notes.why || 'No reason given.'), '<button class="btn" data-notes-reload>Try again</button>')
    : all.length ? part('New', fresh) + part(fresh.length ? 'Earlier' : '', old).replace('<h3 class="note-part"></h3>', '') : say('Nothing new', 'New videos and replies show up here.');
  const act = (attr: string, label: string, d: string) => `<button class="btn btn-ghost note-btn" ${attr} aria-label="${label}" title="${label}">${icon(d)}</button>`;
  const head = `<div class="note-head"><b>Notifications</b><span class="note-acts">${notes.items.some((x) => !x.read && x.rd) ? act('data-notes-allread', 'Mark all as read', '<path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/>') : ''}${act('data-notes-reload', 'Refresh', '<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/>')}${act('data-yt="/account_notifications"', 'YouTube’s notification settings', '<path d="M4 21v-7"/><path d="M4 10V3"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M20 21v-5"/><path d="M20 12V3"/><path d="M2 14h4"/><path d="M10 8h4"/><path d="M18 16h4"/>')}</span></div>`;
  return menu ? `${head}<div class="note-scroll">${body}</div>` : body;
}
function notesCard(): string {
  // the notifications live in the bell on youtube.com (16 Dec); the app only links YouTube's own page
  if (!canAct) return appNative() ? `<h2>Notifications</h2><div class="card"><button class="btn" data-yt="/feed/notifications">Open YouTube’s notifications</button></div>` : '';
  return '';
}
const YOU_LINKS: [string, string, string][] = [
  ['Subscriptions', 'New videos from your channels', '/feed/subscriptions'], ['History', 'What YouTube remembers you watched', '/feed/history'],
  ['Playlists', 'Your own and saved playlists', '/feed/playlists'], ['Watch later', 'Saved for later', '/playlist?list=WL'], ['Liked videos', 'Everything you liked', '/playlist?list=LL'], ['Library on YouTube', 'YouTube’s own You page', '/feed/library'],
];
/** Lucide icons (ISC licence), drawn in the text colour so every look and palette applies (engine INTEGRATION 2.6). */
const YOU_ICONS: Record<string, string> = {
  '/feed/subscriptions': '<rect x="2" y="4" width="20" height="14" rx="2"/><path d="m10 8 5 3-5 3z"/><path d="M8 21h8"/>',
  '/feed/history': '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  '/feed/playlists': '<path d="M12 12H3"/><path d="M16 6H3"/><path d="M12 18H3"/><path d="m16 12 5 3-5 3v-6Z"/>',
  '/playlist?list=WL': '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  '/playlist?list=LL': '<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
  '/feed/library': '<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>',
};
const icon = (paths: string) => `<svg class="icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
/** Watched recently keeps its thumbnails (owner, round 22): the few newest are kept as small data addresses in localStorage, so the list shows them at
 *  once and without the network. Filled after the list is drawn; an image the browser will not hand over (no CORS) keeps its plain address. */
const THUMB_KEY = 'turboviewer.recentThumbs';
function thumbCache(): Record<string, string> { try { const o = JSON.parse(localStorage.getItem(THUMB_KEY) || '{}'); return o && typeof o === 'object' ? o as Record<string, string> : {}; } catch { return {}; } }
let thumbFilling = false, thumbNoCors = false;
async function fillRecentThumbs(ids: string[]): Promise<void> {
  if (thumbFilling || thumbNoCors || !state.thumbs) return;
  thumbFilling = true;
  try {
    const cache = thumbCache();
    let changed = false;
    for (const id of ids) {
      if (cache[id]) continue;
      try {
        const r = await fetch(thumbUrl(id), { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (!r.ok) continue;
        const b = await r.blob();
        if (b.size > 60_000 || !b.type.startsWith('image/')) continue;
        const url = await new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = () => rej(fr.error); fr.readAsDataURL(b); });
        if (!url.startsWith('data:image/')) continue;
        cache[id] = url;
        changed = true;
        document.querySelectorAll<HTMLImageElement>(`img[data-rthumb="${CSS.escape(id)}"]`).forEach((im) => { im.src = url; });
      } catch { thumbNoCors = true; break; /* no CORS or offline: the plain address stays, and this session does not ask again */ }
    }
    if (changed) {
      // keep only what the list shows (and a few spare), so the cache never grows
      const keep: Record<string, string> = {};
      for (const id of ids.slice(0, 16)) if (cache[id]) keep[id] = cache[id];
      try { localStorage.setItem(THUMB_KEY, JSON.stringify(keep)); } catch { /* full: fine */ }
    }
  } finally { thumbFilling = false; }
}
function youView(now: number): string {
  if (list) return listView();
  const recent = [...visible()].filter((w) => w.exact).sort((a, b) => b.ts - a.ts).slice(0, 8);
  const today = visible().filter((w) => dayKeyOf(w.ts) === dayKeyOf(now));
  const ms = today.reduce((a, w) => a + w.ms, 0);
  const links = YOU_LINKS.filter(([, , path]) => path !== '/feed/library' || !appNative()).map(([t, n, path]) => `<button class="you-link card" data-yt="${esc(path)}">${icon(YOU_ICONS[path] ?? '')}<span class="you-text"><b>${esc(t)}</b><span class="muted">${esc(n)}</span></span></button>`).join('');
  // the channel's picture (any watch of the channel that has one), when channel pictures are on (owner, round 13: You had none)
  const pics = new Map<string, string>();
  if (state.channelPics) for (const w of state.all) if (w.avatar) { pics.set(w.channelId || w.channel, w.avatar); }
  const face = (w: Watch) => { const u = state.channelPics ? (w.avatar || pics.get(w.channelId || w.channel)) : ''; return u ? `<img class="avatar avatar-img" loading="lazy" referrerpolicy="no-referrer" src="${esc(u)}" alt="">` : `<span class="avatar">${initial(w.channel)}</span>`; };
  const tc = state.thumbs ? thumbCache() : {};
  const pic = (w: Watch) => state.thumbs && w.videoId && thumbUrl(w.videoId) ? `<img class="thumb" data-rthumb="${esc(w.videoId)}" loading="lazy" referrerpolicy="no-referrer" src="${esc(tc[w.videoId] || thumbUrl(w.videoId))}" alt="">` : face(w);
  if (state.thumbs) setTimeout(() => void fillRecentThumbs(recent.map((w) => w.videoId).filter((id) => id && thumbUrl(id))), 300);
  const rows = recent.map((w) => `<li class="row">${pic(w)}<div class="grow"><div class="t">${isTwitchId(w.videoId) ? `<a href="${esc(watchUrl(w))}" target="_blank" rel="noreferrer noopener">` : `<a href="#" data-yt="${esc(`/${w.kind === 'short' ? 'shorts/' : 'watch?v='}${w.videoId}`)}">`}${esc(w.title)}</a></div><div class="s">${w.channelId && /^UC[\w-]{20,24}$/.test(w.channelId) ? `<a href="#" data-yt="/channel/${esc(w.channelId)}">${esc(w.channel)}</a>` : esc(w.channel)} · ${humanDateTime(w.ts)}</div></div><div class="num">${formatDuration(w.ms)}</div></li>`).join('');
  return `${searchBar()}<h2>You</h2><div class="you-grid">${links}</div>${notesCard()}
  <h2>Today</h2><div class="card"><p><b>${today.length}</b> watches${ms ? ` · <b>${formatDuration(ms)}</b> measured` : ''}</p></div>
  <h2>Watched recently</h2>${rows ? `<div class="card"><ul class="list">${rows}</ul></div>` : '<p class="muted">Videos you watch in this app appear here, and tapping one opens it again.</p>'}${accountCard()}`;
}
// ---------- the app's own Home (step 2 of docs/native-plan.md): YouTube's Home feed as our own list ----------
// The YouTube view loads m.youtube.com behind this page; feed-collect.ts reads the cards from the data the page receives and the app hands them
// here (`TVNative.feed`). A tap opens the video in the YouTube view. Pictures follow the thumbnails switch, as everywhere else.
/**
 * One card of TurboViewer's own Home, built from the engine's tile hooks so every UI style draws it its own way (Expressive's shape morph and pop, Liquid Glass's
 * lift, Spotify's and YouTube Music's flat tiles): `.card.bt-tile` is the tile, `.bt-cover` the picture, `.bt-cap` / `.bt-cap-t` the caption. A Short gets a portrait cover.
 */
// ---------- a card's menu (round 20, owner: "videos don't have their ellipse button context menus to save to watch later, add to queue, etc.") ----------
const MORE_ICON = '<circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/>';
let cardMenu: HTMLElement | null = null, actSeq = 0;
const actWaiting = new Map<number, string>();
/** Watch later, Liked videos and other lists as TurboViewer's own screen under You (round 23, owner), instead of YouTube's page. */
let list: null | { id: string; title: string; cards: FeedCard[]; state: 'loading' | 'ok' | 'failed'; why: string; q?: string; page?: string; path?: string; more?: boolean } = null;
const LIST_NAMES: Record<string, string> = { WL: 'Watch later', LL: 'Liked videos' };
/** On a computer: the list on screen, or its next part, asked of YouTube by its own page underneath. */
function askList(a: 'list' | 'page' | 'more'): void {
  const l = list!, n = ++actSeq; actWaiting.set(n, (a === 'more' ? 'more:' : 'list:') + l.id);
  toHost({ tvAct: { a, id: l.id, n } });
  setTimeout(() => { if (!actWaiting.delete(n) || list !== l) return; if (l.state === 'loading') { l.state = 'failed'; l.why = 'no answer'; } rerenderYou(); }, 15_000);
}
function openList(id: string): boolean {
  if (!/^[\w-]{2,64}$/.test(id)) return false;
  const nat = appNative();
  if (!framed && !nat?.loadList) return false; // TurboViewer in its own tab: YouTube's page, as before
  if (!nat) { videoToCorner(); if (state.tab !== 'you') { listFrom = state.tab === 'home' ? 'home' : 'you'; state.tab = 'you'; } }
  list = { id, title: LIST_NAMES[id] ?? 'Playlist', cards: [], state: 'loading', why: '' };
  if (nat?.loadList) { list.page = 'playlist'; if (!nat.loadList(id)) return false; waitList(); }
  else {
    list.page = 'playlist'; askList('list');
  }
  jumpTop(); rerenderYou();
  return true;
}
/** (2026-12-15, owner: "make more pages native") search results as our own list: desktop asks YouTube's own search call, the app reads YouTube's hidden results page. */
function openSearch(q: string): boolean {
  const nat = appNative();
  if (!framed && !nat?.loadSearch) return false;
  list = { id: 'search', title: `Results for “${q}”`, cards: [], state: 'loading', why: '', q };
  if (nat?.loadSearch) { list.page = 'search'; if (!nat.loadSearch(q)) { list = null; return false; } waitList(); }
  else {
    const n = ++actSeq; actWaiting.set(n, 'list:search');
    toHost({ tvAct: { a: 'search', q, n } });
    setTimeout(() => { if (actWaiting.delete(n) && list?.id === 'search' && list.state === 'loading') { list.state = 'failed'; list.why = 'no answer'; rerenderYou(); } }, 15_000);
  }
  if (state.tab !== 'you') { listFrom = state.tab === 'home' ? 'home' : 'you'; state.tab = 'you'; }
  jumpTop(); render();
  return true;
}
function rerenderYou(): void { if (state.tab === 'you') render(); }
/** The app: a list YouTube never sent says so instead of loading for ever. */
let listFrom: Tab = 'you'; // the screen a list was opened from: Back returns there (a channel or a search opened on Home went to You)
function closeList(): void { list = null; state.tab = listFrom; listFrom = 'you'; render(); jumpTop(); }
/** The cards that belong in the list on screen; a channel's own videos carry its name. */
function ofList(c: FeedCard[]): FeedCard[] { const l = list!; return c.filter((x) => l.page === 'playlists' || x.kind !== 'playlist').map((x) => (l.page === 'channel' && !x.channel ? { ...x, channel: l.title } : x)); }
function waitList(): void { const l = list; setTimeout(() => { if (l && list === l && l.state === 'loading') { l.state = 'failed'; l.why = 'no answer'; rerenderYou(); } }, 20_000); }
/** The app (Android): YouTube's hidden page has the list now, or more of it */
(window as unknown as { __tvList?: (page?: string) => void }).__tvList = (page) => {
  if (page === 'history') {
    try { const c = cleanCards((JSON.parse(appNative()?.feed?.('history') || '{}') as { cards?: unknown }).cards); if (c) { ytHist = { state: 'ok', cards: c.filter((x) => x.kind !== 'playlist'), at: Date.now() }; if (state.tab === 'history') render(); } } catch { /* keep waiting */ }
    return;
  }
  const l = list; if (!l?.page || (page && page !== l.page)) return;
  try {
    const o = JSON.parse(appNative()?.feed?.(l.page) || '{}') as { cards?: unknown; more?: unknown }, c = cleanCards(o.cards);
    if (!c) return;
    l.cards = ofList(c);
    l.more = !!o.more; l.state = 'ok'; rerenderYou();
  } catch { /* keep waiting */ }
};
const OWN_PAGES: Record<string, string> = { subscriptions: 'Subscriptions', playlists: 'Playlists' };
const CHANNEL_PATH = /^\/(channel\/UC[\w-]{20,24}|@[^/?#]{1,120}|c\/[^/?#]{1,120}|user\/[^/?#]{1,80})/;
/**
 * Any YouTube path a link in this page points at (24 Dec). In the app YouTube's own pages are never shown (owner: the page "isn't actually functional as a
 * fallback"): a video or a Short opens on its screen, a channel, results, a playlist or the subscriptions as our own list, and anything else in the phone's
 * browser. On a computer a video, a channel and the rest are youtube.com's own navigation, as before.
 */
function openPath(path: string, title = ''): void {
  const nat = appNative();
  if (!path.startsWith('/')) return;
  const pl = /^\/playlist\?(?:.*&)?list=([\w-]{2,64})/.exec(path)?.[1];
  if (pl && openList(pl)) { if (nat) showYou(); if (title && list && !LIST_NAMES[pl]) { list.title = title; render(); } return; }
  if (!nat?.openYoutube) {
    const ch = CHANNEL_PATH.exec(path)?.[0], own = /^\/feed\/(subscriptions|playlists)\b/.exec(path)?.[1];
    if (!framed || !(ch || own)) { openYoutube(path); return; }
    videoToCorner(); // first: it puts Home round the corner player
    if (state.tab !== 'you') { listFrom = state.tab === 'home' ? 'home' : 'you'; state.tab = 'you'; }
    list = { id: ch ?? '/feed/' + own, title: title || (own ? OWN_PAGES[own]! : channelName(ch!)), cards: [], state: 'loading', why: '', page: ch ? 'channel' : own, path };
    askList('page'); jumpTop(); render(); return;
  }
  if (/^\/(watch\?|shorts(\/|$)|$)/.test(path)) { nat.openYoutube(path); return; }
  const q = /^\/results\?(?:.*&)?search_query=([^&]+)/.exec(path)?.[1];
  if (q) { let text = q; try { text = decodeURIComponent(q.replace(/\+/g, ' ')); } catch { /* as it is */ } if (openSearch(text)) return; }
  const ch = CHANNEL_PATH.exec(path)?.[0], own = /^\/feed\/(subscriptions|playlists)\b/.exec(path)?.[1];
  if (/^\/feed\/history\b/.test(path)) { (window as unknown as { __tvTab?: (t: string) => void }).__tvTab?.('history'); return; }
  if ((ch && nat.loadChannel?.(ch)) || (own && nat.loadOwn?.(own))) {
    list = { id: ch ?? own!, title: title || (own ? OWN_PAGES[own]! : channelName(ch!)), cards: [], state: 'loading', why: '', page: ch ? 'channel' : own, path };
    waitList(); showYou(); return;
  }
  nat.openInBrowser?.(path);
}
/** A channel's name from its address: one we know from Home, a list or the history, or the @name itself (its videos carry no name, or a collaborator's). */
function channelName(path: string): string {
  const id = /^\/channel\/([\w-]+)/.exec(path)?.[1];
  if (!id) { try { return decodeURIComponent(path.replace(/^\/(c\/|user\/)?/, '')); } catch { return 'Channel'; } }
  return state.feed?.cards.find((c) => c.channelId === id && c.channel)?.channel ?? state.all.find((w) => w.channelId === id && w.channel)?.channel ?? 'Channel';
}
function showYou(): void { if (state.tab === 'home') listFrom = 'home'; else if (state.tab !== 'you') listFrom = 'you'; state.tab = 'you'; state.notice = null; jumpTop(); render(); popIn(); }
function listView(): string {
  const l = list!;
  const back = `<button type="button" class="btn btn-ghost" data-list-back>‹ ${listFrom === 'home' ? 'Home' : 'You'}</button>`;
  const body = l.state === 'loading' ? '<div class="card feed-wait"><p>Loading…</p></div>'
    : l.state === 'failed' ? `<div class="card"><p>${l.why === 'not signed in' ? 'Sign in to YouTube to see this list.' : l.q ? 'YouTube did not send results.' : appNative() ? 'YouTube did not send this list. You may need to sign in (Settings › General).' : 'YouTube did not send this list.'}</p><p><button type="button" class="btn" data-yt="${esc(l.q ? `/results?search_query=${encodeURIComponent(l.q)}` : l.path ?? `/playlist?list=${l.id}`)}" data-list-yt>${appNative() ? 'Open it in the browser' : 'Open it on YouTube'}</button></p></div>`
    : l.cards.length ? cardsWithShortsRow(l.cards) + (l.more && l.page ? '<p class="feed-more"><button class="btn" data-list-more>Load more</button></p>' : '') : '<p class="muted">Nothing here yet.</p>';
  return `${back}<h2>${esc(l.title)}</h2>${body}`;
}
/** Subscribe on the video page: the answer comes back to its button. */
const subbing = new Map<number, (ok: boolean) => void>();
(window as unknown as { __tvSubscribe?: (id: string, on: boolean, done: (ok: boolean) => void) => void }).__tvSubscribe = (id, on, done) => {
  if (!canAct) { done(false); return; }
  const n = ++actSeq; actWaiting.set(n, 'sub'); subbing.set(n, done);
  toHost({ tvAct: { a: 'sub', id, on, n } });
  setTimeout(() => { if (actWaiting.delete(n)) { subbing.delete(n); done(false); toast('YouTube did not answer. Try again in a moment.'); } }, 12_000);
};
function closeCardMenu(): void { cardMenu?.remove(); cardMenu = null; }
function toast(text: string): void {
  let t = document.getElementById('tvToast');
  if (!t) { t = document.createElement('div'); t.id = 'tvToast'; t.className = 'card tv-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = text; t.classList.remove('tv-toast-in'); void t.offsetWidth; t.classList.add('tv-toast-in');
  clearTimeout(Number(t.dataset.timer)); t.dataset.timer = String(window.setTimeout(() => t!.classList.remove('tv-toast-in'), 3200));
}
function openCardMenu(btn: HTMLElement, at?: { x: number; y: number }): void {
  const id = btn.dataset.more ?? '', kind = btn.dataset.mk ?? 'video';
  if (cardMenu?.dataset.for === id && !at) { closeCardMenu(); return; }
  closeCardMenu();
  const card = state.feed?.cards.find((c) => c.id === id);
  // round 23 (owner): "Not interested" dislikes a video and uses YouTube's own Not interested for a Short; "Don't recommend channel" when YouTube offers it
  const extra: [string, string][] = [...(kind === 'short' ? (card?.ni ? [['ni', 'Not interested'] as [string, string]] : []) : [['ni', 'Not interested'] as [string, string]]), ...(card?.nc ? [['nc', 'Don’t recommend channel'] as [string, string]] : [])];
  const items: [string, string][] = [...extra, ['wl', 'Save to Watch later'], ...(kind !== 'short' && framed ? [['queue', 'Add to queue'] as [string, string]] : []), ['copy', 'Copy link'], ...(nativeApp() ? [] : [['tab', 'Open in a new tab'] as [string, string]])];
  const m = document.createElement('div');
  m.className = 'card bt-popover feed-menu'; m.setAttribute('role', 'menu'); m.dataset.for = id;
  m.innerHTML = items.map(([a, t]) => `<button type="button" class="btn btn-ghost" role="menuitem" data-mi="${a}" data-id="${esc(id)}" data-mk="${esc(kind)}">${esc(t)}</button>`).join('');
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(innerWidth - mw - 8, r.right - mw)) + 'px';
  m.style.top = (r.bottom + mh + 8 > innerHeight ? Math.max(8, r.top - mh - 4) : r.bottom + 4) + 'px';
  if (at) { m.style.left = Math.max(8, Math.min(innerWidth - mw - 8, at.x)) + 'px'; m.style.top = (at.y + mh + 8 > innerHeight ? Math.max(8, at.y - mh) : at.y) + 'px'; }
  cardMenu = m;
  m.querySelector<HTMLElement>('button')?.focus();
}
function cardAction(a: string, id: string, kind: string): void {
  closeCardMenu();
  if (!/^[\w-]{6,20}$/.test(id)) return;
  const path = kind === 'short' ? `/shorts/${id}` : `/watch?v=${id}`, url = `https://www.youtube.com${path}`;
  if (a === 'ni' || a === 'nc') {
    if (!canAct) { toast('This works when TurboViewer is open on youtube.com.'); return; }
    const card = state.feed?.cards.find((c) => c.id === id);
    const token = a === 'nc' ? card?.nc : kind === 'short' ? card?.ni : '';
    const n = ++actSeq; actWaiting.set(n, a);
    toHost({ tvAct: token ? { a: 'fb', token, n } : { a: 'dislike', id, n } });
    // the card leaves Home at once (YouTube's own menu does the same)
    if (state.feed) { const ch = card?.channelId; state.feed.cards = state.feed.cards.filter((c) => c.id !== id && !(a === 'nc' && ch && c.channelId === ch)); const v = document.getElementById('view'); if (v && state.tab === 'home') drawHome(v); }
    setTimeout(() => { if (actWaiting.delete(n)) toast('YouTube did not answer. Try again in a moment.'); }, 12_000);
    return;
  }
  if (a === 'wl') {
    if (!canAct) { toast('Saving to Watch later works when TurboViewer is open on youtube.com.'); return; }
    const n = ++actSeq; actWaiting.set(n, id);
    toHost({ tvAct: { a: 'wl', id, n } });
    toast('Saving to Watch later…');
    setTimeout(() => { if (actWaiting.delete(n)) toast('Watch later did not answer. Try again in a moment.'); }, 12_000);
  } else if (a === 'queue') {
    if (!framed) { toast('The queue works when TurboViewer is open on youtube.com.'); return; }
    toHost({ tvQueue: path });
  } else if (a === 'copy') {
    void navigator.clipboard.writeText(url).then(() => toast('Link copied'), () => toast('The browser did not allow copying here.'));
  } else if (a === 'tab') window.open(url, '_blank', 'noopener');
}
/** The right mouse button on a card opens the same menu as its ⋮, where the pointer is; with Shift held the browser's own comes. */
document.addEventListener('contextmenu', (e) => { const b = (e.target as HTMLElement | null)?.closest?.('.feed-card')?.querySelector<HTMLElement>('[data-more]'); if (!b || e.shiftKey || nativeApp()) return; e.preventDefault(); openCardMenu(b, { x: e.clientX, y: e.clientY }); });
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.target as HTMLElement)?.id === 'twChatIn') { e.preventDefault(); startChat(); return; } if (e.key === 'Escape' && cardMenu) closeCardMenu(); else if ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement)?.matches?.('.note-link')) { e.preventDefault(); (e.target as HTMLElement).click(); } else if (e.key === 'Escape' && acctMenu) closeAcctMenu(); else if ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement)?.matches?.('[data-more]')) { e.preventDefault(); e.stopPropagation(); openCardMenu(e.target as HTMLElement); } }, true);
addEventListener('scroll', () => closeCardMenu(), true);
// (2026-12-15, owner: the feedback toolbar sat behind the video) the toolbar plugin draws in this page, which is under TurboViewer's watch and Shorts
// screens on youtube.com; the parent is told where its bar, notes and pins are, and lays this frame over everything clipped to just those boxes
if (framed && !hosted) { // the iframe form only: hosted, the toolbar is on this page itself and above everything
  let lastLift = '';
  setInterval(() => {
    const els = [...document.querySelectorAll<HTMLElement>('.fb-bar, .fb-note, .fb-pin, .fb-toast')];
    const rs = els.map((x) => x.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    if (els.length && !rs.length) return; // this frame is not laid out (YouTube's own page is showing): keep the last boxes
    const path = rs.slice(0, 40).map((r) => `M${Math.round(r.left) - 2} ${Math.round(r.top) - 2}h${Math.round(r.width) + 4}v${Math.round(r.height) + 4}h${-Math.round(r.width) - 4}z`).join('');
    if (path !== lastLift) { lastLift = path; toHost({ tvLift: path }); }
  }, 400);
}
// (2026-12-15, owner: "The toolbar 2.2.0 doesnt draw on top of everything on mobile") in the app this page is hidden or under the YouTube and
// Twitch views on the video, Shorts and Twitch screens. The page tells the app where the toolbar plugin's boxes are; while they exist and another
// screen shows, the app keeps this view above everything, see-through, and asks for only the toolbar to be drawn (`__tvLift`, html.tv-lifted).
// Touches outside the boxes go to the views below, so only boxes that take touches are sent.
if (!inExtension()) {
  const native = (globalThis as unknown as { TVNative?: { lift?: (json: string) => void } }).TVNative;
  const isTool = (el: Element) => /(^|\s)t?fb-/.test(typeof el.className === 'string' ? el.className : '');
  let lastBoxes = '';
  const style = document.createElement('style');
  style.textContent = 'html.tv-lifted,html.tv-lifted body{background:transparent!important;background-image:none!important}'
    + 'html.tv-lifted body::before,html.tv-lifted body::after{display:none!important}'
    + 'html.tv-lifted body *{visibility:hidden!important}'
    + 'html.tv-lifted [class*="fb-"],html.tv-lifted [class*="fb-"] *{visibility:visible!important}';
  document.head.appendChild(style);
  (window as unknown as { __tvLift?: (on: boolean) => void }).__tvLift = (on) => document.documentElement.classList.toggle('tv-lifted', !!on);
  if (native?.lift) setInterval(() => {
    const fixed = new Set<HTMLElement>();
    for (const el of document.querySelectorAll<HTMLElement>('[class*="fb-"]')) {
      if (!isTool(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.position === 'fixed' && cs.pointerEvents !== 'none' && cs.display !== 'none') fixed.add(el);
    }
    const boxes: number[][] = [];
    for (const el of fixed) {
      let up = el.parentElement, inner = false;
      while (up && !inner) { inner = fixed.has(up); up = up.parentElement; }
      if (inner) continue; // inside a toolbar box already counted
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) boxes.push([Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]);
    }
    const json = JSON.stringify(boxes.slice(0, 40));
    if (json !== lastBoxes) { lastBoxes = json; native.lift!(json); }
  }, 400);
}
// (2026-12-16, the phone rebuild) the player and Shorts screens live in this page in the app (app-android.ts): the app shows YouTube's video under them
if (!inExtension() && !embed) { const s = document.createElement('script'); s.src = 'app-android.js'; document.head.appendChild(s); }
onHost((data) => {
  const d = data as { tvActDone?: { n?: number; ok?: boolean; why?: string }; tvQueued?: number } | null;
  const was = d?.tvActDone ? actWaiting.get(Number(d.tvActDone.n)) : undefined;
  if (d?.tvActDone && was?.startsWith('more:') && actWaiting.delete(Number(d.tvActDone.n))) {
    const r = d.tvActDone as { ok?: boolean; cards?: unknown; more?: unknown };
    if (list && 'more:' + list.id === was) {
      const l = list, have = new Set(l.cards.map((c) => c.kind + c.id)), c = r.ok ? ofList(cleanCards(r.cards) ?? []).filter((x) => !have.has(x.kind + x.id)) : [];
      l.cards = [...l.cards, ...c]; l.more = r.ok === true && r.more === true; rerenderYou();
    }
    return;
  }
  if (d?.tvActDone && was?.startsWith('list:') && actWaiting.delete(Number(d.tvActDone.n))) {
    const r = d.tvActDone as { ok?: boolean; why?: string; cards?: unknown; title?: unknown; more?: unknown };
    if (list && 'list:' + list.id === was) {
      const c = r.ok ? cleanCards(r.cards) : null;
      if (c) { if (typeof r.title === 'string' && r.title && !LIST_NAMES[list.id]) list.title = r.title.slice(0, 120); list.cards = ofList(c); list.more = r.more === true; list.state = 'ok'; }
      else { list.state = 'failed'; list.why = String(r.why ?? ''); }
      rerenderYou();
    }
    return;
  }
  if (d?.tvActDone && was === 'notes' && actWaiting.delete(Number(d.tvActDone.n))) {
    const r = d.tvActDone as { ok?: boolean; why?: string; notes?: unknown };
    const why = String(r.why ?? '');
    if (r.ok) notes = { state: 'ok', items: (Array.isArray(r.notes) ? r.notes : []).filter((x): x is Note => !!x && typeof (x as Note).text === 'string').map((x) => ({ text: String(x.text).slice(0, 300), when: String(x.when ?? '').slice(0, 40), path: /^\/[\w?=&@/%.-]*$/.test(String(x.path ?? '')) ? String(x.path) : '', thumb: /^https:\/\/i\d?\.ytimg\.com\//.test(String(x.thumb ?? '')) ? String(x.thumb) : '', avatar: /^https:\/\/yt3\.(ggpht|googleusercontent)\.com\//.test(String(x.avatar ?? '')) ? String(x.avatar) : '', read: !!x.read, ...(typeof x.hide === 'string' && /^[A-Za-z0-9_\-=%+/]{20,4000}$/.test(x.hide) ? { hide: x.hide } : {}),...(typeof x.hideRec === 'string' && /^[A-Za-z0-9_\-=%+/]{20,4000}$/.test(x.hideRec) ? { hideRec: x.hideRec } : {}), ...(typeof x.rd === 'string' && /^[A-Za-z0-9_\-=%+/]{20,4000}$/.test(x.rd) ? { rd: x.rd } : {}) })), at: Date.now(), why: '' };
    else notes = { state: why === 'not signed in' ? 'signin' : 'failed', items: [], at: Date.now(), why };
    fillAcctMenu(); rerenderYou(); return;
  }
  if (d?.tvActDone && was === 'yhist' && actWaiting.delete(Number(d.tvActDone.n))) {
    const r = d.tvActDone as { ok?: boolean; why?: string; cards?: unknown };
    const cards = r.ok ? cleanCards(r.cards) : null;
    ytHist = cards ? { state: 'ok', cards, at: Date.now() } : { ...ytHist, state: String(r.why ?? '') === 'not signed in' ? 'signin' : 'failed' };
    if (state.tab === 'history') render(); return;
  }
  if (d?.tvActDone && was === 'noteact' && actWaiting.delete(Number(d.tvActDone.n))) { if (!d.tvActDone.ok) toast('YouTube did not take that change. Refreshing the list.'); if (![...actWaiting.values()].includes('noteact')) setTimeout(() => { loadNotes(true); fillAcctMenu(); }, d.tvActDone.ok ? 1500 : 0); return; } // the list again from YouTube, so the dots are what YouTube has
  if (d?.tvActDone && was === 'sub' && actWaiting.delete(Number(d.tvActDone.n))) {
    const n = Number(d.tvActDone.n), why = String(d.tvActDone.why ?? ''); subbing.get(n)?.(!!d.tvActDone.ok); subbing.delete(n);
    if (!d.tvActDone.ok) toast(why === 'not signed in' ? 'Sign in to YouTube to subscribe.' : `YouTube did not take it (${why || 'no reason given'}).`);
    return;
  }
  if (d?.tvActDone && (was === 'ni' || was === 'nc') && actWaiting.delete(Number(d.tvActDone.n))) {
    const why = String(d.tvActDone.why ?? '');
    toast(d.tvActDone.ok ? (was === 'nc' ? 'YouTube won’t recommend this channel' : 'Got it, YouTube will show fewer like this') : why === 'not signed in' ? 'Sign in to YouTube for this.' : `YouTube did not take it (${why || 'no reason given'}).`);
  } else if (d?.tvActDone && actWaiting.delete(Number(d.tvActDone.n))) {
    const why = String(d.tvActDone.why ?? '');
    toast(d.tvActDone.ok ? 'Saved to Watch later' : why === 'not signed in' ? 'Sign in to YouTube to use Watch later.' : `YouTube did not save it (${why || 'no reason given'}).`);
  } else if (typeof d?.tvQueued === 'number') toast(`Added to queue (${d.tvQueued} waiting). It plays when the current video ends.`);
  else if (typeof (d as { tvHome?: unknown } | null)?.tvHome === 'string') { const j = (d as { tvHome: string }).tvHome; if (homeAnswer) homeAnswer(j); else if (j) homeFromPage(j); }
});
function feedCardHtml(c: FeedCard, cls = ''): string {
  // a Short with no picture in the data: YouTube's own vertical frame of it (same image host as every other thumbnail)
  const src = c.thumb || (c.kind === 'video' || c.kind === 'live' ? thumbUrl(c.id) : c.kind === 'short' ? `https://i.ytimg.com/vi/${encodeURIComponent(c.id)}/oardefault.jpg` : '');
  const pic = state.thumbs && src ? `<img class="feed-pic" loading="lazy" referrerpolicy="no-referrer" src="${esc(src)}" alt="">` : `<span class="feed-pic feed-nopic">${initial(c.channel || c.title)}</span>`;
  const badge = c.kind === 'live' ? '<span class="chip feed-len">live</span>' : c.kind === 'playlist' ? '<span class="chip feed-len">playlist</span>' : c.length ? `<span class="chip feed-len">${esc(c.length)}</span>` : '';
  const views = c.views ? `\u25B6\uFE0E\u00A0${shortViews(c.views)}` : ''; // play symbol and the short number (owner, round 14)
  // (16 Dec, owner note 11) the channel's name and picture are a link of their own inside the card: hover turns the name white and grows the picture
  // (either one lights both), a click goes to the channel. Needs the channel id from YouTube's data; without it they stay plain text.
  const chPath = c.kind !== 'short' && /^UC[\w-]{20,24}$/.test(c.channelId) ? `/channel/${c.channelId}` : '';
  const chAttr = chPath ? ` data-yt="${esc(chPath)}" data-ch="${esc(c.channelId)}" title="${esc(c.channel || 'Channel')}"` : '';
  const chName = c.kind === 'short' || !c.channel ? '' : chPath ? `<span class="feed-ch"${chAttr}>${esc(c.channel)}</span>` : esc(c.channel);
  // a line for the channel and one for the figures: in one line the figures were cut off
  const sub = [chName, (c.kind === 'short' ? [views] : [views, c.age]).filter(Boolean).map(esc).join(' · ')].filter(Boolean).map((x) => `<span class="feed-l">${x}</span>`).join('');
  return `<button class="card bt-tile feed-card${c.kind === 'short' ? ' feed-short' : ''}${cls}" data-yt="${esc(cardPath(c))}" data-key="${esc(c.id)}"><span class="bt-cover feed-cover">${pic}${badge}</span><span class="bt-cap feed-cap">${c.kind !== 'short' && state.channelPics && c.avatar ? `<img class="feed-av${chPath ? ' feed-ch-pic' : ''}" loading="lazy" referrerpolicy="no-referrer" src="${esc(c.avatar)}" alt=""${chAttr}>` : ''}<span class="feed-text"><span class="bt-cap-t feed-t">${esc(c.title || (c.kind === 'short' ? 'Short' : 'Untitled'))}</span>${sub ? `<span class="feed-s muted">${sub}</span>` : ''}</span>${(!nativeApp() || canAct) && (c.kind === 'video' || c.kind === 'short' || c.kind === 'live') ? `<span class="feed-more" role="button" tabindex="0" aria-label="More actions" title="More actions" data-more="${esc(c.id)}" data-mk="${esc(c.kind)}">${icon(MORE_ICON)}</span>` : ''}</span></button>`;
}
/** How many cards fit in one row of the Home grid (the grid's own rule: columns of at least 260 px with 14 px gaps). */
function feedColumns(): number {
  // Round 14 cause of "4 videos and 2 empty cells": this used #view's clientWidth, which counts main's 20 px side padding, so it said 4 columns where
  // the grid drew 3. Now the columns are read from a grid the browser has laid out, and only fall back to the content width (padding taken off).
  const g = document.querySelector<HTMLElement>('.feed-grid:not(:empty)');
  const drawn = g ? getComputedStyle(g).gridTemplateColumns.split(' ').filter((s) => s && s !== 'none').length : 0;
  if (drawn > 0) return drawn;
  const v = document.getElementById('view'), cs = v ? getComputedStyle(v) : null;
  const w = v ? v.clientWidth - parseFloat(cs!.paddingLeft) - parseFloat(cs!.paddingRight) : window.innerWidth;
  return Math.max(1, Math.floor((w + 14) / (260 + 14)));
}
/** "1,234,567 views" / "1.2M views" / "12K" → "1.2M": YouTube's short form of a view count. */
function shortViews(s: string): string {
  const m = /([\d][\d.,\s]*)\s*([KMB])?/i.exec(s);
  if (!m) return s;
  if (m[2]) return `${m[1].trim()}${m[2].toUpperCase()}`;
  const n = Number(m[1].replace(/[^\d]/g, ''));
  return Number.isFinite(n) ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n) : s;
}
/** A real default name for this device: "Linux on Brave". Browsers do not tell a page the computer's own name. */
function defaultDevice(distro = '', named = ''): string {
  const n = navigator as Navigator & { brave?: unknown; userAgentData?: { platform?: string; brands?: { brand: string }[] } };
  const ua = navigator.userAgent;
  const os = n.userAgentData?.platform || (/Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'This device');
  const brands = (n.userAgentData?.brands ?? []).map((b) => b.brand).filter((b) => !/Not.?A.?Brand|Chromium/i.test(b));
  // the helper names the browser that started it (round 23: Helium tells pages it is Google Chrome)
  const browser = /^[A-Z][A-Za-z]{2,15}$/.test(named) ? named : n.brave ? 'Brave' : /Helium/i.test(ua) || brands.some((b) => /Helium/i.test(b)) ? 'Helium' : /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Vivaldi/.test(ua) ? 'Vivaldi' : /Firefox\//.test(ua) ? 'Firefox' : brands[0] || (/Chrome\//.test(ua) ? 'Chrome' : 'a browser');
  return `${os === 'Linux' && distro ? distro : os} on ${browser}`.slice(0, 40);
}
/** The three lists of the Home page: full rows of videos above the Shorts row (never one card alone on a row), the Shorts, then the rest. */
function feedLists(cards: FeedCard[]): { top: FeedCard[]; shorts: FeedCard[]; rest: FeedCard[] } {
  const shorts = cards.filter((c) => c.kind === 'short'), videos = cards.filter((c) => c.kind !== 'short');
  // the first group is two full rows (6 at 3 to a row, owner round 14); the rest only full rows, the leftovers wait for the next load
  const cols = feedColumns(), n = cols === 1 ? 2 : cols * 2;
  const rest = videos.slice(n), full = rest.length - (rest.length % cols);
  return { top: videos.slice(0, n), shorts, rest: full > 0 ? rest.slice(0, full) : rest };
}
/** The search field at the top of Home and You (owner, round 13). Results are still YouTube's own results page for now (our own list is a next step). */
const BELL_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/></svg>';
const ACCT_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3"/><path d="M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662"/></svg>';
const bellCount = (): string => { const n = notes.items.filter((x) => !x.read).length; return `<span class="tv-bell-n"${n ? '' : ' hidden'}>${n > 9 ? '9+' : n}</span>`; };
/** On a computer the search field and the bell are always there, over every screen (#deskBar). */
const searchBar = () => (inExtension() ? '' : searchForm());
const searchForm = () => `<form class="tv-search" role="search" id="tvSearch">${inExtension() ? '<span class="bt-glasspanel tv-glass" aria-hidden="true"></span>' : ''}<input type="search" name="q" enterkeyhint="search" autocomplete="off" placeholder="Search YouTube" aria-label="Search YouTube">${canAct ? `<button type="button" class="btn btn-ghost tv-acct" data-acct aria-haspopup="dialog" aria-expanded="false" aria-label="Notifications" title="Notifications">${BELL_ICON}${bellCount()}</button>` : canSignIn() ? `<button type="button" class="btn btn-ghost tv-acct" data-acct aria-haspopup="dialog" aria-expanded="false" aria-label="Accounts" title="Accounts">${ACCT_ICON}</button>` : ''}</form>`;
// no page header: like TurboMusic, Home starts with the cards (and the search field) (tapping Home in the dock again loads new suggestions)
const feedWaiting = () => `<div class="card tk-swap feed-wait"><p>Loading YouTube’s suggestions…</p>${inExtension() ? '' : '<p class="muted">If nothing appears, tap Home again.</p>'}</div>`;
/** Fill one list in place: when the old cards are the start of the new list (Load more), only the new ones are added, with the engine's arrive motion, so the cards already
 *  on screen are not rebuilt (that would replay the style's entrance and jump the scroll). Anything else (a refresh, the thumbnails switch) replaces the list with a swap. */
function fillFeedList(el: HTMLElement, cards: FeedCard[], first: boolean): void {
  const old = [...el.children].map((n) => (n as HTMLElement).dataset.key ?? ''), keys = cards.map((c) => c.id);
  const sig = `${state.thumbs}${state.channelPics}`;
  if (el.dataset.sig === sig && old.length <= keys.length && old.every((k, i) => k === keys[i])) {
    if (old.length < keys.length) el.insertAdjacentHTML('beforeend', cards.slice(old.length).map((c) => feedCardHtml(c, ' tk-arrive')).join(''));
    return;
  }
  el.dataset.sig = sig;
  el.innerHTML = cards.map((c) => feedCardHtml(c)).join('');
  if (!first && cards.length) { el.classList.remove('tk-swap'); void el.offsetWidth; el.classList.add('tk-swap'); }
}
/** Draw TurboViewer's own Home into the page, patching what is already there instead of rebuilding it. */
function drawHome(view: HTMLElement): void {
  const f = state.feed;
  const first = view.dataset.page !== 'home' || !view.querySelector('#feedBody'); // (16 Dec) another screen drew over Home without saying so: Home never came back after Plugins
  if (first) { view.dataset.page = 'home'; view.innerHTML = `${searchBar()}<div id="feedBody"></div>`; }
  const body = $('feedBody');
  if (!f || !f.cards.length) {
    const html = inExtension() ? feedStateHtml() : feedWaiting();
    if (body.dataset.state !== 'wait' || body.dataset.html !== html) { body.dataset.state = 'wait'; body.dataset.html = html; body.innerHTML = html; }
    return;
  }
  if (body.dataset.state !== 'list') {
    body.dataset.state = 'list';
    body.innerHTML = '<div class="feed-grid" id="feedTop"></div><h2 id="feedShortsTitle" hidden>Shorts</h2><div class="feed-shorts-wrap" id="feedShortsWrap" hidden><button class="btn shorts-nav prev" id="shortsPrev" aria-label="Back" hidden>‹</button><div class="feed-shorts" id="feedShorts"></div><button class="btn shorts-nav next" id="shortsNext" aria-label="More Shorts">›</button></div><div class="feed-grid" id="feedRest"></div><p class="feed-more" id="feedMoreRow" hidden><button class="btn" id="feedMore">Load more</button></p>';
  }
  const l = feedLists(f.cards);
  fillFeedList($('feedTop'), l.top, first);
  fillFeedList($('feedShorts'), l.shorts, first);
  fillFeedList($('feedRest'), l.rest, first);
  $('feedShortsTitle').hidden = !l.shorts.length;
  $('feedShortsWrap').hidden = !l.shorts.length;
  syncShortsArrows();
  const canMore = f.more || upNextLeft(); // (17 Dec, owner: Home never loaded more while a video played) the Up next list counts as more too
  $('feedMoreRow').hidden = !canMore;
  const more = document.getElementById('feedMore') as HTMLButtonElement | null;
  if (more && canMore && more.dataset.busy !== String(f.cards.length)) { more.textContent = 'Load more'; more.disabled = false; }
  // more suggestions load by themselves as the end of the list comes near (the button stays as a fallback)
  if (more && feedObserver) { feedObserver.disconnect(); feedObserver.observe(more); }
}
/** The Shorts rows (Home, search results, lists) have arrows instead of a scrollbar: back shows once the row has moved, forward until its end. */
function syncShortsArrows(): void {
  document.querySelectorAll<HTMLElement>('.feed-shorts-wrap').forEach((w) => {
    const r = w.querySelector<HTMLElement>('.feed-shorts'); if (!r) return;
    const p = w.querySelector<HTMLElement>('.shorts-nav.prev'), n = w.querySelector<HTMLElement>('.shorts-nav.next');
    if (p) p.hidden = r.scrollLeft < 8; if (n) n.hidden = r.scrollLeft + r.clientWidth >= r.scrollWidth - 8;
  });
}
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('.shorts-nav'); if (!b) return;
  const r = b.closest('.feed-shorts-wrap')?.querySelector<HTMLElement>('.feed-shorts'); if (!r) return;
  r.scrollBy({ left: (b.classList.contains('next') ? 1 : -1) * r.clientWidth * 0.9, behavior: 'smooth' });
});
document.addEventListener('scroll', (e) => { if ((e.target as HTMLElement)?.classList?.contains('feed-shorts')) syncShortsArrows(); }, true);
/** (16 Dec, owner) a list with Shorts in it (search results, playlists): the Shorts go in one carousel after the first two rows, like Home, so the video cards keep their shape */
function cardsWithShortsRow(cards: FeedCard[]): string {
  const shorts = cards.filter((c) => c.kind === 'short'), rest = cards.filter((c) => c.kind !== 'short');
  if (!shorts.length) return `<div class="feed-grid">${rest.map((c) => feedCardHtml(c)).join('')}</div>`;
  const cols = feedColumns(), rows = Math.min(2, Math.floor(rest.length / cols)), cut = rows ? rows * cols : rest.length; // whole rows, so nothing stands alone above the Shorts
  const row = `<h2>Shorts</h2><div class="feed-shorts-wrap"><button class="btn shorts-nav prev" aria-label="Back" hidden>‹</button><div class="feed-shorts">${shorts.map((c) => feedCardHtml(c)).join('')}</div><button class="btn shorts-nav next" aria-label="More Shorts">›</button></div>`;
  setTimeout(syncShortsArrows, 50);
  return `<div class="feed-grid">${rest.slice(0, cut).map((c) => feedCardHtml(c)).join('')}</div>${row}<div class="feed-grid">${rest.slice(cut).map((c) => feedCardHtml(c)).join('')}</div>`;
}
window.addEventListener('resize', syncShortsArrows);
const feedObserver = typeof IntersectionObserver === 'function' ? new IntersectionObserver((es) => {
  const b = document.getElementById('feedMore') as HTMLButtonElement | null;
  if (b && !b.disabled && !(b.parentElement as HTMLElement).hidden && es.some((e) => e.isIntersecting)) b.click();
}, { rootMargin: '900px 0px' }) : null;
let feedCols = 0;
window.addEventListener('resize', () => {
  if (state.tab !== 'home' || !state.feed) return;
  const c = feedColumns();
  if (c !== feedCols) { feedCols = c; render(); }
});
/** The list comes from YouTube's page: keep only well-formed cards, pictures only from YouTube's image hosts. */
function cleanCards(list: unknown): FeedCard[] | null {
  if (!Array.isArray(list)) return null;
  const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
  return (list as FeedCard[]).filter((c) => c && /^[A-Za-z0-9_-]{10,64}$/.test(c.id) && ['video', 'short', 'live', 'playlist'].includes(c.kind)).slice(0, 300).map((c): FeedCard => ({
    id: c.id, kind: c.kind, title: str(c.title, 200), channel: str(c.channel, 100), channelId: str(c.channelId, 40), length: str(c.length, 12), views: str(c.views, 40), age: str(c.age, 40),
    thumb: typeof c.thumb === 'string' && /^https:\/\/i\d?\.ytimg\.com\/[^"'\s]+$/.test(c.thumb) ? c.thumb : '', avatar: typeof c.avatar === 'string' && /^https:\/\/yt3\.(ggpht|googleusercontent)\.com\/[^"'\s]+$/.test(c.avatar) ? c.avatar : '', from: '',
    ...(typeof c.ni === 'string' && /^[A-Za-z0-9_\-=%+/]{20,2000}$/.test(c.ni) ? { ni: c.ni } : {}), ...(typeof c.nc === 'string' && /^[A-Za-z0-9_\-=%+/]{20,2000}$/.test(c.nc) ? { nc: c.nc } : {}),
  }));
}
/** (16 Dec, owner) While a video plays (the corner player, or a video under Home in the app), Home's next cards are the video's Up next list, so scrolling
 *  keeps going without reloading YouTube's Home under the video. Adds up to 12 cards not shown yet; false when there are none (then the usual load more runs). */
function upNextFresh(): FeedCard[] {
  if (!state.feed) return [];
  if (framed && !location.pathname.startsWith('/watch')) return []; // on youtube.com a video is playing only while the address is still the video's
  const up = cleanCards((window as unknown as { __tvUpNext?: () => unknown }).__tvUpNext?.() ?? []);
  if (!up?.length) return [];
  const have = new Set(state.feed.cards.map((c) => c.id));
  return up.filter((c) => !have.has(c.id) && c.kind !== 'playlist');
}
const upNextLeft = (): boolean => upNextFresh().length > 0;
function upNextMore(): boolean {
  if (!state.feed) return false;
  const add = upNextFresh().slice(0, 12);
  if (!add.length) return false;
  state.feed = { ...state.feed, cards: [...state.feed.cards, ...add.map((c) => ({ ...c, from: 'upnext' }))], more: true };
  dbg('home', 'upnext +' + add.length);
  render();
  return true;
}
async function loadFeed(): Promise<void> {
  if (inExtension()) return fetchHomeExt();
  const raw = appNative()?.feed?.('home');
  if (!raw) return;
  try {
    const o = JSON.parse(raw) as { cards?: FeedCard[]; more?: boolean; at?: number };
    const cards = cleanCards(o.cards);
    if (!cards) return;
    // (24 Dec) like on a computer: the list on screen stays, and only a Load more we asked for adds to it, at the end. During a video the more comes from the
    // app's background Home, whose list is another one: it used to replace what was on screen.
    if (!state.feed?.cards.length) { state.feed = { cards, more: !!o.more, at: Number(o.at) || 0 }; return; }
    if (Date.now() - homeMoreAt > 30_000) return;
    const have = new Set(state.feed.cards.map((c) => c.id)), add = cards.filter((c) => !have.has(c.id));
    if (add.length) { homeTries = 0; state.feed = { cards: [...state.feed.cards, ...add], more: !!o.more, at: Number(o.at) || 0 }; const b = document.getElementById('feedMore') as HTMLButtonElement | null; if (b) { b.textContent = 'Load more'; b.disabled = false; } }
    else if (o.more && homeTries++ < 3) appNative()?.feedMore?.(); // a part with nothing new: the next one
  } catch { /* keep the old list */ }
}

// ---------- the extension's Home: youtube.com's Home page, read by this page ----------
// The Android app loads YouTube in a view of its own and hands us the cards; the extension has no such view, so it asks youtube.com for its Home page
// the way a tab would (the browser adds the person's YouTube sign-in), reads the page data (ytInitialData) with JSON.parse and shows the cards.
// Nothing of the page runs here, and nothing is sent anywhere but that one request to YouTube, made when Home is opened.
const YT_ORIGIN = 'https://www.youtube.com/*';
type PermApi = { contains: (p: { origins: string[] }) => Promise<boolean>; request: (p: { origins: string[] }) => Promise<boolean> };
const perms = (): PermApi | undefined => { const g = globalThis as unknown as { browser?: { permissions?: PermApi }; chrome?: { permissions?: PermApi } }; return (g.browser ?? g.chrome)?.permissions; };
let feedFetching: Promise<void> | null = null;
/** Inside youtube.com (round 22): the suggestions of the signed-in YouTube page under this one, handed over by host.ts. '' = none seen yet. */
let homeAnswer: ((j: string) => void) | null = null, homeMoreAt = 0, homeTries = 0;
function homeFromPage(j: string, asked = false): boolean {
  try {
    const o = JSON.parse(j) as { cards?: FeedCard[]; more?: boolean };
    let cards = cleanCards(o.cards);
    if (!cards?.length) return false;
    // (17 Dec, owner: closing the corner player refreshed Home) YouTube's page moving to its Home sends a fresh list by itself: a list already on screen
    // stays, and only a Load more we asked for adds to it (the new cards go at the end, nothing on screen is replaced)
    if (state.feed?.cards.length && !asked) {
      if (Date.now() - homeMoreAt > 15_000) return false;
      const have = new Set(state.feed.cards.map((c) => c.id));
      cards = [...state.feed.cards, ...cards.filter((c) => !have.has(c.id))];
    }
    const grew = !!state.feed && cards.length > state.feed.cards.length;
    state.feed = { cards, more: !!o.more, at: Date.now() }; state.feedState = '';
    if (state.tab === 'home') render();
    if (grew) { const b = document.getElementById('feedMore') as HTMLButtonElement | null; if (b) { b.textContent = 'Load more'; b.disabled = false; } }
    return true;
  } catch { return false; }
}
function askPageHome(): Promise<boolean> {
  if (!framed) return Promise.resolve(false);
  return new Promise((done) => {
    const t = setTimeout(() => { homeAnswer = null; done(false); }, 2500);
    homeAnswer = (j) => { clearTimeout(t); homeAnswer = null; done(!!j && homeFromPage(j, true)); };
    toHost({ tvHomeAsk: 1 });
  });
}
async function fetchHomeExt(): Promise<void> {
  if (feedFetching) return feedFetching;
  if (state.feed?.cards.length) return; // (17 Dec, owner) a list on screen stays until Home is pressed again on Home (switching screens or closing the corner player must not reload it)
  feedFetching = (async () => {
    if (await askPageHome()) return; // youtube.com's own page under ours had them: no second request
    const p = perms();
    if (p && !(await p.contains({ origins: [YT_ORIGIN] }).catch(() => false))) { state.feedState = 'permission'; return; }
    state.feedState = 'loading'; if (state.tab === 'home') render();
    try {
      const res = await fetch('https://www.youtube.com/', { credentials: 'include', cache: 'no-store', redirect: 'follow' });
      if (!res.ok) throw new Error(`YouTube answered ${res.status}`);
      const data = initialDataFromHtml(await res.text());
      if (!data) throw new Error('The page had no data TurboViewer can read');
      const cards = cleanCards(parseFeed(data).cards) ?? [];
      state.feed = { cards, more: framed, at: Date.now() }; // inside youtube.com YouTube's page can ask for the rest
      state.feedState = cards.length ? '' : 'empty';
    } catch (err) { state.feedState = 'failed'; state.feedMsg = (err as Error).message; }
  })().finally(() => { feedFetching = null; if (state.tab === 'home') render(); });
  return feedFetching;
}
async function allowYoutube(): Promise<void> {
  const p = perms();
  const ok = p ? await p.request({ origins: [YT_ORIGIN] }).catch(() => false) : true;
  if (ok) { state.feedState = ''; await fetchHomeExt(); } else render();
}
/** The extension's states of Home before there is a list. */
function feedStateHtml(): string {
  const open = `<a class="btn" href="https://www.youtube.com/?tv=off" target="${framed ? '_top' : '_blank'}" rel="noopener">YouTube’s own Home</a>`;
  switch (state.feedState) {
    case 'permission': return `<div class="card tk-swap feed-wait"><p>Home shows YouTube’s suggestions here, in your theme.</p><p class="muted">TurboViewer reads youtube.com’s Home page for that, as a tab would, signed in as you are there. It runs nothing from the page and sends nothing anywhere else.</p><p class="form"><button class="btn btn-accent" id="feedAllow">Allow</button>${open}</p></div>`;
    case 'empty': return `<div class="card tk-swap feed-wait"><p>YouTube sent no suggestions.</p><p class="muted">YouTube shows none when you are signed out or your watch history is off. If you are signed in at youtube.com, the browser may be keeping its sign-in away from extensions (Brave does this with some Shields settings).</p><p class="form"><button class="btn" id="feedRetry">Try again</button>${open}</p></div>`;
    case 'failed': return `<div class="card tk-swap feed-wait"><p>YouTube’s Home could not be read.</p><p class="muted">${esc(state.feedMsg)}</p><p class="form"><button class="btn" id="feedRetry">Try again</button>${open}</p></div>`;
    default: return feedWaiting();
  }
}
/** A screen from the app shell (extension): its last in-page tab, Home's list, or YouTube's Shorts in a new tab. */
const videoUp = (): boolean => { const c = document.documentElement.classList; return c.contains('tv-desk-watch') && !c.contains('tv-desk-mini'); };
/** The search bar and the navigation stay on screen over the video page: using them sends the video to the corner. True when it did. */
function videoToCorner(): boolean {
  if (!videoUp()) return false;
  (window as unknown as { __tvDeskUi?: (k: string, m: unknown) => void }).__tvDeskUi?.('watch', { t: 'cmd', j: '{"a":"mini"}' });
  return true;
}
function goScreen(s: Screen): void {
  if (s === 'shorts') {
    // a Short from Home's list, so YouTube can move there in the background (a bare /shorts address loads a whole new page); youtube.com's page
    // returns to the Short last shown instead when there was one (host.ts)
    const sh = state.feed?.cards.find((c) => c.kind === 'short' && /^[\w-]{6,20}$/.test(c.id));
    openYoutube(framed && sh ? '/shorts/' + sh.id : '/shorts'); return;
  } // inside youtube.com: TurboViewer's Shorts screen in this tab (a new tab only when this page is on its own)
  const t: Tab = s === 'home' ? 'home' : s === 'you' ? 'you' : s === screenOf(state.tab) ? (s === 'settings' ? 'app' : 'overview') /* pressed where you are: its first page */ : lastTab[s] ?? (s === 'settings' ? 'app' : 'overview');
  if (t === state.tab && t === 'home') { state.feed = null; void fetchHomeExt(); jumpTop(true); return; } // Home again: fresh suggestions
  state.tab = t; state.notice = null;
  if (t === 'home') void loadFeed();
  render(); jumpTop(); $('view').focus({ preventScroll: true });
  popIn();
}
/** Every screen comes in the way the Shorts controls do (owner); on a computer too (round 19). */
function popIn(): void { const vw = document.getElementById('view'); if (vw) { vw.classList.remove('tv-enter'); void vw.offsetWidth; vw.classList.add('tv-enter'); } }

const dayKeyOf = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };

// ---------- tabs ----------
/** Charts show time when every watch is measured, and watches when some came from Takeout (it has no durations, so those years would look empty). */
const metricFor = (s: Stats): 'ms' | 'plays' => (state.metric !== 'auto' ? (state.metric === 'ms' && s.ms === 0 ? 'plays' : state.metric) : s.ms > 0 && s.estimatedPlays === 0 ? 'ms' : 'plays');
const metricToggle = (cur: 'ms' | 'plays', s: Stats) => (s.ms > 0 && s.estimatedPlays > 0 ? `<div class="form"><span class="muted">Show</span><button class="btn${cur === 'plays' ? ' btn-accent' : ''}" data-metric="plays">Watches</button><button class="btn${cur === 'ms' ? ' btn-accent' : ''}" data-metric="ms">Time (measured only) ★</button></div>` : '');

function overview(s: Stats, now: number): string {
  const range = filterRange(state.filter, now);
  const by = metricFor(s), ts = timeSeries(s, range, now, by);
  const k = s.kinds, total = s.plays;
  return `${nowWatching(now)}${tiles(s)}
  <h2>${by === 'ms' ? 'Time watched' : 'Watches'} over time</h2>${metricToggle(by, s)}<div class="card">${series(ts.points, by)}</div>
  <div class="two">
    <div><h2>Top channels</h2><div class="card">${topRows(s.topChannels, 'channels', 'plays', 5)}</div></div>
    <div><h2>Top videos</h2><div class="card">${topRows(s.topVideos, 'videos', 'plays', 5)}</div></div>
  </div>
  ${total ? `<h2>What you open</h2><div class="card">${split([{ label: 'Videos', value: k.video.plays, color: 'hsl(var(--accent))' }, { label: 'Shorts', value: k.short.plays, color: 'hsl(var(--warn))' }, { label: 'Live', value: k.live.plays, color: 'hsl(var(--good))' }, { label: 'Not checked yet', value: k.unchecked.plays, color: 'hsl(var(--muted-foreground))' }, { label: 'No longer there', value: k.gone.plays, color: 'hsl(var(--border))' }].filter((x) => x.value > 0))}</div>` : ''}
  ${s.onThisDay.length ? `<h2>On this day</h2><div class="card">${s.onThisDay.slice(0, 5).map((d) => `<div class="row"><span class="rank year">${d.year}</span><div class="grow"><div class="t">${d.plays} watches</div><div class="s">${esc(d.top ?? '')}</div></div></div>`).join('')}</div>` : ''}`;
}

function top(s: Stats): string {
  const { by } = state.top, kind = state.top.kind === 'categories' && !s.topCategories.length ? 'channels' : state.top.kind, rows = kind === 'channels' ? s.topChannels : kind === 'categories' ? s.topCategories : s.topVideos;
  const sel = (v: string, l: string, cur: string, attr: string) => `<button class="btn${v === cur ? ' btn-accent' : ''}" data-${attr}="${v}">${l}</button>`;
  return `<div class="form">${sel('channels', 'Channels', kind, 'kind')}${sel('videos', 'Videos', kind, 'kind')}${s.topCategories.length ? sel('categories', 'Twitch categories', kind, 'kind') : ''}<span class="muted">sorted by</span>${sel('plays', 'Watches', by, 'by')}${sel('ms', 'Time ★', by, 'by')}</div>
  ${by === 'ms' && s.ms === 0 ? '<div class="notice">Time needs measured watches (from the extension). Imported Takeout history only has when a video was opened, so this sorts by watches until the extension has recorded some.</div>' : ''}
  <div class="card">${topRows(rows, kind, by, 50)}</div>`;
}

function activity(s: Stats, now: number): string {
  const by = metricFor(s);
  const range = filterRange(state.filter, now), ts = timeSeries(s, range, now, by);
  const hours = by === 'ms' ? s.byHour : s.clock.reduce((a, r) => a.map((v, h) => v + r[h]), Array<number>(24).fill(0));
  return `<h2>Last year</h2><div class="card">${calendar(s.playsByDay, now)}</div>
  <h2>${by === 'ms' ? 'Time watched' : 'Watches'} over time</h2>${metricToggle(by, s)}<div class="card">${series(ts.points, by)}</div>
  <div class="two"><div><h2>By hour of day</h2><div class="card">${hourChart(hours, (v) => (by === 'ms' ? formatDuration(v) : `${v} watches`))}</div></div>
  <div><h2>By weekday</h2><div class="card">${weekdayChart(s.byWeekday)}</div></div></div>
  <h2>Weekday × hour</h2><div class="card">${clockChart(s.clock)}</div>
  <div class="two"><div><h2>Streaks</h2><div class="card">${s.streaks.length ? s.streaks.map((r) => `<div class="row"><span class="rank">${r.days}d</span><div class="grow"><div class="t">${r.from} → ${r.to}</div></div>${r.running ? '<span class="badge">running</span>' : ''}</div>`).join('') : '<p class="muted">No streaks yet.</p>'}</div></div>
  <div><h2>Sessions</h2><div class="card">${s.sessions.count ? `<div class="row"><div class="grow">Sessions</div><div class="num"><b>${s.sessions.count}</b></div></div><div class="row"><div class="grow">Longest</div><div class="num"><b>${formatDuration(s.sessions.longestMs)}</b></div></div><div class="row"><div class="grow">Average</div><div class="num"><b>${formatDuration(s.sessions.avgMs)}</b></div></div><p class="muted">A new session starts after 30 minutes with nothing playing.</p>` : '<p class="muted">Sessions need measured watches from the extension.</p>'}</div></div></div>
  ${s.devices.length > 1 || (s.devices[0] && s.devices[0].name !== 'Unknown') ? `<h2>Where you watch</h2><div class="card">${split(s.devices.map((d, i) => ({ label: d.name, value: d.plays, color: ['hsl(var(--accent))', 'hsl(var(--warn))', 'hsl(var(--good))', '#6aa9ff', '#b48cff'][i % 5] })))}</div>` : ''}`;
}

function insightsTab(now: number): string {
  const f = state.filter, list = computeInsights(applyForInsights(), filterRange(f, now), { minMs: 0, now }); // insights judge short watches themselves ("quick exits"), so the length filter does not apply
  if (!list.length) return '<div class="notice">Insights appear once there is enough history to say something honest. Keep watching, or import your Takeout history.</div>';
  return `<div class="insights">${list.map((i) => `<div class="card insight"><h3>${esc(i.title)}${i.needs === 'exact' ? '<span class="badge" title="Needs measured watches from the extension">measured</span>' : ''}</h3><div class="v">${esc(i.value)}</div><p>${esc(i.text)}</p></div>`).join('')}</div>`;
}
const applyForInsights = () => filterWatches(visible(), { ...state.filter, range: 'all', minMs: 0 });

/** (16 Dec, owner) the History tab is TurboViewer's history merged with YouTube's own, and recording here can be switched off */
let ytHist: { state: '' | 'loading' | 'ok' | 'failed' | 'signin'; cards: FeedCard[]; at: number } = { state: '', cards: [], at: 0 };
let recordOff = false;
function loadYtHistory(force = false): void {
  if ((!canAct && !appNative()?.loadOwn) || ytHist.state === 'loading' || (!force && ytHist.at && Date.now() - ytHist.at < 5 * 60_000)) return;
  ytHist = { ...ytHist, state: 'loading', at: Date.now() };
  if (!canAct) { appNative()!.loadOwn!('history'); setTimeout(() => { if (ytHist.state === 'loading') { ytHist = { ...ytHist, state: 'failed' }; if (state.tab === 'history') render(); } }, 20_000); return; }
  const n = ++actSeq; actWaiting.set(n, 'yhist');
  toHost({ tvAct: { a: 'yhist', n } });
  setTimeout(() => { if (actWaiting.delete(n)) { ytHist = { ...ytHist, state: 'failed' }; if (state.tab === 'history') render(); } }, 15_000);
}
function historyHead(): string {
  return `<div class="card hist-head"><label class="hist-sw"><input type="checkbox" role="switch" data-record-off ${recordOff ? '' : 'checked'}> <span>Record what I watch on this device</span></label>${recordOff ? '<span class="muted">Recording is off: nothing new is added here. YouTube still keeps its own history.</span>' : ''}</div>`;
}
/** YouTube's own history, minus what this history already has: YouTube gives no time for each entry, so these are listed after ours in YouTube's order */
function ytHistoryCard(): string {
  if (!canAct && !appNative()?.loadOwn) return '';
  if (ytHist.state === 'loading' && !ytHist.cards.length) return '<h2>From YouTube’s history</h2><p class="muted">Loading…</p>';
  if (ytHist.state === 'signin') return '<h2>From YouTube’s history</h2><p class="muted">Sign in to YouTube to see its history here.</p>';
  if (ytHist.state === 'failed' && !ytHist.cards.length) return '<h2>From YouTube’s history</h2><p class="muted">YouTube did not send its history. <button class="btn btn-ghost small" data-yhist-reload>Try again</button></p>';
  const mine = new Set(state.all.map((w) => w.videoId));
  const extra = ytHist.cards.filter((c) => !mine.has(c.id));
  if (!extra.length) return '';
  return `<h2>From YouTube’s history</h2><p class="muted">Watched on YouTube but not recorded by TurboViewer (other devices, or recording off). YouTube gives no times, so they keep its order.</p><div class="card"><ul class="list">${extra.slice(0, 200).map((c) => {
    const src = c.thumb || (c.kind === 'short' ? '' : thumbUrl(c.id));
    const pic = state.thumbs && src ? `<img class="thumb" loading="lazy" referrerpolicy="no-referrer" src="${esc(src)}" alt="">` : '';
    return `<li class="row">${pic}<div class="grow"><div class="t"><a href="https://www.youtube.com${esc(cardPath(c))}" target="_blank" rel="noreferrer noopener">${esc(c.title || 'Untitled')}</a><span class="badge">YouTube</span>${c.kind === 'short' ? '<span class="badge">Short</span>' : ''}</div><div class="s">${esc([c.channel, c.length].filter(Boolean).join(' · '))}</div></div></li>`;
  }).join('')}</ul></div>`;
}
function history(now: number): string {
  loadYtHistory();
  const rows = filterWatches(visible(), state.filter, now).sort((a, b) => b.ts - a.ts);
  const shown = rows.slice(0, state.historyLimit);
  if (!rows.length) return historyHead() + '<p class="muted">No watches match.</p>' + ytHistoryCard();
  return `${historyHead()}${nowWatching(now)}<p class="muted">${rows.length} watches</p><div class="card"><ul class="list">${shown.map((w) => {
    const c = completion(w);
    const pic = state.channelPics && w.avatar ? `<img class="thumb avatar-img" loading="lazy" referrerpolicy="no-referrer" src="${esc(w.avatar)}" alt="">` : state.thumbs && thumbUrl(w.videoId) ? `<img class="thumb" loading="lazy" referrerpolicy="no-referrer" src="${thumbUrl(w.videoId)}" alt="">` : `<span class="avatar">${initial(w.channel)}</span>`;
    return `<li class="row">${pic}<div class="grow"><div class="t"><a href="${esc(watchUrl(w))}" target="_blank" rel="noreferrer noopener">${esc(w.title)}</a>${isTwitchId(w.videoId) ? '<span class="badge">Twitch</span>' : ''}${w.kind !== 'video' ? `<span class="badge">${w.kind}</span>` : ''}${w.exact ? '' : '<span class="badge" title="From a Takeout import: no watch time">imported</span>'}</div><div class="s">${esc(w.channel)} · ${humanDateTime(w.ts)}</div></div><div class="num">${w.exact ? `<b>${formatDuration(w.ms)}</b>${c !== null ? `<div class="bar"><i style="width:${Math.round(c * 100)}%"></i></div>` : ''}` : ''}</div><button class="btn" data-del="${esc(w.id)}" title="Delete this watch" aria-label="Delete this watch">✕</button></li>`;
  }).join('')}</ul></div>${rows.length > shown.length ? `<p><button class="btn" id="more">Show ${Math.min(200, rows.length - shown.length)} more</button></p>` : ''}${ytHistoryCard()}`;
}

/**
 * Where the history comes from, in one place: what this device recorded, every imported file (and the earlier imports that have no
 * file recorded), each with the profile it belongs to. A profile is only a label you choose (nothing is read from Google), so a file
 * from another Google account gets its own.
 */
function picsCard(): string {
  const f = picsFix, pct = f.total ? Math.round((f.done / f.total) * 100) : 0;
  return `<h2>YouTube: channel pictures for imported history</h2><div class="card"><p class="muted">Google's file names each channel but has no picture. TurboViewer can read each channel's public picture from its YouTube page (one anonymous request per channel, no developer key), then shows it on every watch of that channel. It remembers the answers. Pictures only display while “Show channel pictures” is on. It goes slowly on purpose and stops by itself if YouTube answers “too many requests”: nothing found is lost, and you can carry on later. You can keep using TurboViewer and watching videos while it runs; only closing or reloading TurboViewer stops it.</p>
    <p class="form">${f.running ? `<button class="btn" id="picsStop">Stop</button><span class="muted">${f.done} of ${f.total} (${pct}%) · ${f.found} found</span>` : `<button class="btn btn-accent" id="findPics">Find pictures</button>${f.msg ? `<span class="muted">${esc(f.msg)}</span>` : ''}`}</p></div>`;
}

function shortsCard(): string {
  const f = shortsFix, pct = f.total ? Math.round((f.done / f.total) * 100) : 0;
  return `<h2>YouTube: Shorts in imported files</h2><div class="card"><p class="muted">Google's file lists a Short as an ordinary video, so imported Shorts count as videos. TurboViewer can ask YouTube which of the imported ids are Shorts (one anonymous request per distinct video, a few at a time) and mark them. It remembers the answers, so a second import of the same file is marked at once. This can take a while for a long history. It goes slowly on purpose and stops by itself if YouTube answers “too many requests”: nothing found is lost, and you can carry on later. You can keep using TurboViewer and watching videos while it runs; only closing or reloading TurboViewer stops it.</p>
    <p class="form">${f.running ? `<button class="btn" id="shortsStop">Stop</button><span class="muted">${f.done} of ${f.total} (${pct}%) · ${f.found} Shorts found</span>` : `<button class="btn btn-accent" id="findShorts">Find Shorts</button>${f.msg ? `<span class="muted">${esc(f.msg)}</span>` : ''}`}</p></div>`;
}

function sourcesCard(): string {
  const groups = groupImports(state.all, state.imports);
  const profiles = listAccounts(state.all).filter((a) => a.name);
  // (owner 2026-12-14: no way to add a profile) a profile made with Add profile exists before it has any watches
  for (const n of state.profiles) if (!profiles.some((p) => p.name === n)) profiles.push({ name: n, count: 0 } as (typeof profiles)[number]);
  const range = (a: number | null, b: number | null) => (a === null || b === null ? '' : `${humanDate(a)} – ${humanDate(b)}`);
  const opt = (v: string, l: string, cur: string) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`;
  const pick = (g: { id: string; account: string; name: string; kind?: string }) => `<span class="pick"><select class="input" data-impacct="${esc(g.id)}" aria-label="Profile for ${esc(g.name)}">${opt('', 'No profile', g.account)}${profiles.map((p) => opt(p.name, p.name, g.account)).join('')}${g.account && !profiles.some((p) => p.name === g.account) ? opt(g.account, g.account, g.account) : ''}${opt('~new', 'New profile…', '')}</select></span>`;
  const rows = groups.map((g) => `<div class="row"><div class="grow"><div class="t">${esc(g.name)}${g.hidden ? '<span class="badge">hidden from stats</span>' : ''}</div><div class="s">${g.count} watches${range(g.from, g.to) ? ` · ${range(g.from, g.to)}` : ''}${g.at ? ` · imported ${humanDate(g.at)}` : ''}</div></div>${pick(g.kind === 'recorded' ? { ...g, account: state.account || g.account } : g)}${g.kind === 'recorded' ? '' : `<button class="btn" data-imp-hide="${esc(g.id)}">${g.hidden ? 'Show' : 'Hide'}</button><button class="btn danger" data-imp-del="${esc(g.id)}">Remove</button>`}</div>`).join('');
  const manage = profiles.map((a) => `<div class="row"><div class="grow"><div class="t">${esc(a.name)}</div><div class="s">${a.count} watches</div></div><input class="input" type="text" maxlength="40" data-acct="${esc(a.name)}" value="${esc(a.name)}" aria-label="Rename profile ${esc(a.name)}"><button class="btn danger" data-acctdel="${esc(a.name)}">Delete</button></div>`).join('');
  return `<h2>Your history</h2>${stuck ? `<div class="notice" role="status">Your history could not be moved into TurboViewer’s program on this computer, so it stays in the browser, complete. It is tried again when the browser starts. (${esc(stuck)})</div>` : ''}<div class="card">${rows || '<p class="muted">No watches yet.</p>'}
    <p class="muted">Every file you import is listed here with the profile it belongs to. <b>Hide</b> leaves a file out of every stat without deleting it; <b>Remove</b> deletes the watches that came from it. A watch that two files both contain belongs to the one imported first. Use the Profile filter on the stats tabs to look at one profile at a time.</p>
    <details class="more" open><summary>Profiles</summary>${manage || '<p class="muted">No profiles yet.</p>'}
      <p class="form"><button class="btn" id="acctAdd">Add profile</button><span class="muted">The profile on “Recorded on this device” is also where new watches from this device go.</span></p>
</details></div>`;
}

/** An on/off control drawn by the theme (a native checkbox is the OS's control). Clicking it goes through `toggled()`. */
const sw = (id: string, on: boolean, label: string, note = '') => `<div class="row sw-row"><div class="grow"><div class="t" id="${id}-l">${label}</div>${note ? `<div class="s">${note}</div>` : ''}</div><input type="checkbox" class="switch" role="switch" id="${id}"${on ? ' checked' : ''} aria-labelledby="${id}-l"></div>`;
/** A row of choices as theme buttons, the chosen one in the accent colour (instead of a drop-down). */
const choices = (name: string, label: string, list: [string, string][], cur: string) => `<div class="form" role="radiogroup" aria-label="${label}"><span class="muted lbl">${label}</span>${list.map(([v, l]) => `<button type="button"${name === 'font' ? ` style="font-family:${captionFamily(v).replace(/"/g, '&quot;')};font-variant:${captionVariant(v)}"` : ''} class="btn${v === cur ? ' btn-accent' : ''}" role="radio" aria-checked="${v === cur}" data-choice="${name}" data-v="${v}">${l}</button>`).join('')}</div>`;
const swatches = (name: string, label: string, list: string[], cur: string) => `<div class="form" role="radiogroup" aria-label="${label}"><span class="muted lbl">${label}</span>${list.map((c, i) => `<button type="button" class="tv-swatch" role="radio" aria-checked="${c === cur}" aria-label="${label} ${i + 1}" data-choice="${name}" data-v="${c}" style="--sw:${c}"></button>`).join('')}</div>`;

/** YouTube's own page: the app's theme on it, and the caption style. Both the app and the extension put these on YouTube. */
function youtubeLook(): string {
  const lk = state.look, c = lk.captions;
  const sample = `<div class="cap-stage"><span id="capSample" style="color:${c.color};background:${rgba(c.bg, c.bgOpacity / 100)};text-shadow:${captionShadow(c.edge)};font-family:${captionFamily(c.font)};font-variant:${captionVariant(c.font)};font-size:${Math.round(16 * c.size / 100)}px">This is how captions look</span></div>`;
  // (round 23) one override switch per caption setting: switched off, the video keeps its own (creators colour captions by speaker or size them for emphasis);
  // changing a setting turns its switch on, switching it off puts that setting back to the default
  // (owner 2026-12-14) the switch sits at the left of the setting's own name, not on a row of its own
  const row = (k: CaptionKey, name: string, control: string) => `<div class="cap-row${c.own[k] ? '' : ' cap-off'}">${control.replace('<span class="muted lbl">', `<input type="checkbox" class="switch" role="switch" id="capown-${k}"${c.own[k] ? ' checked' : ''} aria-label="Set the ${name} myself"><span class="muted lbl">`)}</div>`;
  return `<h2>YouTube</h2><div class="card">${sw('lk-page', lk.page === 'app', 'Tint YouTube’s own pages in your theme', 'TurboViewer’s own screens (Home, You, videos, Shorts, the dock) always use your theme. This only tints the YouTube pages we haven’t replaced yet, like search results, channels and playlists. Leave it on unless one of those looks wrong.')}
    ${nativeApp() ? '' : sw('lk-player', lk.ownPlayer, 'TurboViewer’s player and Shorts screens', 'On a video or a Short, TurboViewer’s own screen is laid over YouTube’s player in your theme: play, seek, ±10 s, mute, speed, quality, captions, full screen, keyboard shortcuts. YouTube still plays the video itself.')}</div>
  <h2>Default video quality</h2><div class="card">${choices('quality', 'Quality', QUALITIES, lk.quality)}<p class="muted">Asks YouTube’s player for this quality when a video starts (mobile YouTube hides its own quality menu). If a video does not offer it, the next lower one is used. Auto lets YouTube decide.</p></div>
  <h2>Captions</h2><div class="card"><p class="muted">Off, a setting is left to the video, so captions look the way YouTube or the creator made them. Pick an option and its switch turns on.</p>${sample}
    ${row('size', 'size', `<div class="form" role="group" aria-label="Caption size"><span class="muted lbl">Size</span><button type="button" class="btn" data-capstep="-1" aria-label="Smaller captions"${c.size <= CAPTION_SIZES.min ? ' disabled' : ''}>−</button><b id="lk-size-v" aria-live="polite">${c.size}%</b><button type="button" class="btn" data-capstep="1" aria-label="Bigger captions"${c.size >= CAPTION_SIZES.max ? ' disabled' : ''}>+</button></div>`)}
    ${row('font', 'font', choices('font', 'Font', CAPTION_FONTS, c.font))}
    ${row('edge', 'edge', choices('edge', 'Edge', [['none', 'None'], ['shadow', 'Shadow'], ['outline', 'Outline']], c.edge))}
    ${row('color', 'text colour', swatches('color', 'Text', CAPTION_TEXT_COLOURS, c.color))}
    ${row('bg', 'background colour', swatches('bg', 'Background', CAPTION_BG_COLOURS, c.bg))}
    ${row('bgOpacity', 'background opacity', choices('bgOpacity', 'Background opacity', [0, 25, 50, 75, 100].map((v) => [String(v), `${v}%`] as [string, string]), String(c.bgOpacity)))}
    <p class="muted">Captions show when CC is on in the player. <button class="btn" id="lk-reset-cap">Reset</button></p></div>`;
}

interface AppNative { twitchAlerts?: (json: string) => void; twitchFollows?: () => string; twitchAlertsState?: () => string; feed?: (page: string) => string; feedMore?: () => void; feedReload?: () => void; setRecipe?: (json: string) => boolean; recipeVersion?: () => number; openYoutube?: (path: string) => void; adsBlocked?: () => boolean; setAdsBlocked?: (on: boolean) => void; pipAuto?: () => boolean; setPipAuto?: (on: boolean) => void; setFlag?: (key: string, on: boolean) => void; showKeyboard?: () => void; event?: (json: string) => void; checkShorts?: (idsJson: string) => string; fetchPictures?: (idsJson: string) => string; dockPad?: () => number; loadList?: (id: string) => boolean; loadChannel?: (path: string) => boolean; loadOwn?: (page: string) => boolean; listMore?: () => void; openInBrowser?: (path: string) => void; signIn?: (which: string) => void; loadSearch?: (q: string) => boolean; twitchGql?: (body: string) => string; openTwitch?: (path: string) => void; signedIn?: () => string }
const appNative = () => (globalThis as unknown as { TVNative?: AppNative }).TVNative;

/** Settings that only exist in the Android app (the extension leaves them to the browser). */
function appOnly(): string {
  const n = appNative();
  if (!n?.adsBlocked) return '';
  const f = state.appFlags;
  return `<h2>TurboViewer’s own screens</h2><div class="card">${sw('flag-ownHome', f.ownHome, 'TurboViewer’s own Home', 'Home shows YouTube’s suggestions as the app’s own list, in your theme. YouTube still loads behind it; tap a video to watch it there.')}
  ${sw('flag-ownShorts', f.ownShorts, 'TurboViewer’s Shorts controls', 'Title, likes, comments and the position bar on a Short are drawn by TurboViewer in your theme. Switch it off for YouTube’s own.')}
  ${sw('lk-player', state.look.ownPlayer, 'TurboViewer’s player controls', 'On a video page, YouTube’s own controls are hidden and TurboViewer’s are drawn over the video in your theme: play, seek, ±10 s, mute, speed, quality, captions, full screen. Swipe down on the video to play it in a corner player while you browse. YouTube still plays the video itself.')}
  ${sw('flag-deskSite', f.deskSite, 'Use YouTube’s desktop site behind the app', 'The app’s hidden YouTube pages are the computer version: the full quality list, comments you can like and answer, notifications and Watch later. Switch it off for the phone version if videos do not play well here.')}</div>
  <h2>Ad blocking</h2><div class="card">${sw('adsOn', n.adsBlocked(), 'Block ads and trackers on YouTube', 'Filter lists run inside the app; switching it off reloads the page.')}</div>
  <h2>Picture in picture</h2><div class="card">${sw('pipOn', n.pipAuto?.() ?? true, 'Keep a video playing in a small window when I leave the app')}</div>`;
}

/** Extra looks from the GitHub folder the person types (the engine's PACKS.md): style sheets only, checked by the engine, fetched when added. Packs are licensed works of
 *  their authors: no pack is named or offered here (owner, 27 Dec). */
const packs = { busy: false, msg: '', input: '' };
/** The same in a card that is there already: no box in a box. */
const packsPart = (): string => packsCard().replace('<div class="card">', '<div class="dk-packs">');
function packsCard(): string {
  const list = themes.packs.list();
  const rows = list.map((p) => `<div class="row"><span class="grow"><b>${esc(p.repo)}${p.dir ? '/' + esc(p.dir) : ''}</b><br><span class="muted">${p.styles.length} looks · ${p.palettes.length} colours${p.trusted ? '' : ' · from outside TurboNZL, limited to a safe part of CSS'}</span></span><button class="btn btn-ghost" data-pack-drop="${esc(p.repo)}">Remove</button></div>`).join('');
  return `<h2>Extra looks</h2><div class="card">${rows ? `<div class="list">${rows}</div>` : ''}
    <div class="form"><input class="input" id="packIn" value="${esc(packs.input)}" placeholder="Author/Repo/Folder" aria-label="Theme pack, as Author/Repo/Folder" autocomplete="off" spellcheck="false"><button class="btn" data-pack-add${packs.busy ? ' disabled' : ''}>${packs.busy ? 'Adding…' : 'Add'}</button></div>
    ${packs.msg ? `<div class="notice" role="status">${esc(packs.msg)}</div>` : ''}<p class="muted">A pack adds its looks and colours to the lists above. It is downloaded from GitHub once and kept on this device; it cannot change the looks you have.</p></div>`;
}
async function packAdd(what: string): Promise<void> {
  if (!what || packs.busy) return;
  packs.busy = true; packs.msg = ''; render();
  try { const r = await themes.packs.add(what); packs.msg = r.message + (r.problems?.length ? ` (${r.problems.slice(0, 3).join('; ')})` : ''); if (r.ok) packs.input = ''; } catch (e) { packs.msg = `Could not add it: ${(e as Error).message}`; }
  packs.busy = false; render();
}

function appTab(): string {
  const settings = `  <h2>Appearance</h2><div class="card"><turbo-themes-picker sections="ui,theme"></turbo-themes-picker><p class="muted">These looks are built in. Nothing is downloaded unless you add a pack below.</p></div>${packsCard()}
  <h2>Settings</h2><div class="card">
    <div class="form"><label for="device">This device is called</label><input class="input" type="text" id="device" value="${esc(state.device)}" maxlength="40"></div></div>`;
  return `${state.notice ? `<div class="notice ${state.notice.kind}" role="status">${esc(state.notice.text)}</div>` : ''}${accountCard()}${settings}${opensCard()}${updatesCard()}${syncCard()}`;
}

/** The YouTube tab: how YouTube looks and plays here. */
function ytTab(): string {
  return `${state.notice ? `<div class="notice ${state.notice.kind}" role="status">${esc(state.notice.text)}</div>` : ''}<button type="button" class="card row data-link" data-tab="data"><span class="grow"><b>Your YouTube history</b><br><span class="muted">${state.all.length.toLocaleString()} watches. Import from Google, profiles, backups, missing pictures and names.</span></span><span aria-hidden="true">›</span></button><h2>Pictures</h2><div class="card">
    ${sw('channelPics', state.channelPics, 'Show channel pictures', 'Loads each channel’s picture from YouTube’s image server, which tells Google which channels you are looking at.')}
    ${sw('thumbs', state.thumbs, 'Show video thumbnails', 'Loads each picture from YouTube’s image server, which tells Google which videos you are looking at.')}</div>${youtubeLook()}${appOnly()}`;
}

/** The Twitch tab: a placeholder until Twitch is built (docs/twitch-plan.md). */
function twitchTab(): string {
  return `<h2>Twitch</h2><div class="card"><p>TurboViewer for Twitch is not built yet. Watches on twitch.tv are already recorded by the extension and show in your stats.</p><p class="muted">Its own screens and settings come here later. Chat with 7TV emotes works now, read only.</p><div class="form"><button class="btn btn-accent" data-tab="tw">Open Twitch chat</button></div></div>`;
}

/** What the Twitch entry opens for now: the shell only (owner: "so I can put the app entries on my home screen and see something"). */
// (2026-12-15) who is live: the Twitch channels in your own history, then what Twitch shows everyone (core/twitch-live.ts)
let twLive: { state: '' | 'loading' | 'ok' | 'failed'; mine: LiveRow[]; top: LiveRow[]; at: number; why: string; follows?: LiveRow[] | null; signedOut?: boolean } = { state: '', mine: [], top: [], at: 0, why: '' };
async function twGql(body: string): Promise<unknown> {
  const nat = appNative();
  if (nat?.twitchGql) { const t = nat.twitchGql(body); if (!t) throw new Error('no answer'); return JSON.parse(t); }
  const r = await xfetch(TWITCH_GQL, { method: 'POST', headers: { 'Client-ID': TWITCH_CLIENT_ID, 'content-type': 'text/plain;charset=UTF-8' }, body });
  if (!r.ok) throw new Error(`refused ${r.status}`);
  return JSON.parse(r.text) as unknown;
}
/** Go-live alerts (2026-12-15): the phone runs a job every 15 minutes (TwitchAlerts.java), the extension an alarm every 5 (background.ts). Both
 *  get only the logins of the Twitch channels in the history (60 most watched). */
let twAlertsOn: boolean | null = null, twAlertsAllowed = true;
function readTwAlerts(): void {
  if (twAlertsOn !== null) return;
  const nat = appNative();
  if (nat?.twitchAlertsState) { try { const o = JSON.parse(nat.twitchAlertsState()) as { on?: boolean; allowed?: boolean }; twAlertsOn = !!o.on; twAlertsAllowed = o.allowed !== false; } catch { twAlertsOn = false; } return; }
  twAlertsOn = false;
  void getMeta<{ on?: boolean }>('twAlerts', {}).then((c) => { twAlertsOn = !!c.on; if (state.tab === 'tw') render(); });
}
async function setTwAlerts(on: boolean): Promise<void> {
  twAlertsOn = on;
  const logins = watchedLogins(state.all).slice(0, 60), nat = appNative();
  if (nat?.twitchAlerts) { nat.twitchAlerts(JSON.stringify({ on, logins })); setTimeout(() => { twAlertsOn = null; readTwAlerts(); if (state.tab === 'tw') render(); }, 4000); }
  else { await setMeta('twAlerts', { on, logins }); if (on) await setMeta('twAlertLive', null); }
  render();
}
/** Alerts that are on follow the history: channels watched since they were switched on join the list. */
function keepAlertLogins(): void {
  const logins = watchedLogins(state.all).slice(0, 60), nat = appNative();
  if (nat?.twitchAlerts) nat.twitchAlerts(JSON.stringify({ on: true, logins })); else void setMeta('twAlerts', { on: true, logins });
}
function loadTwLive(force = false): void {
  if (twLive.state === 'loading' || (!force && twLive.at && Date.now() - twLive.at < 2 * 60_000)) return;
  twLive = { ...twLive, state: 'loading', at: Date.now() };
  setTimeout(() => {
    // the app also asks for the channels followed on Twitch, with the app's own Twitch sign-in (the token stays in the app)
    const nat = appNative(); let follows: LiveRow[] | null = null, signedOut = false;
    if (nat?.twitchFollows) { try { const t = nat.twitchFollows(); const j = t ? JSON.parse(t) as { signedOut?: boolean } : null; signedOut = !!j?.signedOut; follows = j && !signedOut ? parseFollows(j) : null; } catch { follows = null; } }
    twGql(liveQuery(watchedLogins(state.all).slice(0, 60), 12)).then((j) => { const r = parseLive(j); twLive = { state: 'ok', mine: r.mine, top: r.top, at: Date.now(), why: '', follows, signedOut }; if (twAlertsOn) keepAlertLogins(); },
      (e) => { twLive = { ...twLive, state: 'failed', why: String((e as Error)?.message ?? e).slice(0, 60) }; })
      .finally(() => { if (state.tab === 'tw') render(); });
  }, 0);
}
function openTwitchChannel(login: string): void {
  const nat = appNative();
  if (nat?.openTwitch) nat.openTwitch('/' + login); else window.open(`https://www.twitch.tv/${encodeURIComponent(login)}`, '_blank', 'noopener');
}
function liveRowHtml(r: LiveRow): string {
  const face = r.pic ? `<img class="avatar avatar-img" loading="lazy" referrerpolicy="no-referrer" src="${esc(r.pic)}" alt="">` : `<span class="avatar">${initial(r.name)}</span>`;
  const sub = r.live ? `<span class="tw-dot"></span>${esc(r.game || 'Live')} · ${r.viewers.toLocaleString()} watching` : 'Offline';
  return `<li class="row tw-live${r.live ? '' : ' tw-off'}">${face}<div class="grow"><div class="t"><a href="#" data-twopen="${esc(r.login)}">${esc(r.name)}</a></div><div class="s">${sub}</div>${r.title ? `<div class="s muted">${esc(r.title)}</div>` : ''}</div>${r.live ? `<button class="btn btn-ghost small" data-twchat="${esc(r.login)}">Chat</button>` : ''}</li>`;
}
function twitchLiveCard(): string {
  loadTwLive();
  const l = twLive, fl = l.follows ?? [], followed = new Set(fl.map((r) => r.login));
  const mine = l.mine.filter((r) => !followed.has(r.login)), mineShown = mine.filter((r) => r.live).concat(mine.filter((r) => !r.live).slice(0, 8));
  const follows = fl.length ? `<h3>Channels you follow</h3><ul class="list">${fl.filter((r) => r.live).concat(fl.filter((r) => !r.live).slice(0, 12)).map(liveRowHtml).join('')}</ul>`
    : l.signedOut ? '<p class="muted small">Sign in to Twitch to see the channels you follow here. <button type="button" class="btn btn-accent small" data-signin="twitch">Sign in to Twitch</button></p>' : '';
  const body = l.state === 'loading' && !l.mine.length && !l.top.length ? '<p class="muted">Loading…</p>'
    : l.state === 'failed' ? `<p class="muted">Twitch did not answer (${esc(l.why)}).</p>`
    : `${follows}${mineShown.length ? `<h3>${fl.length ? 'Other channels you watch' : 'Channels you watch'}</h3><ul class="list">${mineShown.map(liveRowHtml).join('')}</ul>` : fl.length ? '' : '<p class="muted">Channels you watch on Twitch show here, live ones first.</p>'}${l.top.length ? `<h3>Live now on Twitch</h3><ul class="list">${l.top.map(liveRowHtml).join('')}</ul>` : ''}`;
  readTwAlerts();
  const alerts = sw('twAlerts', !!twAlertsOn, 'Tell me when a channel I watch goes live', appNative() ? 'TurboViewer checks every 15 minutes, also while it is closed, for the channels you watch and, when you are signed in to Twitch here, the ones you follow.' : 'TurboViewer checks every 5 minutes while the browser is open.')
    + (twAlertsOn && !twAlertsAllowed ? '<p class="muted small">Notifications are switched off for TurboViewer in Android\'s settings, so no alert can show.</p>' : '');
  return `<div class="card"><h2>Live <button class="btn btn-ghost small" data-twlive-reload>Refresh</button></h2>${alerts}${body}<p class="muted small">${appNative()?.twitchFollows ? 'TurboViewer sends Twitch the names of the Twitch channels in your history. When you are signed in to Twitch here, it also asks Twitch for the channels you follow, as you; your sign-in stays in the app.' : 'Asked from Twitch without signing in: TurboViewer sends the names of the Twitch channels in your history, nothing else.'}</p></div>`;
}
function twitchHome(): string {
  const c = state.twChat;
  return `<div class="tw-cols">${twitchLiveCard()}<div class="card tw-soon"><h2>Twitch chat</h2>
  <div class="form"><input class="input" type="text" id="twChatIn" value="${esc(c.login)}" placeholder="Channel name" autocomplete="off" aria-label="Twitch channel">${c.h ? '<button class="btn" id="twChatStop">Close</button>' : '<button class="btn btn-accent" id="twChatGo">Open chat</button>'}</div>
  ${c.msg ? `<div class="notice" role="status">${esc(c.msg)}</div>` : ''}${c.h ? `<p class="muted" id="twChatStatus">${esc(c.status)}</p><div class="tw-chat" id="twChatList" aria-live="off">${c.msgs.map(chatHtml).join('')}</div>` : ''}
  <p class="muted">Read only, with 7TV emotes. TurboViewer reads the channel's public chat from Twitch without signing in and its emotes from 7TV; it sends them nothing but the channel's name. Pick Chat beside a live channel, or type a name.</p></div></div>`;
}
function chatHtml(m: ChatMessage): string {
  const body = m.parts.map((p) => (p.t === 'emote' ? `<img class="tw-emote" src="${esc(p.url)}" alt="${esc(p.name)}" title="${esc(p.name)}" loading="lazy" referrerpolicy="no-referrer">` : esc(p.v))).join('');
  return `<div class="tw-msg${m.action ? ' tw-act' : ''}"><b${m.color ? ` style="color:${m.color}"` : ''}>${esc(m.user)}</b>${m.action ? ' ' : ': '}<span>${body}</span></div>`;
}
function startChat(): void {
  const c = state.twChat, typed = (document.getElementById('twChatIn') as HTMLInputElement | null)?.value ?? c.login, login = twitchLogin(typed);
  if (!login) { c.msg = 'Type a Twitch channel name, like the one in its address.'; render(); return; }
  c.h?.stop(); Object.assign(c, { login, msg: '', msgs: [], status: 'Connecting…' });
  void setMeta('twChatLogin', login);
  c.h = openChat(login, {
    status: (st) => { c.status = st; const el = document.getElementById('twChatStatus'); if (el) el.textContent = st; },
    message: (m) => {
      c.msgs.push(m); if (c.msgs.length > 200) c.msgs.splice(0, c.msgs.length - 200);
      const list = document.getElementById('twChatList'); if (!list) return;
      const near = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
      list.insertAdjacentHTML('beforeend', chatHtml(m));
      while (list.childElementCount > 200) list.firstElementChild!.remove();
      if (near) list.scrollTop = list.scrollHeight;
    },
  });
  render();
}

type Opens = 'settings' | 'youtube' | 'twitch';
/** Extension: what the toolbar button opens (one extension has one button; the others are in its right-click menu). App: which entries are on the home screen. */
function opensCard(): string {
  const n = (globalThis as unknown as { TVNative?: { entries?: () => string } }).TVNative;
  if (nativeApp()) {
    let e: { youtube?: boolean; twitch?: boolean } = {};
    try { e = JSON.parse(n?.entries?.() ?? '{}') as typeof e; } catch { /* old app */ }
    if (!n?.entries) return '';
    return `<h2>Home screen entries</h2><div class="card">${sw('entry-youtube', e.youtube !== false, 'YouTube', 'An entry that opens TurboViewer on YouTube.')}${sw('entry-twitch', e.twitch !== false, 'Twitch', 'An entry that opens TurboViewer on Twitch (not built yet).')}<p class="muted">TurboViewer’s own entry opens these settings. Your launcher may take a moment to show a change.</p></div>`;
  }
  return `<h2>Navigation</h2><div class="card">${choices('nav', 'Where it is', [['rail', 'Side rail'], ['dock', 'Bottom dock']], navNow())}</div><h2>Toolbar button</h2><div class="card">${choices('opens', 'Clicking it opens', [['settings', 'Settings'], ['youtube', 'YouTube'], ['twitch', 'Twitch']], state.opens)}<p class="muted">Right-click the button for the others.</p></div>`;
}

interface SyncNative { syncCode?: (code: string) => void; syncAsking?: () => string; syncAnswer?: (yes: boolean) => void; syncStart?: (sealed: string) => string; syncTake?: () => string | null; syncRunning?: () => boolean; syncStop?: () => void;
  lanCall?: (n: number, host: string, port: number, method: string, path: string, body: string | null) => void; lanFind?: (n: number) => void; lanTake?: (n: number) => string | null; lanAddress?: () => string; linkOpen?: (id: string, name: string) => void; linkWant?: (id: string) => void; linkBody?: (n: number) => string | null; linkReply?: (n: number, body: string) => void; model?: () => string }
const syncNative = () => (globalThis as unknown as { TVNative?: SyncNative }).TVNative;

// ---- the local network, the same for the app (its own bridge) and a computer (the background's fetch) ----
const lanWaiting = new Map<number, (v: string | null) => void>(); let lanSeq = 0;
(window as unknown as { __tvLanDone?: (n: number, ok: boolean) => void }).__tvLanDone = (n, ok) => { const f = lanWaiting.get(n); lanWaiting.delete(n); f?.(ok ? syncNative()?.lanTake?.(n) ?? null : null); };
const lanAsk = (go: (n: number) => void): Promise<string | null> => new Promise((done) => { const n = ++lanSeq; lanWaiting.set(n, done); go(n); setTimeout(() => { if (lanWaiting.delete(n)) done(null); }, 100_000); });
const lanReq: Request = async (address, method, path, body) => {
  const n = syncNative();
  if (n) { if (!n.lanCall) return null; const u = new URL(address); return lanAsk((k) => n.lanCall!(k, u.hostname, Number(u.port), method, path, body)); }
  const r = await xfetch(address + path, { method, cache: 'no-store', ...(body === null ? {} : { headers: { 'Content-Type': 'text/plain' }, body }) }).catch(() => null);
  return r?.ok ? r.text : null;
};
/** After history came in from another device: what this page shows is read again. */
async function afterSync(): Promise<void> {
  state.all = dropTakeoutTwins(await allWatches()); state.imports = await getMeta<ImportInfo[]>('imports', []); state.paired = await getPeers();
  await heal(); await linkOpen(); render();
}
/** The app: its server stays up for linked devices while the app is open. A computer: the background goes round them. */
async function linkOpen(): Promise<void> {
  const n = syncNative(), linked = state.paired.some((p) => p.key);
  if (n) n.linkOpen?.(linked ? await selfId() : '', await linkName());
  else { const rt = (globalThis as unknown as { chrome?: { runtime?: { sendMessage?: (m: unknown) => Promise<unknown> } } }).chrome?.runtime; void Promise.resolve(rt?.sendMessage?.({ type: 'link-changed' })).catch(() => undefined); }
}
async function linkName(): Promise<string> {
  const n = syncNative(), d = await getMeta('device', '');
  if (n && (!d || /^(this )?phone$/i.test(d))) { const m = n.model?.() || 'Phone'; await setMeta('device', m); state.device = m; return m; }
  return d;
}
const plural = (n: number) => `${n} new watch${n === 1 ? '' : 'es'}`;
const ago = (t: number): string => { const m = Math.round((Date.now() - t) / 60_000); return m < 2 ? 'just now' : m < 60 ? `${m} minutes ago` : m < 24 * 60 ? `${Math.round(m / 60)} h ago` : humanDate(t); };

function pairedList(): string {
  if (!state.paired.length) return '';
  const phoneSide = !!syncNative(), y = state.sync;
  return `<h3 class="sub">Linked devices</h3><div class="list">${state.paired.map((p, i) => {
    const how = p.key ? `Synced ${esc(ago(p.last))}` : `Last synced ${esc(humanDate(p.last))}. Pair it once more to keep it linked.`;
    return `<div class="row peer"><span class="grow"><b>${esc(p.name)}</b><br><span class="muted">${how}</span></span><span class="form">${p.key && (phoneSide || p.kind === 'phone') ? `<button class="btn" data-peer-sync="${i}"${y.busy ? ' disabled' : ''}>Sync now</button>` : ''}<button class="btn btn-ghost" data-peer-forget="${i}">Forget</button></span></div>`;
  }).join('')}</div><p class="muted">Linked devices sync by themselves while both are open on the same network. Forgetting one stops that; what was synced stays.</p><hr>`;
}

/** Pairing, the same on the phone and on a computer (24 Dec, owner: "There should be parity in both versions"): this device's own code, a search over Wi-Fi,
 *  and an address to type; the phone can also scan. Whoever is asked accepts. */
function syncCard(): string {
  const y = state.sync, n = syncNative(), phone = !!n, helper = phone || (canUseHelper() && state.helper !== null);
  const msg = y.msg ? `<div class="notice" role="status">${esc(y.msg)}</div>` : '';
  const ask = (who: string, extra: string, yes: string, no: string) => `<div class="notice" role="alertdialog" aria-label="Pairing request"><p><b>${esc(who)}</b> wants to pair${extra}.</p><div class="form"><button class="btn btn-accent" id="${yes}">Accept</button><button class="btn" id="${no}">Decline</button></div></div>`;
  const asked = y.asking ? ask(y.asking, ' with this device', 'askYes', 'askNo') : y.pending ? ask(y.pending.device, ` and sent ${y.pending.count} watch${y.pending.count === 1 ? '' : 'es'}`, 'pairAccept', 'pairDecline') : '';
  const link = phone ? (y.code && y.address && (n!.syncRunning?.() ?? true) ? pairingLink(y.address.split(':')[0]!, Number(y.address.split(':')[1]) || 8765, y.code) : null) : y.qr?.link ?? null;
  const mine = link ? `<div class="sync-qr">${qrSvg(link)}</div><p class="muted">Scan this with TurboViewer on the other device, or its camera. This device can also be found over Wi-Fi now${phone ? `, or by its address, <b>${esc(y.address)}</b>` : ''}. It stops after 10 minutes.</p><div class="form"><button class="btn" id="${phone ? 'syncStop' : 'qrStop'}">Stop</button></div>`
    : `<div class="form"><button class="btn${phone ? '' : ' btn-accent'}" id="${phone ? 'syncServe' : 'qrShow'}"${y.busy ? ' disabled' : ''}>Show this ${phone ? 'phone' : 'computer'}’s code</button></div>`;
  const found = y.phones.length ? `<div class="form">${y.phones.map((p) => `<button class="btn" data-phone="${esc(p.address)}">${esc(p.name)}</button>`).join('')}</div>` : y.searched && !y.finding ? '<p class="muted">Nothing answered. On the other device open Pair devices and show its code, then search again.</p>' : '';
  return `<h2 id="pairCard">Pair devices</h2><div class="card">${asked}${msg}${pairedList()}
    ${phone && n!.lanCall ? '<h3 class="sub">Scan a code</h3><p class="muted">On the other device open Settings, General, Pair devices, and scan the code it shows.</p><div class="form"><button class="btn btn-accent" id="qrScan">Scan a code</button></div>' : ''}
    ${helper ? `<h3 class="sub">${phone ? 'Or let the other device scan this phone' : 'Scan with your phone'}</h3>${mine}
    <h3 class="sub">Pair over Wi-Fi</h3><p class="muted">With the code showing on the other device, search here and pick it. It asks there whether to accept.</p>
    <div class="form"><button class="btn" id="syncFind"${y.finding ? ' disabled' : ''}>${y.finding ? 'Searching…' : 'Start search'}</button></div>${found}` : '<p class="muted">Install the TurboViewer helper (Settings, General, Updates) and this card shows a code to scan and can search the network. Without it, pair by address below.</p>'}
    <details class="more"><summary>Pair by address</summary>
    <div class="form"><label class="lbl" for="syncAddr">The other device's address</label><input class="input" type="text" inputmode="${phone ? 'decimal' : 'text'}" id="syncAddr" value="${esc(y.addrIn)}" placeholder="192.168.1.20" autocomplete="off"></div>
    <div class="form"><button class="btn" id="syncNow"${y.busy ? ' disabled' : ''}>Ask to pair</button></div></details>
    <p class="muted">Both devices need to be on the same network. The history goes straight from one to the other, encrypted; nothing goes through the internet.</p></div>`;
}

let syncTimer = 0;
/** The phone shows its code: for ten minutes its server hands out this history, sealed with the code, and takes the other device's. */
async function phoneSyncStart(): Promise<void> {
  const n = syncNative()!, y = state.sync;
  y.busy = true; y.msg = 'Getting ready…'; render();
  await linkName();
  const code = makeCode(), key = newKey(), address = n.syncStart!(await sealed(code, 0, key));
  y.busy = false;
  if (!address) { y.msg = 'Pairing could not start. Check that the phone is on Wi-Fi (or its hotspot is on) and try again.'; render(); return; }
  n.syncCode?.(code);
  Object.assign(y, { address: address.replace(/^http:\/\//, ''), code, asking: '', msg: '' }); render();
  clearInterval(syncTimer);
  syncTimer = window.setInterval(async () => {
    // (round 23) another device asks to pair: the person accepts here, and only then does it get what it needs (no code to type)
    const asking = n.syncAsking?.() ?? '';
    if (asking !== y.asking) { if (asking) y.lastAsker = asking; y.asking = asking; render(); }
    if (!(n.syncRunning?.() ?? true)) { clearInterval(syncTimer); Object.assign(y, { code: '', address: '' }); render(); return; }
    const got = n.syncTake?.();
    if (!got) return;
    try {
      const r = await serial(() => takeIn(got, code)), p = await remember(r.link, y.lastAsker || 'A device', '', key);
      clearInterval(syncTimer); n.syncStop?.(); Object.assign(y, { code: '', address: '', lastAsker: '' });
      y.msg = `Paired with ${p.name}: ${plural(r.added)}. ${p.key ? 'The two now stay linked.' : 'Update TurboViewer there to keep the two linked.'}`; await afterSync();
    } catch { y.msg = 'Something arrived that this code cannot open, so it was ignored.'; render(); }
  }, 1500);
}

async function searchPhones(): Promise<void> {
  const y = state.sync, n = syncNative(); y.finding = true; y.msg = ''; render();
  try { y.phones = n ? (JSON.parse(await lanAsk((k) => n.lanFind!(k)) || '[]') as { address: string; name: string }[]).filter((p) => normalizeAddress(p.address)) : (await findPhones()).phones; } catch (e) { y.msg = (e as Error).message; y.phones = []; }
  y.finding = false; y.searched = true; render();
}

/** The computer shows a QR code: the helper holds this history (sealed with a fresh code) for the other device and takes its. */
async function showQr(): Promise<void> {
  const y = state.sync, code = makeCode(), key = newKey();
  y.msg = 'Getting ready…'; render();
  let accepted = false;
  try {
    const l = await listenForPhone(await sealed(code, 0, key), (body) => {
      // it scanned the code: ask before anything from it is merged, naming the device (unless the person already accepted it over Wi-Fi)
      void (async () => {
        try {
          const j = await unseal(JSON.parse(body) as Sealed, code), inc = parseBackup(j);
          const names = new Map<string, number>(); for (const w of inc.watches) if (w.device) names.set(w.device, (names.get(w.device) ?? 0) + 1);
          const device = readLink(j)?.name ?? [...names.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'A device';
          y.pending = { body, code, key, device: device.slice(0, 40), count: inc.watches.length }; y.msg = '';
          if (accepted) { await acceptPairing(); return; }
        } catch { y.msg = 'Something arrived that this code cannot open, so it was ignored.'; }
        render();
      })();
    }, state.device, (who) => { y.asking = who; y.reply = (yes) => { accepted = yes; l.answer(yes, code); }; render(); });
    const link = pairingLink(l.address, l.port, code);
    if (!link) { l.stop(); y.msg = 'This computer is not on a home network address, so another device could not reach it.'; render(); return; }
    y.qr = { link, stop: l.stop }; y.msg = '';
    setTimeout(() => { if (y.qr?.link === link) { y.qr.stop(); y.qr = null; y.msg = 'The code expired after 10 minutes.'; render(); } }, 600_000);
  } catch (e) { y.msg = (e as Error).message; }
  render();
}
/** The person pressed Accept on a pairing request: merge what the other device sent. */
async function acceptPairing(): Promise<void> {
  const y = state.sync, p = y.pending; if (!p) return;
  y.pending = null;
  try {
    const r = await serial(() => takeIn(p.body, p.code)), q = await remember(r.link, p.device, '', p.key);
    y.qr?.stop(); y.qr = null; y.msg = `Paired with ${q.name}: ${plural(r.added)}. ${q.key ? 'The two now stay linked.' : 'Update TurboViewer there to keep the two linked.'}`; await afterSync();
  } catch { y.msg = 'That could not be read any more, so nothing was merged.'; render(); }
}

/** A code from another device (scanned, or handed over when it accepted): take its history, send ours, and keep the two linked. */
async function pairWith(addr: string, rawCode: string): Promise<void> {
  const y = state.sync, code = normalizeCode(rawCode);
  if (!code) { y.msg = 'This code could not be read.'; render(); return; }
  y.busy = true; y.msg = 'Fetching the other device’s history…'; render();
  try {
    if (syncNative()) await linkName();
    const got = await lanReq(addr, 'GET', SYNC_PATH, null);
    if (!got) throw new Error('Could not reach the other device. Check that both are on the same network and its code is still showing.');
    let r; try { r = await serial(() => takeIn(got, code)); } catch { throw new Error('The code does not match, or the other device sent something this version cannot read.'); }
    y.msg = 'Sending this device’s history…'; render();
    const put = await lanReq(addr, 'POST', SYNC_PATH, await sealed(code));
    // a computer only listens while its code shows, so its address is not one to keep
    const p = await remember(r.link, y.phones.find((f) => normalizeAddress(f.address) === addr)?.name ?? new URL(addr).hostname, r.link?.kind === 'computer' ? '' : addr);
    y.msg = put ? `Paired with ${p.name}: ${plural(r.added)}. ${p.key ? 'The two now stay linked.' : 'Update TurboViewer there to keep the two linked.'}` : `Got ${plural(r.added)} from ${p.name}, but sending this history back failed. Try once more.`;
    y.phones = []; y.searched = false; y.busy = false; await afterSync(); return;
  } catch (e) { y.msg = (e as Error).message; }
  y.busy = false; render();
}
async function pairFromQr(host: string, port: number, code: string): Promise<void> {
  state.tab = 'app'; render(); setTimeout(() => document.getElementById('pairCard')?.scrollIntoView({ block: 'start' }), 60);
  const addr = normalizeAddress(`${host}:${port}`); if (addr) await pairWith(addr, code);
}
async function scanCode(): Promise<void> {
  const w = window as unknown as { __tvScan?: (ok: (t: string) => boolean) => Promise<string> };
  if (!w.__tvScan) await new Promise<void>((done) => { const sc = document.createElement('script'); sc.src = 'qr-scan.js'; sc.onload = sc.onerror = () => done(); document.head.appendChild(sc); });
  const text = await w.__tvScan?.((t) => !!parsePairingLink(t)), p = text ? parsePairingLink(text) : null;
  if (p) await pairFromQr(p.host, p.port, p.code);
}

/** (round 23) pairing without a code: ask the other device; the person accepts there, and it answers with what the sealed backups need. */
async function askPair(): Promise<void> {
  const y = state.sync; let addr = normalizeAddress(y.addrIn);
  if (!addr) { y.msg = 'Type the address the other device shows, like 192.168.1.20.'; render(); return; }
  const perms = (globalThis as unknown as { chrome?: { permissions?: { request: (p: { origins: string[] }) => Promise<boolean> } } });
  const req = perms.chrome?.permissions?.request, host = new URL(addr).hostname;
  if (req && !(await req({ origins: [`http://${host}/*`] }).catch(() => false))) { y.msg = 'TurboViewer needs your permission to talk to that device.'; render(); return; }
  y.busy = true; y.msg = 'Asking it to pair. Accept on the other device…'; render();
  try {
    if (syncNative()) await linkName();
    const me = JSON.stringify({ device: await getMeta('device', state.device) });
    let r = await lanReq(addr, 'POST', SYNC_PATH + '/ask', me);
    if (!r && !/:\d+\s*$/.test(y.addrIn)) { addr = `http://${host}:8767`; r = await lanReq(addr, 'POST', SYNC_PATH + '/ask', me); } // no port typed: a computer listens there
    if (!r) throw new Error('Could not reach it. Check that both are on the same network and its code is showing.');
    for (let i = 0; i < 90; i++) {
      await new Promise((res) => setTimeout(res, 1000));
      type Answer = { state?: string; code?: string } | null; let a = null as Answer;
      try { a = JSON.parse(await lanReq(addr, 'GET', SYNC_PATH + '/ask', null) ?? 'null') as Answer; } catch { /* the next second */ }
      if (a?.state === 'no') throw new Error('It was declined on the other device.');
      if (a?.state === 'yes' && a.code) { await pairWith(addr, a.code); return; }
      if (a?.state === 'none') throw new Error('The other device stopped waiting. Try again.');
    }
    throw new Error('Nobody accepted on the other device in time.');
  } catch (e) { y.msg = (e as Error).message; }
  y.busy = false; render();
}

/** Sync now with a linked device. A computer cannot be called: it comes by itself within a minute while a browser with TurboViewer runs there. */
async function syncNow(p: Peer): Promise<void> {
  const y = state.sync, n = syncNative();
  if (n && p.kind !== 'phone') { n.linkWant?.(p.id!); y.msg = `${p.name} syncs within a minute, as long as its browser is open. Keep TurboViewer open here.`; render(); return; }
  y.busy = true; y.msg = `Syncing with ${p.name}…`; render();
  try {
    let r: { added: number; name: string };
    if (n) r = await serial(() => syncPeer(lanReq, p.id!));
    else {
      const rt = (globalThis as unknown as { chrome?: { runtime?: { sendMessage?: (m: unknown) => Promise<unknown> } } }).chrome?.runtime;
      const a = await rt?.sendMessage?.({ type: 'link-sync', id: p.id }) as { ok?: boolean; error?: string; added?: number; name?: string } | undefined;
      if (!a?.ok) throw new Error(a?.error || 'The extension did not answer.');
      r = { added: Number(a.added) || 0, name: String(a.name ?? p.name) };
    }
    y.msg = `Synced with ${r.name}: ${plural(r.added)}.`; y.busy = false; await afterSync(); return;
  } catch (e) { y.msg = (e as Error).message; }
  y.busy = false; render();
}
/** A picture of the window for the feedback toolbar, from the app itself (video included); null in a browser, where the toolbar draws its own. */
(window as unknown as { __tvShot?: () => Promise<string | null> }).__tvShot = async () => {
  const n = appNative() as unknown as { screenshot?: (n: number) => void } | undefined; if (!n?.screenshot) return null;
  const st = document.createElement('style'); st.textContent = '[class^="fb-"],[class*=" fb-"]{visibility:hidden!important}'; document.head.appendChild(st); // the toolbar draws its marks on top itself
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  try { return await lanAsk((k) => n.screenshot!(k)); } finally { st.remove(); }
};
/** The app: what linked devices ask of its server, and its own round of linked phones. */
async function startLinks(): Promise<void> {
  const n = syncNative(); if (!n?.linkOpen) return;
  linkSetup('phone', () => n.lanAddress?.() ?? '');
  (window as unknown as { __tvLinkAsk?: (k: number) => void }).__tvLinkAsk = (k) => {
    void serial(async () => {
      const r = await answerLink(n.linkBody?.(k) ?? ''); n.linkReply?.(k, r.reply);
      if (!r.reply) return;
      state.paired = await getPeers(); if (r.added) { state.all = dropTakeoutTwins(await allWatches()); state.imports = await getMeta<ImportInfo[]>('imports', []); }
      if (state.sync.msg.includes('syncs within a minute')) state.sync.msg = `Synced: ${plural(r.added)}.`;
      if (state.tab === 'app' || r.added) render();
    });
  };
  await linkOpen();
  setInterval(() => { if (state.paired.some((p) => p.key && p.kind === 'phone')) void serial(() => linkTick(lanReq)).then((r) => { if (r.synced) void afterSync(); }); }, 60_000);
}

/** The history is also kept in a file outside the browser, so signing out, clearing site data or removing the extension cannot take it. */
function safetyCard(): string {
  if (nativeApp()) return `<h2>Safety</h2><div class="card"><p class="muted">The app keeps your history in its own database on this phone. Signing in or out of YouTube never touches it. Uninstalling the app, or clearing its storage in Android's settings, does: export a backup now and then.</p></div>`;
  const sc = state.safety;
  const body = !canUseHelper() ? '<p class="muted">This browser has no way to write outside itself, so keep an exported backup.</p>'
    : state.helper === null || sc === null ? '<p class="muted">Install the TurboViewer helper (see This extension → Updates) and your history is also kept in a file outside the browser, refreshed a minute after it changes.</p>'
    : `${sw('safetyOn', state.safetyOn, 'Keep a copy of my history outside the browser', `Written by the helper to ${esc(sc?.folder || '~/.local/share/turboviewer/history')} (readable only by you), a minute after the history changes, with daily copies for two weeks. It never leaves this computer.`)}
      ${sc ? `<p>${sc.count ? `<b>${sc.count}</b> watches in the copy, saved ${humanDateTime(sc.at)}.` : 'No copy yet; it is written a minute after the next change.'}</p>${sc.count && state.all.length < sc.count ? `<div class="form"><button class="btn btn-accent" id="safetyRestore">Restore from the safety copy</button></div>` : ''}` : ''}`;
  return `<h2>Safety</h2><div class="card">${body}<p class="muted">Signing out of Google or the browser does not touch this history; it only goes if the extension is removed or the browser's site data for it is cleared${state.persisted ? ' (the browser has been asked to keep it and agreed)' : ''}.</p></div>`;
}

function data(): string {
  const exact = state.all.filter((w) => w.exact).length, est = state.all.length - exact;
  const first = state.all[0]?.ts, last = state.all[state.all.length - 1]?.ts;
  return `<button type="button" class="btn btn-ghost" data-tab="yt">‹ YouTube</button>${state.notice ? `<div class="notice ${state.notice.kind}" role="status">${esc(state.notice.text)}</div>` : ''}
  <h2>Your YouTube history</h2><div class="card"><p><b>${state.all.length}</b> watches stored on this device: ${exact} measured by the extension, ${est} imported.${first ? ` From ${new Date(first).toDateString()} to ${new Date(last!).toDateString()}.` : ''}</p></div>
  <h2>Import YouTube history (Google Takeout)</h2><div class="card"><p class="muted">In <a href="https://takeout.google.com" target="_blank" rel="noreferrer noopener"><u>takeout.google.com</u></a> choose only YouTube → History, with History in <b>JSON</b> format, then pick <code>watch-history.json</code> here (you can pick several). It is read on this device and never uploaded.</p>
  <div class="form"><label class="btn btn-accent file-btn">Choose watch-history.json<input type="file" id="takeout" accept=".json,application/json" multiple hidden></label></div></div>
  ${sourcesCard()}
  ${shortsCard()}
  ${picsCard()}
  ${safetyCard()}
  <h2>Backup and restore</h2><div class="card">
    <p>A backup is one file with <b>every profile</b>: what TurboViewer recorded and each imported file, with their profiles and hidden settings. Restoring merges it in and never duplicates, so it is safe to restore the same file twice, or a backup from another device.</p>
    <h3 class="sub">Back up</h3>
    <div class="form"><button class="btn btn-accent" id="export">Export backup</button></div>
    <div class="form"><input class="input" type="password" id="pass" placeholder="Passphrase (for an encrypted backup)" autocomplete="new-password"><button class="btn" id="exportEnc">Export encrypted</button></div>
    <h3 class="sub">Restore</h3>
    <div class="form"><label class="btn file-btn">Restore from a backup file<input type="file" id="restore" accept=".json,application/json" hidden></label></div></div>
  <h2>Danger zone</h2><div class="card"><button class="btn danger" id="wipe">Delete all stored history</button></div>`;
}

// ---------- rendering ----------
/** Marks what only TurboViewer can show: measured watch time (Google's own history has none) and profiles (labels you make). */
const STAR = '★';
const accountSelect = (opt: (v: string, l: string, cur: string) => string): string => {
  const list = listAccounts(state.all);
  if (list.length < 2 && state.filter.account === 'all') return '';
  const cur = state.filter.account;
  return `<select class="input" id="account" aria-label="Profile">${opt('all', `${STAR} All profiles`, cur)}${list.map((a) => a.name ? opt(a.name, `${STAR} ${esc(a.name)}`, cur) : opt(NO_ACCOUNT, `${STAR} No profile`, cur)).join('')}</select>`;
};
const filtersHtml = () => {
  const f = state.filter, opt = (v: string, l: string, cur: string) => `<option value="${v}"${v === cur ? ' selected' : ''}>${l}</option>`;
  return `<select class="input" id="range" aria-label="Time range">${RANGES.map((r) => opt(r.id, r.label, f.range)).join('')}${opt('custom', 'Custom…', f.range)}</select>
  ${f.range === 'custom' ? `<input class="input" type="date" id="from" value="${f.from}" aria-label="From"><input class="input" type="date" id="to" value="${f.to}" aria-label="To">` : ''}
  <select class="input" id="minMs" aria-label="Shortest watch that counts">${[[0, 'Any length'], [10_000, `${STAR} 10 s or more`], [30_000, `${STAR} 30 s or more`], [60_000, `${STAR} 1 min or more`], [120_000, `${STAR} 2 min or more`]].map(([v, l]) => opt(String(v), String(l), String(f.minMs))).join('')}</select>
  ${state.all.some((w) => w.platform === 'twitch') || (f.platform ?? 'youtube') !== 'youtube' ? `<select class="input" id="platform" aria-label="Platform">${opt('all', 'YouTube and Twitch', f.platform)}${opt('youtube', 'YouTube', f.platform)}${opt('twitch', 'Twitch', f.platform)}</select>` : ''}
  <select class="input" id="kind" aria-label="Kind">${opt('all', 'All kinds', f.kind)}${opt('video', 'Videos', f.kind)}${opt('short', 'Shorts', f.kind)}${opt('live', 'Live', f.kind)}${opt('unchecked', 'Not checked yet', f.kind)}${opt('gone', 'No longer there', f.kind)}</select>
  <select class="input" id="dayPart" aria-label="Time of day">${opt('any', 'Any time of day', f.dayPart)}${opt('morning', 'Morning (5–12)', f.dayPart)}${opt('afternoon', 'Afternoon (12–17)', f.dayPart)}${opt('evening', 'Evening (17–22)', f.dayPart)}${opt('night', 'Night (22–5)', f.dayPart)}</select>
  <select class="input" id="days" aria-label="Days">${opt('all', 'Every day', f.days)}${opt('weekdays', 'Weekdays', f.days)}${opt('weekends', 'Weekends', f.days)}</select>
  ${accountSelect(opt)}
  <input class="input" type="text" id="text" placeholder="Search title or channel" value="${esc(f.text)}" aria-label="Search">
  ${activeCount(f) ? '<button class="btn" id="clear">Clear filters</button>' : ''}
  <span class="muted star-note">${STAR} only TurboViewer can show this: it needs watch time it measured itself, or profiles you made.</span>`;
};

let lastView = '', lastTabs = '', lastFiltersHtml = '';
let pluginsOff: (() => void) | null = null;
// ---------- scroll guard (owner, rounds 12-14: "clicking anything snaps me back to the top") ----------
// The cause on the owner's browsers is not found (the page keeps its scroll in every sandbox test). So: a jump to the very top that comes right after a
// click, with no wheel, drag or scrolling key from the person, is undone. Only jumpTop() (a tab change, Home pressed again) may go to the top on purpose.
let allowJumpUntil = 0;
var jumpSeq = 0; // var: render() may run before this line does
function jumpTop(smooth = false): void { jumpSeq++; allowJumpUntil = performance.now() + 1200; window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' }); }
const guarded = new Map<Element, number>();
let guardUntil = 0;
/** What the last jump to the top was: which element scrolled, from where, the click before it and the last script call that scrolls or focuses (no page text). */
let lastJump = '', lastCall = '';
const tagOf = (el: unknown) => { const e = el as Element | null; if (!e || !e.tagName) return e === null ? '' : 'document'; return `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${typeof e.className === 'string' && e.className ? `.${e.className.trim().split(/\s+/).slice(0, 3).join('.')}` : ''}`; };
function traceScrollCalls(): void {
  const note = (what: string, el?: unknown) => { const st = (new Error().stack ?? '').split('\n').slice(2, 5).map((l) => l.trim().replace(/^at /, '').replace(/chrome-extension:\/\/[^/]+\//g, '').replace(/\?[^:)]*/g, '')).join(' < '); lastCall = `${what} ${tagOf(el)} @${Math.round(performance.now())} ${st}`.slice(0, 300); };
  const wrap = <T extends object>(proto: T, name: keyof T, label: string) => { const f = proto[name] as unknown as (...a: unknown[]) => unknown; if (typeof f !== 'function') return; (proto as Record<string, unknown>)[name as string] = function (this: unknown, ...a: unknown[]) { note(label, this); return f.apply(this, a); }; };
  wrap(window, 'scrollTo', 'window.scrollTo'); wrap(Element.prototype, 'scrollIntoView', 'scrollIntoView'); wrap(HTMLElement.prototype, 'focus', 'focus'); wrap(Element.prototype, 'scrollTo', 'el.scrollTo');
}
let lastClick = '';
function armScrollGuard(): void {
  traceScrollCalls();
  addEventListener('pointerdown', (e) => { lastClick = `${tagOf(e.target)} @${Math.round(performance.now())}`; }, true);
  const se = () => document.scrollingElement ?? document.documentElement;
  addEventListener('pointerdown', (e) => {
    if (e.target === document.documentElement) return; // a scrollbar
    guarded.clear(); guarded.set(se(), se().scrollTop);
    for (let el = e.target as Element | null; el; el = el.parentElement) if (el.scrollTop > 0) guarded.set(el, el.scrollTop);
    guardUntil = performance.now() + 1500;
  }, true);
  const stop = () => { guardUntil = 0; };
  addEventListener('wheel', stop, { capture: true, passive: true }); addEventListener('touchmove', stop, { capture: true, passive: true });
  addEventListener('keydown', (e) => { if (/^(Page(Up|Down)|Home|End|Arrow(Up|Down)| )$/.test(e.key) && !(e.target as Element)?.closest?.('input, textarea, select, [contenteditable]')) stop(); }, true);
  addEventListener('scroll', (e) => {
    const now = performance.now();
    if (now > guardUntil || now < allowJumpUntil) return;
    const el = e.target === document ? se() : e.target as Element;
    const was = guarded.get(el);
    if (was !== undefined && was > 40 && el.scrollTop < 8) { lastJump = `${tagOf(el)} ${Math.round(was)}->${Math.round(el.scrollTop)} @${Math.round(now)} after click ${lastClick}; last call: ${lastCall || 'none (layout, not a script)'}`.slice(0, 500); console.info('[TurboViewer] jump to top undone:', lastJump); setLookExtra('jump', lastJump); dbg('jump', lastJump); el.scrollTop = was; }
  }, true);
}
/** The address follows the tab, so a refresh comes back to it (owner: Home did not update the URL). Inside youtube.com the takeover page changes youtube's own address. */
let lastUrlTab = '';
function syncUrl(tab: string): void {
  if (tab === lastUrlTab) return;
  lastUrlTab = tab;
  setLookExtra('tab', tab);
  try {
    if (framed) toHost({ tvNav: tab });
    if (hosted) return; // youtube.com's address is host.ts' to change; a popstate here would also move YouTube's own page (its router listens)
    // the page's own address follows the tab everywhere (in the app and inside youtube.com too, where nobody sees it), and a
    // popstate tells plugins the page changed: the feedback toolbar keeps its marks per page (location.pathname + search)
    {
      const u = new URL(location.href); u.searchParams.set('tab', tab); if (tab !== 'plugins') u.searchParams.delete('plugin');
      window.history.replaceState(null, '', u);
      dispatchEvent(new PopStateEvent('popstate'));
    }
  } catch { /* no address to change */ }
}
let pendingRender = false;
/** The plugin system (plugins.js, src/extension/plugins-boot.ts), loaded after the page has drawn. */
type Plugins = typeof import('./plugins-boot.ts');
let plug: Plugins | null = null;
let plugLoad: Promise<Plugins | null> | null = null;
const plugins = (): Promise<Plugins | null> => (plugLoad ??= (import(/* the extension's own file */ extUrl('plugins.js')) as Promise<Plugins>)
  .then((m) => (plug = m)).catch((e: unknown) => { console.warn('[TurboViewer] plugins not loaded:', e); return null; }));
const dbg = (kind: string, data?: unknown) => plug?.dbg(kind, data);
(window as unknown as { __tvDbg?: typeof dbg }).__tvDbg = dbg; // the player and Shorts screens (same world on a computer) leave breadcrumbs through this
const pendingExtra: Record<string, string> = {};
const setLookExtra = (k: string, v: string) => { if (plug) plug.setLookExtra(k, v); else pendingExtra[k] = v; };
/**
 * Plugins (turboengine `plugins` module): the packaged ones load from the extension's own files, then every plugin that is switched
 * on starts. The feedback toolbar used to be built in (switch in Diagnostics, the diagnostics repository and token): those settings
 * move to the plugin's own storage once, so it comes back as it was.
 */
async function startPluginsNow(): Promise<void> {
  try {
    if (localStorage.getItem('turbo.plugin.feedback.token') === null) {
      const d = await getMeta<DiagSettings>('diag', DEFAULT_DIAG);
      if (d.token || d.toolbar) {
        localStorage.setItem('turbo.plugin.feedback.repo', JSON.stringify(d.repo || DEFAULT_DIAG.repo));
        localStorage.setItem('turbo.plugin.feedback.token', JSON.stringify(d.token ?? ''));
        localStorage.setItem('turbo.plugin.feedback.on', JSON.stringify(!!d.toolbar));
        if (d.toolbar) { const on = JSON.parse(localStorage.getItem('turbo.plugins.on') ?? '{}') as Record<string, boolean>; on.feedback = true; localStorage.setItem('turbo.plugins.on', JSON.stringify(on)); (await plugins())?.usePlugins.setState({ saved: on }); }
      }
    }
  } catch { /* storage refused: the plugin starts with its own defaults */ }
  const p = await plugins(); if (!p) return;
  for (const [k, v] of Object.entries(pendingExtra)) p.setLookExtra(k, v);
  await Promise.all([p.loadPackaged(), p.checkPluginHelper()]);
  p.startPlugins();
  void feedbackUnbundled(p);
}
/**
 * The feedback toolbar shipped inside TurboViewer until 2026-12-14; now it is downloaded (and updated) from Settings > Plugins like
 * any plugin. Someone who had it switched on gets it downloaded once, by itself, where downloads work (the app, or the extension with
 * the updater helper); otherwise it waits in Featured.
 */
async function feedbackUnbundled(p: Plugins): Promise<void> {
  const KEY = 'turboviewer.feedbackUnbundled';
  try {
    if (localStorage.getItem(KEY)) return;
    const st = p.usePlugins.getState();
    if (st.saved.feedback !== true || st.installed.some((i) => i.manifest.id === 'feedback')) { localStorage.setItem(KEY, '1'); return; }
    if (!p.downloadsAllowed()) return; // try again next start (the updater helper may arrive with an update)
    const r = await p.installPlugin('TurboNZL/turboengine-extras/Plugins/feedback-toolbar', { trusted: true });
    if (r.ok) { localStorage.setItem(KEY, '1'); await p.setPluginOn('feedback', true); }
  } catch { /* offline: next start */ }
}
/** A background refresh must not rebuild the page under someone typing: the box lost focus (diagnostics token, search, notes) and the page jumped (owner, desktop).
 *  The refresh is kept for when the field is left. */
function typingNow(): boolean {
  const a = document.activeElement as HTMLElement | null;
  return !!a && a.matches?.('input[type=text], input[type=search], input[type=password], input:not([type]), textarea') && !!a.closest('#view');
}

function render(): void {
  if (typingNow()) { pendingRender = true; return; }
  pendingRender = false;
  // the pairing code is shown by itself when Settings, General opens (it sat on the Data tab's condition after the card moved) (the helper is needed to listen for the phone)
  if (!embed && !coreOn && state.tab === 'app' && !nativeApp() && canUseHelper() && state.helper && !state.sync.qr && !state.sync.auto) { state.sync.auto = true; void showQr(); }
  // Keep the reader where they are: a background refresh (an update check, a new watch) used to rebuild the page and throw the scroll position away.
  const scrollY = window.scrollY, tabsEl = $('tabs'), tabsX = tabsEl.scrollLeft;
  // the in-page tabs of the screen that shows (Stats: Overview … History; Settings: This App, Data); Home and You have none
  const screen = screenOf(state.tab), subs = SUBTABS[screen] ?? [];
  if (state.tab !== 'plugins' && pluginsOff) { pluginsOff(); pluginsOff = null; }
  if (lastTab[screen] !== state.tab) dbg('tab', { tab: state.tab, screen });
  lastTab[screen] = state.tab;
  const tabsHtml = subs.map((id) => `<button role="tab" class="tab" data-tab="${id}" aria-selected="${state.tab === id || (id === 'yt' && state.tab === 'data')}">${TABS.find(([t]) => t === id)?.[1] ?? id}</button>`).join('');
  if (tabsHtml !== lastTabs) { tabsEl.innerHTML = tabsHtml; lastTabs = tabsHtml; }
  tabsEl.scrollLeft = tabsX;
  tabsEl.hidden = !subs.length;
  document.body.dataset.tab = state.tab; // Home and You show no app header (stats.css)
  syncUrl(state.tab);
  document.body.dataset.shell = screen;
  drawNav(screen);
  const hasData = state.all.length > 0, special = SETTINGS_TABS(state.tab) || state.tab === 'you' || state.tab === 'home' || state.tab === 'tw';
  $('filters').hidden = !hasData || special;
  // The filters bar is rebuilt only when its markup changed and no themed dropdown is open: rebuilding it while a menu was open detached the real <select> the menu
  // was about to change, so choosing "Shorts" did nothing (owner: "I can't even switch to Shorts").
  if (!$('filters').hidden && !$('filters').contains(document.activeElement) && !document.querySelector('.themed-select-menu')) {
    const fh = filtersHtml();
    if (fh !== lastFiltersHtml || !$('filters').children.length) { lastFiltersHtml = fh; $('filters').innerHTML = fh; themeSelects(); }
  }
  const now = Date.now(), f = state.filter;
  const view = $('view');
  if (screen !== 'stats') about = null;
  if (coreOn && state.tab === 'twitch') state.tab = 'tw'; // on the computer Twitch has its own page and nothing to set
  if (described()) { tabsEl.hidden = true; $('filters').hidden = true; lastView = ''; delete view.dataset.morph; drawDescribed(view, described()); return; }
  told?.close(); told = null;
  if (coreOn && state.tab === 'data' && !historyRead) void needHistory().then(render);
  let html: string;
  if (!hasData && !special) html = empty();
  else if (state.tab === 'you') html = youView(now);
  else if (state.tab === 'home') { drawHome(view); lastView = ''; return; }
  else if (state.tab === 'plugins') {
    // Settings > Plugins draws itself (plain DOM, plugin pages with the app's React) and is only mounted once per visit
    if (!pluginsOff || !view.querySelector('#tvPlugins')) {
      pluginsOff?.(); delete view.dataset.page; view.innerHTML = '<div id="tvPlugins"><div class="card"><p class="muted">Loading…</p></div></div>'; view.dataset.morph = 'plugins';
      let off: (() => void) | null = null, gone = false;
      pluginsOff = () => { gone = true; off?.(); };
      void plugins().then((p) => { const box = view.querySelector<HTMLElement>('#tvPlugins'); if (gone || !box) return; if (p) off = p.mountPluginsTab(box); else box.innerHTML = '<div class="card"><p class="bad">The plugins could not be loaded.</p></div>'; });
    }
    lastView = ''; return;
  }
  else {
    const s = state.tab === 'overview' || state.tab === 'top' || state.tab === 'activity' ? computeStats(applyKind(), filterRange(f, now), { minMs: f.minMs, now }) : null;
    html = updateBanner() + (state.tab === 'overview' ? overview(s!, now) : state.tab === 'top' ? top(s!) : state.tab === 'activity' ? activity(s!, now) : state.tab === 'insights' ? insightsTab(now) : state.tab === 'history' ? history(now) : state.tab === 'app' ? appTab() : state.tab === 'yt' ? ytTab() : state.tab === 'twitch' ? twitchTab() : state.tab === 'tw' ? twitchHome() : data());
  }
  if (loadError) html = `<div class="notice bad" role="status">${esc(loadError)}</div>` + html;
  // nothing changed: leave the page alone (no rebuild, no jump, and the engine's picker keeps its state)
  if (html === lastView) return;
  lastView = html;
  delete view.dataset.page;
  // the engine's picker keeps its own open state and selection: it is kept across renders instead of being re-created
  const keepPicker = state.tab === 'app' ? view.querySelector('turbo-themes-picker') : null;
  // Settings tabs: replace only the cards that changed, so a tap on a switch never rebuilds the page under the finger (owner, round 12: "always sends you back to the top")
  if (SETTINGS_TABS(state.tab) && view.dataset.morph === state.tab) morph(view, html);
  else view.innerHTML = html;
  view.dataset.morph = state.tab;
  if (keepPicker) { const p = view.querySelector('turbo-themes-picker'); if (p && p !== keepPicker) p.replaceWith(keepPicker); }
  if (SETTINGS_TABS(state.tab)) themeSelects();
  window.scrollTo(0, scrollY);
  // (round 22) not after a jump to the top that came after this render: a new screen used to be thrown back to the old screen's place, i.e. the bottom of You
  const seq = jumpSeq;
  requestAnimationFrame(() => { if (seq === jumpSeq && Math.abs(window.scrollY - scrollY) > 2) window.scrollTo(0, scrollY); });
}
/** Swaps only the top-level children of `el` whose HTML changed (the engine picker inside an unchanged card is left alone). */
function morph(el: HTMLElement, html: string): void {
  const t = document.createElement('template'); t.innerHTML = html;
  const next = [...t.content.childNodes], cur = [...el.childNodes];
  const key = (n: ChildNode) => (n.nodeType === 1 ? (n as Element).outerHTML : n.textContent ?? '');
  if (next.length !== cur.length) { el.replaceChildren(...next); return; }
  next.forEach((n, i) => { if (key(n) !== key(cur[i])) cur[i].replaceWith(n); });
}
/** The extension's side bar and tab bar (the engine's .bt-side/.bt-nav and .bt-tabbar/.bt-tab): built once, then only the chosen entry moves. */
function drawNav(screen: Screen): void {
  if (!inExtension()) return;
  const lit = videoUp() ? null : screen; // a video is none of these screens
  for (const [id, kind] of [['sideNav', 'nav'], ['tabbar', 'tab']] as const) {
    const box = $(id);
    if (!box.querySelector('[data-screen]')) { box.insertAdjacentHTML('beforeend', navItems(kind, lit)); placeIndicator(box); }
    else setActive(box, lit);
  }
}
const applyKind = () => filterWatches(visible(), { ...state.filter, range: 'all', minMs: 0 }); // the range and length are applied inside computeStats

function refreshFilters(): void { lastFiltersHtml = filtersHtml(); $('filters').innerHTML = lastFiltersHtml; themeSelects(); }

// ---------- actions ----------
/** Imports, restores and deletes change the whole stored history, so they run one at a time (two at once would overwrite each other). */
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(fn: () => Promise<T>): Promise<T> => { const go = async () => { await needHistory(); return fn(); }, p = queue.then(go, go).finally(pokeSafety); queue = p.catch(() => undefined); return p; };
/** Tells the background script the history changed, so it refreshes the safety copy a minute later. */
function pokeSafety(): void { try { const a = (globalThis as unknown as { browser?: { runtime?: { sendMessage?: (m: unknown) => unknown } }; chrome?: { runtime?: { sendMessage?: (m: unknown) => unknown } } }); void (a.browser ?? a.chrome)?.runtime?.sendMessage?.({ type: 'mirror-soon' }); } catch { /* no extension API */ } }

const notice = (kind: 'ok' | 'bad', text: string) => { state.notice = { kind, text }; render(); };
const download = (name: string, obj: unknown) => {
  const app = (globalThis as unknown as { TVNative?: { saveText?: (n: string, t: string) => void } }).TVNative;
  if (app?.saveText) { app.saveText(name, JSON.stringify(obj)); return; } // a WebView cannot save a blob: the app opens its own save dialog
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };

const applyChanged = async (changed: Watch[]) => {
  if (!changed.length) return;
  await putWatches(changed);
  const by = new Map(changed.map((w) => [w.id, w]));
  state.all = state.all.map((w) => by.get(w.id) ?? w);
};

/** Renames one account, or assigns the unassigned watches to one ("" is the unassigned group). Files that carried the old name follow. */
const renameAccount = (from: string, to: string) => serial(async () => {
  const name = cleanAccount(to);
  await applyChanged(reassign(state.all, (w) => (w.account ?? '') === from, name));
  if (state.profiles.includes(from)) { state.profiles = [...new Set(state.profiles.map((x) => (x === from ? name : x)).filter(Boolean))]; await setMeta('profiles', state.profiles); }
  if (from && state.account === from) { state.account = name; await setMeta('account', name); }
  state.imports = state.imports.map((i) => ((i.account ?? '') === from ? { ...i, account: name } : i));
  await saveImports(); render();
});

const assignFile = (groupId: string, to: string) => serial(async () => {
  let name = to;
  if (to === '~new') { name = prompt('Name the new profile (for example Main or Work):') ?? ''; if (!cleanAccount(name)) { render(); return; } }
  name = cleanAccount(name);
  await applyChanged(reassign(state.all, (w) => groupOf(w) === groupId, name));
  if (!state.profiles.includes(name) && name) { state.profiles = [...state.profiles, name]; await setMeta('profiles', state.profiles); }
  if (groupId === RECORDED_ID) { state.account = name; await setMeta('account', name); } // new watches from this device follow the recorded group's profile
  if (groupId !== RECORDED_ID) {
    if (!state.imports.some((i) => i.id === groupId) && groupId === LEGACY_ID) state.imports = upsertImport(state.imports, { id: LEGACY_ID, name: 'Earlier imports (file not recorded)', at: 0, kind: 'takeout' });
    state.imports = state.imports.map((i) => (i.id === groupId ? { ...i, account: name } : i));
    await saveImports();
  }
  render();
});

const importTakeout = (files: FileList) => serial(async () => {
  const lines: string[] = [];
  try {
    for (const file of files) {
      const id = importIdFor(file.name, file.size);
      const json = JSON.parse(await file.text());
      const r = parseTakeout(json, undefined, id);
      const have = new Set(state.all.map((w) => w.id)), m = mergeWatches(state.all, r.watches);
      await putWatches(m.merged.filter((w) => !have.has(w.id)));
      state.all = m.merged;
      const old = state.imports.find((i) => i.id === id);
      state.imports = upsertImport(state.imports, { id, name: file.name, at: Date.now(), kind: 'takeout', ...(old?.account ? { account: old.account } : {}) });
      await saveImports();
      const skipped = r.skipped.ads + r.skipped.noVideo + r.skipped.other;
      await heal();
      lines.push(`${file.name}: ${r.watches.length} watches, ${m.added} new${skipped ? `, ${skipped} ads/removed/posts skipped` : ''}`);
    }
    notice('ok', `Read ${lines.join(' · ')}. Pick a profile for each file under Your history.`);
  } catch (e) { notice('bad', (e as Error).message); }
});

const restore = (file: File) => serial(async () => {
  try {
    let json: unknown = JSON.parse(await file.text());
    if ((json as Sealed)?.format === 'turboviewer-sealed') {
      const pass = prompt('This backup is encrypted. Passphrase:');
      if (pass === null) return;
      json = await unseal(json as Sealed, pass);
    }
    const { watches, imports, dropped } = parseBackup(json), have = new Set(state.all.map((w) => w.id)), m = mergeWatches(state.all, watches);
    await putWatches(m.merged.filter((w) => !have.has(w.id)));
    state.all = m.merged;
    state.imports = mergeImports(state.imports, imports); await saveImports(); await heal();
    notice('ok', `Restored: ${m.added} new watches added${dropped ? `, ${dropped} unreadable entries ignored` : ''}.`);
  } catch (e) { notice('bad', (e as Error).message); }
});

lookDefaults.ownPlayer = true; // TurboViewer's player unless switched off: the app since round 15, the extension since round 18 (owner: "seamless, not just an overlay")
/** Saves the look and tells the open youtube.com tabs to apply it now: they read it on load and when the tab comes back, which never
 *  happens while Settings is open over youtube.com in the same tab (owner 2026-12-14: caption fonts "did nothing"). */
const saveLook = async () => {
  await setMeta('look', state.look);
  try { const a = (globalThis as unknown as { browser?: { runtime?: { sendMessage?: (m: unknown) => unknown } }; chrome?: { runtime?: { sendMessage?: (m: unknown) => unknown } } }); void Promise.resolve((a.browser ?? a.chrome)?.runtime?.sendMessage?.({ type: 'look-changed' })).catch(() => undefined); } catch { /* the app applies the look itself */ }
};

/** A switch was flipped. */
async function toggled(id: string, on: boolean): Promise<void> {
  if (id === 'autoUpdate') { state.autoUpdate = on; await setMeta('autoUpdate', on); }
  else if (id === 'channelPics') { state.channelPics = on; await setMeta('channelPics', on); render(); }
  else if (id === 'thumbs') { state.thumbs = on; await setMeta('thumbs', on); }
  else if (id === 'entry-youtube' || id === 'entry-twitch') (globalThis as unknown as { TVNative?: { setEntry?: (n: string, on: boolean) => void } }).TVNative?.setEntry?.(id.slice(6), on);
  else if (id === 'safetyOn') { state.safetyOn = on; await setMeta('safetyCopy', on); }
  else if (id === 'twAlerts') await setTwAlerts(on);
  else if (id.startsWith('flag-')) { const k = id.slice(5); if (k in state.appFlags) { state.appFlags[k] = on; await setMeta(k, on); appNative()?.setFlag?.(k, on); } }
  else if (id === 'pipOn') appNative()?.setPipAuto?.(on);
  else if (id === 'adsOn') appNative()?.setAdsBlocked?.(on);
  else if (id.startsWith('capown-')) { const k = id.slice(7) as CaptionKey, c = state.look.captions; if (CAPTION_KEYS.includes(k)) { c.own[k] = on; if (!on) (c as unknown as Record<string, unknown>)[k] = DEFAULT_CAPTIONS[k]; await saveLook(); render(); } }
  else if (id === 'lk-player') { state.look.ownPlayer = on; state.look.playerChosen = true; await saveLook(); }
  else if (id === 'lk-page') { state.look.page = on ? 'app' : 'off'; await saveLook(); }
}

/** A caption choice (font, edge, colours, opacity, size). */
async function setCaption(k: string, v: string): Promise<void> {
  const c = state.look.captions;
  if (k === 'quality') { state.look.quality = v; await saveLook(); render(); return; }
  if (k === 'nav') { wearNav(v); await setMeta('nav', v); render(); return; }
  if (k === 'opens') { if (v === 'settings' || v === 'youtube' || v === 'twitch') { state.opens = v; await setMeta('opens', v); render(); } return; }
  if (CAPTION_KEYS.includes(k as CaptionKey)) c.own[k as CaptionKey] = true; // changing a setting turns its override on
  if (k === 'size' || k === 'bgOpacity') (c as unknown as Record<string, number>)[k] = Number(v);
  else if (k === 'font' || k === 'edge' || k === 'color' || k === 'bg') (c as unknown as Record<string, string>)[k] = v;
  else return;
  state.look = normalizeLook(state.look);
  await saveLook(); render();
}

/** The engine theme on this page, as colours YouTube's page and the app's dock can use: stored in the look whenever it changes. */
async function themeChanged(t: ThemeTokens): Promise<void> {
  if (JSON.stringify(t) === JSON.stringify(state.look.theme)) return;
  state.look.theme = t;
  await saveLook();
}

function wire(): void {
  // hover previews on Home's cards (a mouse only; the phone has no hover)
  wirePreviews(document.body, { enabled: () => state.tab === 'home' && !nativeApp(), save: (p) => { void setMeta('previewProbe', p); }, load: () => getMeta<PreviewProbe | null>('previewProbe', null) });
  document.addEventListener('submit', (e) => {
    const f = (e.target as HTMLElement).closest<HTMLFormElement>('#tvSearch'); if (!f) return;
    e.preventDefault();
    const q = String(new FormData(f).get('q') || '').trim().slice(0, 200); try { appNative()?.event?.(JSON.stringify({ e: 'search-submit', len: q.length })); } catch { /* not in the app */ } if (!q) return;
    const path = `/results?search_query=${encodeURIComponent(q)}`;
    (f.querySelector('input') as HTMLInputElement | null)?.blur();
    videoToCorner();
    if (openSearch(q)) return;
    openYoutube(path);
  });
  armScrollGuard();
  // theme picker taps: what was tapped (its index among the tiles/swatches) and what the page ended up wearing, so a tap that lands on the neighbour shows in the report
  document.addEventListener('pointerup', (e) => {
    const t = (e.target as HTMLElement | null)?.closest?.('.tt-tile, .tt-swatch'); if (!t) return;
    const all = [...t.parentElement!.children]; const idx = all.indexOf(t); const kind = t.classList.contains('tt-tile') ? 'ui' : 'colour';
    const r = document.documentElement; const before = `${r.dataset.ui}/${r.dataset.theme}/${r.dataset.mode ?? ''}`;
    setTimeout(() => ev({ e: 'picker-tap', kind, idx, of: all.length, before, after: `${r.dataset.ui}/${r.dataset.theme}/${r.dataset.mode ?? ''}`, y: Math.round(window.scrollY) }), 600);
  }, true);
  // In the app a tap on a text field must take the focus from the hidden YouTube view and open the keyboard
  let focusAt = 0;
  const ev = (o: Record<string, unknown>) => { try { appNative()?.event?.(JSON.stringify(o)); } catch { /* not in the app */ } };
  document.addEventListener('focusin', (e) => { if ((e.target as HTMLElement | null)?.matches?.('input[type=text], input[type=search], input[type=password], textarea')) { focusAt = Date.now(); ev({ e: 'field-focus', tab: state.tab }); appNative()?.showKeyboard?.(); } });
  document.addEventListener('focusout', () => { if (pendingRender) setTimeout(() => { if (pendingRender && !typingNow()) render(); }, 60); });
  document.addEventListener('focusout', (e) => { if (focusAt && (e.target as HTMLElement | null)?.matches?.('input[type=text], input[type=search], input[type=password], textarea')) { const ms = Date.now() - focusAt; if (ms < 1500) ev({ e: 'field-blur-quick', ms, tab: state.tab }); focusAt = 0; } });
  // a tap on the search field itself: focus it by hand too (some WebViews only show the keyboard for a focus the page asks for)
  document.addEventListener('pointerup', (e) => { const f = (e.target as HTMLElement | null)?.closest?.('.tv-search'); const i = f?.querySelector('input'); if (i && document.activeElement !== i) { ev({ e: 'search-tap' }); i.focus(); } });
  document.addEventListener('change', (e) => { const t = e.target as HTMLInputElement | null; if (t?.matches?.('input[role=switch]') && t.id) void toggled(t.id, t.checked); });
  // (16 Dec, owner) recording can be switched off; the background (extension) and the app's recorder bridge read the same setting
  document.addEventListener('change', (e) => { const t = e.target as HTMLInputElement | null; if (!t?.matches?.('[data-record-off]')) return; recordOff = !t.checked; void setMeta('recordOff', recordOff).then(render); });
  document.addEventListener('click', async (e) => {
    const sw = (e.target as HTMLElement).closest<HTMLElement>('[role=switch]');
    if (sw?.id) return; // handled by the change event below (a click can arrive twice from the engine's glass switch)
    // caption size by buttons, not a slider: a slider changed size when a finger scrolled past it on the phone (owner, round 12)
    const cs = (e.target as HTMLElement).closest<HTMLElement>('[data-capstep]');
    if (cs) { const c = state.look.captions; await setCaption('size', String(Math.min(CAPTION_SIZES.max, Math.max(CAPTION_SIZES.min, c.size + Number(cs.dataset.capstep) * CAPTION_SIZES.step)))); render(); return; }
    const ch = (e.target as HTMLElement).closest<HTMLElement>('[data-choice]');
    if (ch) { await setCaption(ch.dataset.choice!, ch.dataset.v!); return; }
    // a card's ⋮ menu: it sits inside the card, so it is looked at before the card's own click opens the video
    const more = (e.target as HTMLElement).closest<HTMLElement>('[data-more]');
    if (more) { e.preventDefault(); e.stopPropagation(); openCardMenu(more); return; }
    const mi = (e.target as HTMLElement).closest<HTMLElement>('[data-mi]');
    if (mi) { cardAction(mi.dataset.mi!, mi.dataset.id!, mi.dataset.mk!); return; }
    if (cardMenu && !cardMenu.contains(e.target as Node)) closeCardMenu();
    const cp = (e.target as HTMLElement).closest<HTMLElement>('[data-chpic]');
    if (cp) void pictureFor(cp.dataset.chpic!); // the link still opens the channel
    { const pa = (e.target as HTMLElement).closest<HTMLElement>('[data-pack-add]'), pd = (e.target as HTMLElement).closest<HTMLElement>('[data-pack-drop]');
      if (pa) { packs.input = (document.getElementById('packIn') as HTMLInputElement | null)?.value.trim() ?? ''; await packAdd(packs.input); return; }
      if (pd) { packs.msg = themes.packs.remove(pd.dataset.packDrop!) ? 'Removed.' : 'It was not there any more.'; render(); return; } }
    if ((e.target as HTMLElement).closest('[data-list-back]')) { closeList(); return; }
    { const lm = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-list-more]'); if (lm) { lm.textContent = 'Loading…'; lm.disabled = true; const nat = appNative(); if (nat) nat.listMore?.(); else if (list) askList('more'); setTimeout(() => { if (lm.isConnected && lm.disabled) { lm.textContent = 'Nothing new yet. Try again'; lm.disabled = false; } }, 8000); return; } }
    const si = (e.target as HTMLElement).closest<HTMLElement>('[data-signin]');
    if (si) { signIn(si.dataset.signin!); return; }
    const ab = (e.target as HTMLElement).closest<HTMLElement>('[data-acct]');
    if (ab) { e.preventDefault(); toggleAcctMenu(ab); return; }
    if (acctMenu && !acctMenu.contains(e.target as Node) && !e.composedPath().some((x) => (x as HTMLElement).id === 'bell')) closeAcctMenu(); // the bell over a video opens and closes it itself
    const two = (e.target as HTMLElement).closest<HTMLElement>('[data-twopen]');
    if (two) { e.preventDefault(); openTwitchChannel(two.dataset.twopen!); return; }
    const twc = (e.target as HTMLElement).closest<HTMLElement>('[data-twchat]');
    if (twc) { state.twChat.login = twc.dataset.twchat!; const inp = document.getElementById('twChatIn') as HTMLInputElement | null; if (inp) inp.value = twc.dataset.twchat!; startChat(); return; }
    if ((e.target as HTMLElement).closest('[data-twlive-reload]')) { loadTwLive(true); render(); return; }
    if ((e.target as HTMLElement).closest('[data-notes-reload]')) { loadNotes(true); fillAcctMenu(); return; }
    if ((e.target as HTMLElement).closest('[data-yhist-reload]')) { loadYtHistory(true); render(); return; }
    const nb = (e.target as HTMLElement).closest<HTMLElement>('[data-note-read],[data-note-hide]');
    if (nb) { e.preventDefault(); e.stopPropagation(); const x = notes.items[Number(nb.dataset.noteRead ?? nb.dataset.noteHide)]; if (x) noteAct(x, nb.dataset.noteRead !== undefined ? 'read' : 'hide'); fillAcctMenu(); return; }
    if ((e.target as HTMLElement).closest('[data-notes-allread]')) { notes.items.filter((x) => !x.read && x.rd).forEach((x) => noteAct(x, 'read')); fillAcctMenu(); return; }
    { const nl = (e.target as HTMLElement).closest<HTMLElement>('.note-link[data-ni]'); const x = nl ? notes.items[Number(nl.dataset.ni)] : null; if (x && !x.read && x.rd) noteAct(x, 'read'); } // opening one marks it read, as on YouTube
    // (16 Dec) inside youtube.com a YouTube link opens in this tab, the way YouTube's own links do (owner: a channel in a list opened a new tab)
    const ext = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[target=_blank][href^="https://www.youtube.com/"]');
    if (ext && hosted && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) { e.preventDefault(); const u = new URL(ext.href); openPath(u.pathname + u.search); return; }
    const yl = (e.target as HTMLElement).closest<HTMLElement>('[data-yt]');
    if (yl) {
      e.preventDefault();
      closeAcctMenu();
      const path = yl.dataset.yt!;
      if (path === '/feed/history' && yl.classList.contains('you-link')) { (window as unknown as { __tvTab?: (t: string) => void }).__tvTab?.('history'); return; } // (16 Dec, owner) History is ours, with YouTube's merged in
      if (yl.hasAttribute('data-list-yt')) { if (appNative()) appNative()!.openInBrowser?.(path); else openYoutube(path); return; } // our list failed: the person asked for YouTube's
      openPath(path, yl.closest('.feed-card') && path.startsWith('/playlist') ? yl.querySelector('.feed-t')?.textContent?.trim() ?? '' : CHANNEL_PATH.test(path) && (yl.tagName === 'A' || yl.classList.contains('feed-ch')) ? yl.textContent?.trim() ?? '' : '');
      return;
    }
    // the app shell's entries (extension): a screen of this page, or YouTube's Shorts in a new tab
    const nav = (e.target as HTMLElement).closest<HTMLElement>('.tv-nav[data-screen], .tv-tab[data-screen]');
    if (nav) {
      const s = nav.dataset.screen as Screen;
      if (s !== 'shorts' && videoToCorner() && s === 'home') return; // Home is what shows round the corner player: not asked for again
      goScreen(s); return;
    }
    // the extension's Home: YouTube's Home is read only after the person allowed it (Firefox asks; permissions.request needs this click, before any await)
    if ((e.target as HTMLElement).closest('#feedAllow')) { void allowYoutube(); return; }
    if ((e.target as HTMLElement).closest('#findPics')) { void findPictures(); return; }
    if ((e.target as HTMLElement).closest('#picsStop')) { picsFix.stop = true; return; }
    if ((e.target as HTMLElement).closest('#findShorts')) { void findShorts(); return; }
    if ((e.target as HTMLElement).closest('#shortsStop')) { shortsFix.stop = true; return; }
    if ((e.target as HTMLElement).closest('#feedRetry')) { state.feed = null; void fetchHomeExt(); return; }
    const fb = (e.target as HTMLElement).closest<HTMLElement>('#feedMore,#feedReload');
    if (fb) { if (fb.id === 'feedMore') { const b = fb as HTMLButtonElement; b.textContent = 'Loading…'; b.disabled = true; b.dataset.busy = String(state.feed?.cards.length ?? 0); setTimeout(() => { if (b.disabled) { b.textContent = 'Nothing new yet. Try again'; b.disabled = false; } }, 8000); /* (16 Dec) it used to go back to "Load more" silently, which looked broken */ homeMoreAt = Date.now(); homeTries = 0; const up = upNextMore(); if (upNextFresh().length < 12) (window as unknown as { __tvUpNextMore?: () => void }).__tvUpNextMore?.(); /* (24 Dec) and more of Up next for the next time */ if (up) { b.textContent = 'Load more'; b.disabled = false; } else if (framed) toHost({ tvHomeMore: 1 }); else appNative()?.feedMore?.(); } else { state.feed = null; render(); appNative()?.feedReload?.(); } return; }
    const t = (e.target as HTMLElement).closest<HTMLElement>('#syncFind,#qrScan,#qrShow,#qrStop,#pairAccept,#pairDecline,#askYes,#askNo,#twChatGo,#twChatStop,[data-phone],[data-peer-sync],[data-peer-forget],#safetyRestore,#syncServe,#syncStop,#syncNow,#updCheck,#updNow,#updCopy,#updRetry,#updApk,#updPick,#updInstall,[data-tab],[data-go],[data-kind],[data-by],[data-metric],[data-del],[data-imp-hide],[data-imp-del],[data-acctdel],#lk-reset-cap,#acctAdd,#more,#export,#exportEnc,#wipe,#clear');
    // <body data-tab=…> (set for the CSS) matched [data-tab], so a click on anything unhandled switched to the current tab, scrolled to the top and moved focus (owner: "clicking anything snaps me to the top")
    if (!t || t === document.body || t === document.documentElement) return;
    const d = t.dataset;
    if (t.id === 'safetyRestore') {
      state.notice = { kind: 'ok', text: 'Reading the safety copy…' }; render();
      const b = await readSafetyCopy();
      if (!b) return notice('bad', 'The safety copy could not be read.');
      await serial(async () => {
        const { watches, imports } = parseBackup(b), have = new Set(state.all.map((w) => w.id)), m = mergeWatches(state.all, watches);
        await putWatches(m.merged.filter((w) => !have.has(w.id))); state.all = m.merged;
        state.imports = mergeImports(state.imports, imports); await saveImports(); await heal();
        state.notice = { kind: 'ok', text: `Restored ${m.added} watches from the safety copy.` };
      });
      render(); return;
    }
    if (t.id === 'twChatGo') { startChat(); return; }
    if (t.id === 'twChatStop') { state.twChat.h?.stop(); state.twChat.h = null; render(); return; }
    if (t.id === 'syncFind') { await searchPhones(); return; }
    if (t.id === 'qrShow') { await showQr(); return; }
    if (t.id === 'pairAccept') { await acceptPairing(); return; }
    if (t.id === 'pairDecline') { state.sync.pending = null; state.sync.msg = 'Declined: nothing was merged.'; render(); return; }
    if (t.id === 'qrScan') { await scanCode(); return; }
    if (t.id === 'qrStop') { state.sync.qr?.stop(); state.sync.qr = null; state.sync.msg = ''; render(); return; }
    if (d.phone) { state.sync.addrIn = d.phone; await askPair(); return; } // round 23: picking a found device asks it to pair (it used to only fill the address)
    if (d.peerForget !== undefined) { const gone = state.paired[Number(d.peerForget)]; state.paired = (await getPeers()).filter((x) => !(gone && (gone.id ? x.id === gone.id : x.name === gone.name))); await setPeers(state.paired); await linkOpen(); render(); return; }
    if (d.peerSync !== undefined) { const p = state.paired[Number(d.peerSync)]; if (p?.id && p.key) await syncNow(p); return; }
    if (t.id === 'syncServe') { await phoneSyncStart(); return; }
    if (t.id === 'syncStop') { syncNative()?.syncStop?.(); clearInterval(syncTimer); Object.assign(state.sync, { code: '', msg: '' }); render(); return; }
    if (t.id === 'syncNow') { await askPair(); return; }
    if (t.id === 'askYes' || t.id === 'askNo') { if (syncNative()) syncNative()!.syncAnswer?.(t.id === 'askYes'); else state.sync.reply?.(t.id === 'askYes'); state.sync.asking = ''; state.sync.msg = t.id === 'askYes' ? 'Accepted. Syncing…' : 'Declined: nothing was shared.'; render(); return; }
    if (d.tab || d.go) { state.tab = (d.tab ?? d.go) as Tab; state.notice = null; render(); jumpTop(); $('view').focus({ preventScroll: true }); if (d.anchor) document.getElementById(d.anchor)?.scrollIntoView({ block: 'start' }); }
    else if (d.kind) { state.top.kind = d.kind as 'channels' | 'videos' | 'categories'; render(); }
    else if (d.by) { state.top.by = d.by as 'plays' | 'ms'; render(); }
    else if (d.impHide) {
      if (d.impHide === LEGACY_ID && !state.imports.some((i) => i.id === LEGACY_ID)) state.imports = upsertImport(state.imports, { id: LEGACY_ID, name: 'Earlier imports (file not recorded)', at: 0, kind: 'takeout' });
      state.imports = state.imports.map((i) => (i.id === d.impHide ? { ...i, hidden: !i.hidden } : i)); await saveImports(); render();
    }
    else if (d.acctdel !== undefined) {
      const n = state.all.filter((w) => (w.account ?? '') === d.acctdel).length;
      if (confirm(`Delete the ${n} watches of the profile "${d.acctdel}"? This cannot be undone.`)) {
        await serial(async () => { await removeWatches(state.all.filter((w) => (w.account ?? '') === d.acctdel).map((w) => w.id)); state.all = state.all.filter((w) => (w.account ?? '') !== d.acctdel); if (state.filter.account === d.acctdel) state.filter.account = 'all'; state.profiles = state.profiles.filter((x) => x !== d.acctdel); await setMeta('profiles', state.profiles); });
        notice('ok', `Deleted the profile "${d.acctdel}" and its ${n} watches.`);
      }
    }
    else if (t.id === 'acctAdd') {
      const n = cleanAccount(prompt('Name the new profile (for example Main or Work):') ?? '');
      if (n && !state.profiles.includes(n)) { state.profiles = [...state.profiles, n]; await setMeta('profiles', state.profiles); render(); }
    }
    else if (t.id === 'lk-reset-cap') { state.look.captions = { ...DEFAULT_CAPTIONS, own: { ...DEFAULT_CAPTIONS.own } }; await saveLook(); render(); }
    else if (d.impDel) {
      const g = groupImports(state.all, state.imports).find((x) => x.id === d.impDel);
      if (g && confirm(`Remove ${g.count} watches that came from "${g.name}"? Watches the extension recorded are not touched.`)) {
        await serial(async () => { const r = removeImport(state.all, state.imports, d.impDel!); await removeWatches(state.all.filter((w) => groupOf(w) === d.impDel).map((w) => w.id)); state.all = r.watches; state.imports = r.infos; await saveImports(); });
        notice('ok', `Removed the file "${g.name}" and its ${g.count} watches.`);
      }
    }
    else if (t.id === 'updCheck') { state.updateBusy = true; state.updateMsg = 'Checking…'; render(); state.update = await checkNow(); state.updateBusy = false; state.updateMsg = state.update.error ? '' : isUpdate(state.update) ? '' : 'You are up to date.'; render(); }
    else if (t.id === 'updNow' && isUpdate(state.update)) { state.updateBusy = true; state.updateProblem = ''; render(); try { await installViaHelper((m) => { state.updateMsg = m; render(); }); } catch (err) { state.updateMsg = (err as Error).message; } state.updateBusy = false; render(); }
    else if (t.id === 'updCopy' && isUpdate(state.update)) { try { await navigator.clipboard.writeText(installCommand(state.update.latest)); state.copied = true; } catch { state.updateMsg = 'Copying was blocked: select the command and copy it.'; } render(); }
    else if (t.id === 'updRetry') { state.updateMsg = 'Looking for the helper…'; render(); state.helper = await helperInfo(); state.updateMsg = state.helper ? '' : 'The helper was not found. Run the command, then restart the browser if it still is not found.'; render(); }
    else if (t.id === 'updApk' && isUpdate(state.update) && state.update.latest.apkUrl) { state.updateMsg = 'Downloading… Android will ask you to confirm the install when it is ready.'; render(); nativeApp()!.installUpdate(state.update.latest.apkUrl); }
    else if (t.id === 'updPick') { try { await pickFolder(); state.folder = await storedFolderName(); state.updateMsg = ''; } catch (err) { if ((err as Error).name !== 'AbortError') state.updateMsg = (err as Error).message; } render(); }
    else if (t.id === 'updInstall' && isUpdate(state.update)) {
      state.updateBusy = true; render();
      try { await installUpdate(state.update.latest, (m) => { state.updateMsg = m; render(); }); } catch (err) { state.updateMsg = (err as Error).message; state.updateBusy = false; render(); }
    }
    else if (d.metric) { state.metric = d.metric as 'plays' | 'ms'; render(); }
    else if (d.del) {
      const w = state.all.find((x) => x.id === d.del);
      if (!confirm(`Delete this watch?\n\n${w ? `${w.title} · ${w.channel}\n${humanDateTime(w.ts)}` : ''}\n\nIt is removed from your history on this device. A backup you made earlier still has it.`)) return;
      await serial(async () => { await removeWatches([d.del!]); state.all = state.all.filter((w) => w.id !== d.del); }); render();
    }
    else if (t.id === 'more') { state.historyLimit += 200; render(); }
    else if (t.id === 'clear') { state.filter = { ...DEFAULT_FILTER, range: state.filter.range, minMs: state.filter.minMs }; await saveFilter(); refreshFilters(); render(); }
    else if (t.id === 'export') download(`turboviewer-backup-${fileDate(Date.now())}.json`, makeBackup(state.all, Date.now(), state.imports));
    else if (t.id === 'exportEnc') {
      const pass = ($('pass') as HTMLInputElement).value;
      if (pass.length < 8) return notice('bad', 'Choose a passphrase of at least 8 characters.');
      download(`turboviewer-backup-${fileDate(Date.now())}.sealed.json`, await seal(makeBackup(state.all, Date.now(), state.imports), pass));
    } else if (t.id === 'wipe') {
      if (confirm('Delete every stored watch on this device? Export a backup first if you want to keep it.')) { await serial(async () => { await clearWatches(); state.all = []; state.imports = []; await saveImports(); }); notice('ok', 'All history deleted.'); }
    }
  });
  document.addEventListener('change', async (e) => {
    const el = e.target as HTMLInputElement & HTMLSelectElement, id = el.id, f = state.filter;
    if (id === 'takeout' && el.files?.length) { await importTakeout(el.files); el.value = ''; return; }
    if (id === 'restore' && el.files?.[0]) { await restore(el.files[0]); el.value = ''; return; }
    if (id === 'account' && el.closest('#filters')) { f.account = el.value; await saveFilter(); refreshFilters(); render(); return; }
    if (id === 'lk-size') { await setCaption('size', el.value); return; }
    if (id === 'acctLabel') { state.account = cleanAccount(el.value); await setMeta('account', state.account); return; }
    if (el.dataset?.acct !== undefined) { await renameAccount(el.dataset.acct, el.value); return; }
    if (el.dataset?.impacct !== undefined) { await assignFile(el.dataset.impacct, el.value); return; }
    if (id === 'syncAddr') { state.sync.addrIn = el.value; return; }
    if (id === 'syncCode') { state.sync.codeIn = el.value; return; }
    if (id === 'device') { state.device = el.value.trim() || defaultDevice(); await setMeta('device', state.device); return; }
    if (id === 'range') f.range = el.value as Filter['range'];
    else if (id === 'from') f.from = el.value; else if (id === 'to') f.to = el.value;
    else if (id === 'minMs') f.minMs = Number(el.value);
    else if (id === 'kind') f.kind = el.value as Filter['kind'];
    else if (id === 'platform') f.platform = el.value as Filter['platform'];
    else if (id === 'dayPart') f.dayPart = el.value as Filter['dayPart'];
    else if (id === 'days') f.days = el.value as Filter['days'];
    else return;
    await saveFilter(); refreshFilters(); render();
  });
  let timer = 0;
  document.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.id === 'lk-size') { // live while dragging: the sample and the label follow, the setting is saved on change
      const v = Number(el.value), s = $('capSample'), l = $('lk-size-v');
      el.style.setProperty('--p', `${Math.round(((v - CAPTION_SIZES.min) / (CAPTION_SIZES.max - CAPTION_SIZES.min)) * 100)}%`);
      if (s) s.style.fontSize = `${Math.round(16 * v / 100)}px`;
      if (l) l.textContent = `${v}%`;
      return;
    }
    if (el.id !== 'text') return;
    state.filter.text = el.value; clearTimeout(timer);
    timer = window.setTimeout(async () => { await saveFilter(); render(); }, 200);
  });
}

(async () => {
  // round 12: the extension has no page of its own any more; opened directly, it moves to youtube.com, where host.ts shows it (`direct=1` is for tests)
  if (inExtension() && !framed && !new URLSearchParams(location.search).has('direct') && /^chrome-extension:$/.test(location.protocol)) {
    location.replace(`https://www.youtube.com/feed/you?tvtab=${encodeURIComponent(state.tab)}`); return;
  }
  // tell the youtube.com page that holds this frame how far it got (host.ts shows a way out when it hears nothing)
  const tell = (stage: string) => { if (framed) try { toHost({ tv: stage }); } catch { /* ignore */ } };
  tell('started');
  // the page inside youtube.com drew nothing visible on the owner's laptop with no error (round 13): measure its layout (sizes, display,
  // visibility, opacity, child counts; never text) and hand it to host.ts, which stores it through the background for the next report.
  // Sent at start (before anything is awaited) and after loading, so even a page that hangs leaves a trace.
  const sendProbe = (when: string) => {
    if (!framed) return;
    try {
      const one = (sel: string): Record<string, unknown> => {
        const el = document.querySelector<HTMLElement>(sel); if (!el) return { e: 'frame-layout', when, el: sel.replace(/[^\w.-]/g, ''), found: false };
        const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
        return { e: 'frame-layout', when, el: sel.replace(/[^\w.-]/g, ''), found: true, w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top), display: cs.display, visibility: cs.visibility, opacity: Number(cs.opacity), kids: el.children.length, textLen: (el.textContent || '').length, overflow: cs.overflow, position: cs.position };
      };
      const probe = [{ e: 'frame-window', when, iw: innerWidth, ih: innerHeight, tab: state.tab, feedState: String(state.feedState || 'none'), bodyClasses: document.body.className.replace(/[^\w .-]/g, '').slice(0, 60), loadError: !!loadError, ready: document.readyState },
        ...['html', 'body', '.tv-frame', '.tv-sidewrap', '.tv-pane', 'header.top', 'main', '#view', '#feedBody', '.tv-tabbar'].map(one)];
      toHost({ tvProbe: probe });
    } catch { /* never break the page for a measurement */ }
  };
  sendProbe('start');
  window.addEventListener('error', (e) => tell(`error: ${String(e.message).slice(0, 160)}`));
  window.addEventListener('unhandledrejection', (e) => tell(`error: ${String((e as PromiseRejectionEvent).reason).slice(0, 160)}`));
  if (inExtension()) { document.body.classList.add('tv-ext'); const bar = $('deskBar'); bar.innerHTML = searchForm(); bar.hidden = false; wearKeptNav(); let was = false; new MutationObserver(() => { if (videoUp() !== was) { was = !was; drawNav(screenOf(state.tab)); } }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }); }
  if (framed) document.body.classList.add('tv-framed');
  // Home needs no history: draw it (and take taps) before the history loads, which takes seconds with tens of thousands of watches on a phone.
  // The app opens straight to Home since round 13 and showed a blank page until then (owner: "nothing is loading").
  wire();
  void startPluginsNow();
  if (state.tab === 'home') {
    state.thumbs = await getMeta('thumbs', true); state.channelPics = await getMeta('channelPics', true);
    (window as unknown as { __tvFeed?: () => void }).__tvFeed = () => { void loadFeed().then(() => { if (state.tab === 'home') render(); }); };
    render(); void loadFeed().then(() => { if (state.tab === 'home') render(); });
  }
  // never a blank page: say the history is loading, and if loading fails, say why and still draw the page (round 13: Brave/Helium showed only the header)
  if (state.tab !== 'home') { const v = document.getElementById('view'); if (v && !v.innerHTML.trim()) v.innerHTML = '<div class="card"><p>Loading your history…</p></div>'; }
  try { await load(); } catch (e) { loadError = `The history could not be loaded: ${e instanceof Error ? e.message : String(e)}`; }
  tell(loadError ? `error: ${loadError.slice(0, 160)}` : 'loaded');
  // measured again once loaded (2026.12.27 stored this only here and the owner's report had none, so it now goes to the parent too)
  if (framed) setTimeout(() => sendProbe('after-load'), 4000);
  watchThemeTokens((t) => { void themeChanged(t); });
  // the app's dock (its own small page) wears the same engine look: hand it the appearance whenever it changes (a new UI style keeps the colours)
  if (nativeApp()) { const keep = () => { void setMeta('appearance', themes.appearance()); }; keep(); themes.onAppearance(keep); }
  const q = (hosted ? (hw.__tvStartTab ?? null) : new URLSearchParams(location.search).get('tab')) as Tab | null;
  if (q && (TABS.some(([id]) => id === q) || q === 'home' || q === 'you')) state.tab = q;
  if (state.tab === 'home') void loadFeed();
  render();
  // an update check when the page opens, at most every 12 hours, only if it is switched on
  if (state.autoUpdate && (!state.update || Date.now() - state.update.checkedAt > 12 * 3_600_000)) checkNow().then((u) => { state.update = u; render(); }).catch(() => undefined);
  // the extension may record while this page is open: pick up new watches when the tab is shown again
  // live: the background tells every open stats page when it stored something; refresh at most every 3 seconds, and not while a text box has focus
  let pending = false, last = 0;
  const live = async () => {
    if (pending || document.visibilityState !== 'visible' || (SETTINGS_TABS(state.tab) && !described())) return;
    pending = true;
    const wait = Math.max(0, 3000 - (Date.now() - last));
    await new Promise((r) => setTimeout(r, wait));
    if (coreOn) historyRead = false; else state.all = dropTakeoutTwins(await allWatches()); last = Date.now(); pending = false;
    if (!(document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'text')) render();
  };
  // the Android app calls this when it stored a watch and when the stats view is shown (there is no BroadcastChannel between its two WebViews)
  // the app's native settings changed something the page also keeps (quality, caption size, pictures): read it again; and open a tab on request
  (window as unknown as { __tvReload?: () => void }).__tvReload = () => { void (async () => { state.look = normalizeLook(await getMeta<unknown>('look', null)); state.thumbs = await getMeta('thumbs', false); state.channelPics = await getMeta('channelPics', true); render(); })(); };
  /** Liquid Glass floats the app's dock over the page: keep that much room at the bottom so the last cards can scroll out from under it. */
  const dockPad = (px: number) => document.documentElement.style.setProperty('--tv-dock-pad', `${Math.max(0, Math.min(200, px | 0))}px`);
  (window as unknown as { __tvDockPad?: (px: number) => void }).__tvDockPad = dockPad;
  try { dockPad(appNative()?.dockPad?.() ?? 0); } catch { /* no app */ }
  (window as unknown as { __tvTab?: (t: string) => void }).__tvTab = (t) => {
    if (t === 'stats') { if (screenOf(state.tab) !== 'stats') state.tab = lastTab.stats ?? 'overview'; }
    else if (t === 'you' || t === 'home' || TABS.some(([id]) => id === t)) state.tab = t as Tab;
    else return;
    if (t === 'home') void loadFeed().then(render);
    state.notice = null; render(); jumpTop();
    // every screen pops in like the Shorts controls do (owner)
    popIn();
  };
  // inside youtube.com: YouTube's own Back or logo came to one of our addresses (host.ts says which tab)
  if (framed) onHost((data) => {
    if ((data as { tvShown?: unknown } | null)?.tvShown === 1) { popIn(); return; }
    const t = (data as { tvTab?: unknown } | null)?.tvTab;
    if (typeof t === 'string' && /^[a-z]{2,12}$/.test(t) && t !== state.tab) (window as unknown as { __tvTab: (t: string) => void }).__tvTab(t);
  });
  // (round 23) i on TurboViewer's page while the corner player is up brings the video back (host.ts decides; it ignores this otherwise)
  if (framed && !hosted) window.addEventListener('keydown', (e) => { // hosted: desktop-own.ts hears the key itself (same window)
    const t = e.target as HTMLElement | null;
    if (e.key !== 'i' || e.ctrlKey || e.metaKey || e.altKey || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) return;
    toHost({ tvKey: 'i' });
  });
  if (!embed) void startLinks();
  // the app has a new or longer feed list for our Home
  // the app: a YouTube address that is not a video (a link tapped in another app, the channel on the watch screen), and Back
  (window as unknown as { __tvOpenPath?: (p: string) => void }).__tvOpenPath = (path) => openPath(String(path));
  if (canAct) { setTimeout(() => { if (document.visibilityState === 'visible') loadNotes(); }, framed ? 5000 : 12_000); setInterval(() => { if (document.visibilityState === 'visible') loadNotes(); }, 10 * 60_000); } // for the count on the bell
  (window as unknown as { __tvBack?: () => boolean }).__tvBack = () => { const sc = (window as unknown as { __tvScanClose?: () => boolean }).__tvScanClose; if (sc) return sc(); if (state.tab === 'data') { state.tab = 'yt'; render(); jumpTop(); return true; } if (cardMenu) { closeCardMenu(); return true; } if (state.tab !== 'you' || !list) return false; closeList(); return true; };
  (window as unknown as { __tvSearch?: (q: string) => void }).__tvSearch = (q) => { if (!openSearch(q)) openYoutube(`/results?search_query=${encodeURIComponent(q)}`); };
  // (17 Dec, owner: the channel picture on the watch screen sometimes missing) a picture we already have for that channel, from Home or the history
  (window as unknown as { __tvAvatarFor?: (cid: string) => string }).__tvAvatarFor = (cid) => {
    if (!cid) return '';
    const c = state.feed?.cards.find((x) => x.channelId === cid && x.avatar); if (c) return c.avatar;
    for (let i = state.all.length - 1; i >= 0; i--) { const w = state.all[i]; if (w.channelId === cid && w.avatar) return w.avatar; }
    return '';
  };
  (window as unknown as { __tvFeedReload?: () => void }).__tvFeedReload = () => { if (state.tab !== 'home') return; state.feed = null; render(); jumpTop(true); appNative()?.feedReload?.(); };
  (window as unknown as { __tvFeed?: () => void }).__tvFeed = () => { void loadFeed().then(() => { if (state.tab === 'home') render(); }); };
  (window as unknown as { __tvPair?: (h: string, p: number, c: string) => void }).__tvPair = (h, p, c) => { void pairFromQr(h, p, c); };
  (window as unknown as { __tvChanged?: () => void }).__tvChanged = () => { void live(); };
  try { new BroadcastChannel('turboviewer').onmessage = () => { void live(); }; } catch { /* the page then refreshes when shown again */ }
  // inside youtube.com the BroadcastChannel may be partitioned away from the background: it also says so by message
  try { (globalThis as unknown as { chrome?: { runtime?: { onMessage?: { addListener: (f: (m: unknown) => void) => void } } } }).chrome?.runtime?.onMessage?.addListener((m) => { if ((m as { type?: string })?.type === 'learning' && state.tab === 'data') void told?.refresh(); if ((m as { type?: string })?.type === 'changed') void live(); }); } catch { /* not an extension page */ }
  // the "watching now" banner has to go away by itself
  setInterval(() => { if (document.querySelector('.live') && state.tab !== 'data') void live(); }, 5000);
  document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible') { if (coreOn) historyRead = false; else state.all = dropTakeoutTwins(await allWatches()); render(); } });
  void DAY;
})();
