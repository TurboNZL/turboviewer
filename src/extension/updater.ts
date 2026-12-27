import { RELEASES_API, checkFolder, isNewer, parseRelease, planUpdate, writeFiles, type Dir, type Release } from '../core/update.ts';
import { getMeta, setMeta } from './db.ts';

type Port = { postMessage: (m: unknown) => void; disconnect: () => void; onMessage: { addListener: (f: (m: unknown) => void) => void }; onDisconnect: { addListener: (f: () => void) => void } };
type Api = { runtime: { getManifest: () => { version: string; name?: string }; reload: () => void; id?: string; connectNative?: (host: string) => Port; lastError?: { message?: string } }; action?: { setBadgeText: (o: { text: string }) => void; setBadgeBackgroundColor?: (o: { color: string }) => void } };
const api = ((globalThis as unknown as { browser?: Api }).browser ?? (globalThis as unknown as { chrome: Api }).chrome);

/** In the Android app the page has no extension API: the app says its own version and installs its own updates. */
interface NativeApp { version(): string; installUpdate(apkUrl: string): void; openUrl(url: string): void }
export const nativeApp = (): NativeApp | null => (globalThis as unknown as { TVNative?: NativeApp }).TVNative ?? null;
export const currentVersion = () => nativeApp()?.version() ?? api.runtime.getManifest().version;

export interface UpdateState { checkedAt: number; latest: Release | null; error?: string }

/** The only network request this extension makes by itself: one anonymous GET of the latest release of its own repository. Nothing identifying is sent. */
export async function checkNow(): Promise<UpdateState> {
  let state: UpdateState;
  // a test version (scripts/tryout.mjs) is never offered a release: that would put the released extension into its folder
  if (/ test$/.test(api?.runtime?.getManifest?.().name ?? '')) { state = { checkedAt: Date.now(), latest: null }; await setMeta('update', state); return state; }
  try {
    const r = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', credentials: 'omit' });
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    state = { checkedAt: Date.now(), latest: parseRelease(await r.json()) };
  } catch (e) { state = { checkedAt: Date.now(), latest: null, error: (e as Error).message }; }
  await setMeta('update', state);
  setBadge(state);
  return state;
}

export const isUpdate = (s: UpdateState | null | undefined): s is UpdateState & { latest: Release } => !!s?.latest && isNewer(s.latest.version, currentVersion());

export function setBadge(s: UpdateState | null): void {
  try { api?.action?.setBadgeText({ text: isUpdate(s) ? '↑' : '' }); api?.action?.setBadgeBackgroundColor?.({ color: '#d6258f' }); } catch { /* no badge in this browser */ }
}

export const autoCheckOn = () => getMeta('autoUpdate', true);
export const lastState = () => getMeta<UpdateState | null>('update', null);

/** Folder picking needs the File System Access API (Chromium browsers). */
export const canUpdateInPlace = () => typeof (globalThis as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';

type DirHandle = Dir & { name?: string; queryPermission?: (o: { mode: string }) => Promise<string>; requestPermission?: (o: { mode: string }) => Promise<string> };

export async function pickFolder(): Promise<string> {
  const dir = await (globalThis as unknown as { showDirectoryPicker: (o: object) => Promise<DirHandle> }).showDirectoryPicker({ id: 'turboviewer-extension', mode: 'readwrite' });
  const version = await checkFolder(dir); // refuses any folder that is not this extension's
  await setMeta('updateDir', dir);
  await setMeta('updateDirName', dir.name || 'the chosen folder');
  return version;
}

/**
 * The updater helper outside the browser (extension/native, Linux): the browser starts it through native messaging when asked,
 * it downloads the latest release from GitHub itself, checks it, and writes it into ~/.local/share/turboviewer/extension.
 * Nothing is written through the browser's downloads, so no save boxes.
 */
export const NATIVE_HOST = 'com.turbonzl.turboviewer';
export interface HelperInfo { helper: number; folder: string; version: string; distro?: string; browser?: string }
export const canUseHelper = () => !nativeApp() && typeof api.runtime.connectNative === 'function';

/** Talks to the helper; `onStep` gets progress lines; resolves with the helper's final answer. */
function askHelper(req: { type: string; [k: string]: unknown }, onStep: (m: string) => void, timeoutMs: number, chunks?: string[]): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let port: Port, done = false;
    const finish = (f: () => void) => { if (done) return; done = true; clearTimeout(t); try { port.disconnect(); } catch { /* already closed */ } f(); };
    const t = setTimeout(() => finish(() => reject(new Error('The updater helper did not answer.'))), timeoutMs);
    try { port = api.runtime.connectNative!(NATIVE_HOST); } catch (e) { clearTimeout(t); reject(e as Error); return; }
    port.onMessage.addListener((m) => {
      const msg = m as Record<string, unknown>;
      if (msg.type === 'step') onStep(String(msg.msg ?? ''));
      else if (msg.type === 'chunk') chunks?.push(String(msg.data ?? ''));
      else if (msg.type === 'error') finish(() => reject(new Error(String(msg.msg ?? 'The updater helper failed.'))));
      else finish(() => resolve(msg));
    });
    port.onDisconnect.addListener(() => finish(() => reject(new Error(api.runtime.lastError?.message || 'The updater helper stopped.'))));
    port.postMessage(req);
  });
}

/** Puts a downloaded plugin inside the extension's folder (helper 5+); resolves with that folder. */
export async function helperPluginPut(id: string, manifest: string, code: string): Promise<string> {
  const r = await askHelper({ type: 'plugin-put', id, manifest, code }, () => undefined, 20000);
  return String(r.folder ?? '');
}
/** Removes a downloaded plugin from the extension's folder (helper 5+). */
export async function helperPluginDrop(id: string): Promise<void> { await askHelper({ type: 'plugin-drop', id }, () => undefined, 10000); }

/** null when the helper is not installed (the browser cannot find it). */
export async function helperInfo(): Promise<HelperInfo | null> {
  if (!canUseHelper()) return null;
  try { const r = await askHelper({ type: 'hello' }, () => undefined, 5000); return { helper: Number(r.helper), folder: String(r.folder ?? ''), version: String(r.version ?? ''), distro: String(r.distro ?? ''), browser: String(r.browser ?? '') }; } catch { return null; }
}

/** "Update now": the helper installs the latest release into its folder; then the extension reloads to pick up the new files. */
export async function installViaHelper(step: (msg: string) => void): Promise<void> {
  const r = await askHelper({ type: 'install' }, step, 180_000);
  const version = String(r.version ?? '');
  if (version === currentVersion()) { step(`You have the latest version (${version}).`); return; }
  await setMeta('pendingVersion', version); await setMeta('pendingFolder', String(r.folder ?? ''));
  step(`Updated to ${version}. Reloading…`);
  setTimeout(() => api.runtime.reload(), 1200);
}

/** After a reload: if the version did not change, the browser loads TurboViewer from another folder than the one the helper updates. */
export async function checkInstalled(): Promise<void> {
  const want = await getMeta<string>('pendingVersion', '');
  if (!want) return;
  const folder = await getMeta<string>('pendingFolder', '');
  await setMeta('pendingVersion', '');
  await setMeta('updateProblem', want === currentVersion() ? '' : `The helper installed ${want} into ${folder || 'its folder'}, but this copy of TurboViewer is still ${currentVersion()}: the browser loads it from another folder. Load ${folder || 'that folder'} with "Load unpacked" (Ctrl+H shows hidden folders) and remove this copy.`);
}

export const storedFolderName = () => getMeta<string>('updateDirName', '');

/** Downloads the release, checks it, writes it over the extension's folder, and reloads the extension. Steps are reported as they happen. */
export async function installUpdate(rel: Release, step: (msg: string) => void): Promise<void> {
  if (!rel.zipUrl) throw new Error('This release has no extension zip to install.');
  const dir = await getMeta<DirHandle | null>('updateDir', null);
  if (!dir) throw new Error('Choose the folder you loaded the extension from first.');
  // permission first: it needs the click that started this, and the download below can take longer than that click stays valid
  if ((await dir.queryPermission?.({ mode: 'readwrite' })) !== 'granted' && (await dir.requestPermission?.({ mode: 'readwrite' })) !== 'granted') throw new Error('Permission to write to that folder was not given.');
  step('Checking the folder…'); await checkFolder(dir);
  step(`Downloading ${rel.version}…`);
  const res = await fetch(rel.zipUrl, { credentials: 'omit' });
  if (!res.ok) throw new Error(`The download failed (${res.status}).`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > 20_000_000) throw new Error('The download is larger than expected.');
  step('Checking the download…'); const plan = await planUpdate(bytes, rel.version);
  step(`Writing ${plan.files.length} files…`); await writeFiles(dir, plan.files);
  step(`Updated to ${plan.version}. Reloading…`);
  setTimeout(() => api.runtime.reload(), 1500);
}

// ---- the safety copy: the history also kept in a file outside the browser (by the helper), so a sign-out, a "clear site data" or removing the extension cannot take it ----
export interface SafetyCopy { count: number; at: number; folder: string }
export async function safetyCopy(): Promise<SafetyCopy | null> {
  if (!canUseHelper()) return null;
  try { const r = await askHelper({ type: 'peek' }, () => undefined, 5000); return { count: Number(r.count) || 0, at: Number(r.at) || 0, folder: String(r.folder ?? '') }; } catch { return null; }
}
/** Sends a backup (as text) to the helper; resolves true when it was stored (an empty history is never stored). */
export async function writeSafetyCopy(backupText: string): Promise<boolean> {
  if (!canUseHelper()) return false;
  try { const r = await askHelper({ type: 'mirror', json: backupText }, () => undefined, 60_000); return r.saved === true; } catch { return false; }
}
/** The stored safety copy as a backup object, or null. */
export async function readSafetyCopy(): Promise<unknown | null> {
  if (!canUseHelper()) return null;
  const chunks: string[] = [];
  try { await askHelper({ type: 'fetch' }, () => undefined, 60_000, chunks); return JSON.parse(chunks.join('')); } catch { return null; }
}

// ---- LAN sync through the helper: find phones on the network, and hold a sealed backup for a phone that scans the QR code ----
export interface Phone { address: string; name: string }
/** `all`: also those whose pairing screen is closed (to find a linked phone whose address changed). */
export async function findPhones(all = false): Promise<{ phones: Phone[]; me: string | null }> {
  const r = await askHelper({ type: 'discover', all }, () => undefined, 8000);
  return { phones: ((r.phones as Phone[]) ?? []).map((p) => ({ address: String(p.address), name: String(p.name) })), me: (r.me as string | null) ?? null };
}
/** Starts the helper's listener; `onReceived` gets what the phone sends. Returns where it listens and a way to stop. */
export function listenForPhone(sealed: string, onReceived: (json: string) => void, name = '', onAsk: (who: string) => void = () => undefined): Promise<{ address: string; port: number; stop: () => void; answer: (yes: boolean, code: string) => void }> {
  return new Promise((resolve, reject) => {
    let port: Port;
    try { port = api.runtime.connectNative!(NATIVE_HOST); } catch (e) { reject(e as Error); return; }
    const stop = () => { try { port.postMessage({ type: 'unlisten' }); port.disconnect(); } catch { /* gone */ } };
    const t = setTimeout(() => { stop(); reject(new Error('The helper did not answer.')); }, 8000);
    const parts: string[] = [];
    port.onMessage.addListener((m) => {
      let msg = m as Record<string, unknown>;
      // a browser takes 1 MB in one message at most, and a phone's history is larger: helper 7 sends it in parts
      if (msg.type === 'part') { parts[Number(msg.i)] = String(msg.data); if (Number(msg.i) + 1 < Number(msg.of)) return; msg = JSON.parse(parts.splice(0).join('')) as Record<string, unknown>; }
      if (msg.type === 'listening') { clearTimeout(t); resolve({ address: String(msg.address), port: Number(msg.port), stop, answer: (yes, code) => { try { port.postMessage({ type: 'answer', yes, code }); } catch { /* gone */ } } }); }
      else if (msg.type === 'asking') onAsk(String(msg.name ?? 'A phone').slice(0, 40));
      else if (msg.type === 'received') onReceived(String(msg.json ?? ''));
      else if (msg.type === 'error') { clearTimeout(t); stop(); reject(new Error(String(msg.msg ?? 'The helper failed.'))); }
    });
    port.onDisconnect.addListener(() => { clearTimeout(t); reject(new Error(api.runtime.lastError?.message || 'The helper stopped.')); });
    port.postMessage({ type: 'listen', sealed, name, parts: true });
  });
}
