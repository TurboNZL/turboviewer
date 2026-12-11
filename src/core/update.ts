import { readZip, type ZipEntry } from './zip.ts';

/** Where releases come from. The repository's owner publishes them; the updater trusts exactly this repository over HTTPS. */
export const REPO = 'TurboNZL/turboviewer';
export const RELEASES_API = `https://api.github.com/repos/${REPO}/releases/latest`;

export interface Release { version: string; zipUrl: string | null; apkUrl: string | null; notes: string; page: string; publishedAt: string | null }

export const parseVersion = (v: string): number[] | null => (/^v?\d+(\.\d+){0,3}$/.test(v.trim()) ? v.trim().replace(/^v/, '').split('.').map(Number) : null);

/** True when `candidate` is a later version than `current` (both like 2026.12.3). Unparseable versions are never "newer". */
export function isNewer(candidate: string, current: string): boolean {
  const a = parseVersion(candidate), b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) { const x = a[i] ?? 0, y = b[i] ?? 0; if (x !== y) return x > y; }
  return false;
}

/** Reads GitHub's "latest release" answer. Drafts and pre-releases are ignored; the asset must be the extension zip. */
export function parseRelease(json: unknown): Release | null {
  const r = json as { tag_name?: string; draft?: boolean; prerelease?: boolean; body?: string; html_url?: string; published_at?: string; assets?: { name?: string; browser_download_url?: string }[] };
  if (!r || typeof r.tag_name !== 'string' || r.draft || r.prerelease || !parseVersion(r.tag_name)) return null;
  const version = r.tag_name.replace(/^v/, '');
  const zip = (r.assets ?? []).find((a) => a.name === `turboviewer-${version}-extension.zip` && typeof a.browser_download_url === 'string' && a.browser_download_url.startsWith('https://github.com/'));
  const apk = (r.assets ?? []).find((a) => a.name === `turboviewer-${version}-android.apk` && typeof a.browser_download_url === 'string' && a.browser_download_url.startsWith('https://github.com/'));
  return { version, zipUrl: zip?.browser_download_url ?? null, apkUrl: apk?.browser_download_url ?? null, notes: (r.body ?? '').slice(0, 2000), page: r.html_url ?? `https://github.com/${REPO}/releases`, publishedAt: r.published_at ?? null };
}

export interface PlannedUpdate { files: ZipEntry[]; version: string }

/**
 * Opens a downloaded release zip and checks it is the update we asked for before anything is written: it must hold a manifest for this
 * extension at the expected version, and the files the manifest names.
 */
export async function planUpdate(zip: Uint8Array, expectedVersion: string, extensionName = 'TurboViewer'): Promise<PlannedUpdate> {
  const files = await readZip(zip);
  const m = files.find((f) => f.path === 'manifest.json');
  if (!m) throw new Error('The download is not a TurboViewer release (no manifest.json).');
  let manifest: { name?: string; version?: string; background?: { service_worker?: string }; content_scripts?: { js?: string[] }[] };
  try { manifest = JSON.parse(new TextDecoder().decode(m.data)); } catch { throw new Error('The downloaded manifest.json is damaged.'); }
  if (manifest.name !== extensionName) throw new Error(`The download is for "${manifest.name}", not ${extensionName}.`);
  if (manifest.version !== expectedVersion) throw new Error(`Expected version ${expectedVersion} but the download is ${manifest.version}.`);
  const have = new Set(files.map((f) => f.path));
  const needed = [manifest.background?.service_worker, ...(manifest.content_scripts ?? []).flatMap((c) => c.js ?? []), 'stats.html', 'stats.js'].filter((x): x is string => !!x);
  const missing = needed.filter((n) => !have.has(n));
  if (missing.length) throw new Error(`The download is incomplete (missing ${missing.join(', ')}).`);
  return { files, version: manifest.version };
}

/** Anything with the folder methods we use; the real FileSystemDirectoryHandle, or a fake in tests. */
export interface Dir {
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<Dir>;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<{ createWritable(): Promise<{ write(d: Uint8Array): Promise<void>; close(): Promise<void> }>; getFile?(): Promise<{ text(): Promise<string> }> }>;
}

/** Writes the files into the extension's folder, replacing the old ones. Order: everything but manifest.json first, the manifest last, so a failure half way leaves the old manifest in place. */
export async function writeFiles(dir: Dir, files: ZipEntry[]): Promise<void> {
  const ordered = [...files.filter((f) => f.path !== 'manifest.json'), ...files.filter((f) => f.path === 'manifest.json')];
  for (const f of ordered) {
    const parts = f.path.split('/'), name = parts.pop()!;
    let d = dir;
    for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
    const w = await (await d.getFileHandle(name, { create: true })).createWritable();
    await w.write(f.data); await w.close();
  }
}

/** The files in the order they are written through the downloads API, as paths under `TurboViewer/` in the Downloads folder: manifest last. */
export function downloadNames(files: ZipEntry[]): { path: string; filename: string }[] {
  const ordered = [...files.filter((f) => f.path !== 'manifest.json'), ...files.filter((f) => f.path === 'manifest.json')];
  return ordered.map((f) => ({ path: f.path, filename: `${DOWNLOAD_DIR}/${f.path}` }));
}
export const DOWNLOAD_DIR = 'TurboViewer';

/** The picked folder must be this extension's folder: it holds a manifest.json with our name. Returns its version. */
export async function checkFolder(dir: Dir, extensionName = 'TurboViewer'): Promise<string> {
  let text: string;
  try { const fh = await dir.getFileHandle('manifest.json'); text = await (await fh.getFile!()).text(); } catch { throw new Error('That folder has no manifest.json. Pick the folder you loaded as the unpacked extension.'); }
  const m = JSON.parse(text) as { name?: string; version?: string };
  if (m.name !== extensionName) throw new Error(`That folder holds "${m.name}", not ${extensionName}.`);
  return m.version ?? '';
}
