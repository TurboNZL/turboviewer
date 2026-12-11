import { RELEASES_API, checkFolder, isNewer, parseRelease, planUpdate, writeFiles, type Dir, type Release } from '../core/update.ts';
import { getMeta, setMeta } from './db.ts';

type Api = { runtime: { getManifest: () => { version: string }; reload: () => void }; action?: { setBadgeText: (o: { text: string }) => void; setBadgeBackgroundColor?: (o: { color: string }) => void } };
const api = ((globalThis as unknown as { browser?: Api }).browser ?? (globalThis as unknown as { chrome: Api }).chrome);

/** In the Android app the page has no extension API: the app says its own version and installs its own updates. */
interface NativeApp { version(): string; installUpdate(apkUrl: string): void; openUrl(url: string): void }
export const nativeApp = (): NativeApp | null => (globalThis as unknown as { TVNative?: NativeApp }).TVNative ?? null;
export const currentVersion = () => nativeApp()?.version() ?? api.runtime.getManifest().version;

export interface UpdateState { checkedAt: number; latest: Release | null; error?: string }

/** The only network request this extension makes by itself: one anonymous GET of the latest release of its own repository. Nothing identifying is sent. */
export async function checkNow(): Promise<UpdateState> {
  let state: UpdateState;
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

/** Folder picking needs the File System Access API (Chromium browsers). Firefox updates a signed install by itself. */
export const canUpdateInPlace = () => typeof (globalThis as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';

type DirHandle = Dir & { name?: string; queryPermission?: (o: { mode: string }) => Promise<string>; requestPermission?: (o: { mode: string }) => Promise<string> };

export async function pickFolder(): Promise<string> {
  const dir = await (globalThis as unknown as { showDirectoryPicker: (o: object) => Promise<DirHandle> }).showDirectoryPicker({ id: 'turboviewer-extension', mode: 'readwrite' });
  const version = await checkFolder(dir); // refuses any folder that is not this extension's
  await setMeta('updateDir', dir);
  await setMeta('updateDirName', dir.name || 'the chosen folder');
  return version;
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
