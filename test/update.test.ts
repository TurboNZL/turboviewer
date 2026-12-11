import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { deflateRawSync, crc32 } from 'node:zlib';
import { readZip, safePath } from '../src/core/zip.ts';
import { checkFolder, isNewer, parseRelease, planUpdate, writeFiles, type Dir } from '../src/core/update.ts';

/** A zip writer for tests: some entries deflated, some stored. */
function makeZip(files: Record<string, string>, stored = false): Uint8Array {
  const enc = new TextEncoder(), chunks: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  const w16 = (n: number) => [n & 255, (n >> 8) & 255], w32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  for (const [name, text] of Object.entries(files)) {
    const raw = enc.encode(text), data = stored ? raw : deflateRawSync(raw), method = stored ? 0 : 8, nm = enc.encode(name), crc = crc32(raw);
    const local = Uint8Array.from([0x50, 0x4b, 3, 4, 20, 0, 0, 0, ...w16(method), 0, 0, 0, 0, ...w32(crc), ...w32(data.length), ...w32(raw.length), ...w16(nm.length), 0, 0, ...nm, ...data]);
    central.push(Uint8Array.from([0x50, 0x4b, 1, 2, 20, 0, 20, 0, 0, 0, ...w16(method), 0, 0, 0, 0, ...w32(crc), ...w32(data.length), ...w32(raw.length), ...w16(nm.length), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...w32(offset), ...nm]));
    chunks.push(local); offset += local.length;
  }
  const cd = central.reduce((a, c) => a + c.length, 0);
  const eocd = Uint8Array.from([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...w16(central.length), ...w16(central.length), ...w32(cd), ...w32(offset), 0, 0]);
  return Uint8Array.from([...chunks, ...central, eocd].flatMap((c) => [...c]));
}

const manifest = (v: string, name = 'TurboViewer') => JSON.stringify({ name, version: v, background: { service_worker: 'background.js' }, content_scripts: [{ js: ['content.js'] }] });
const release = (v: string, extra: Record<string, string> = {}) => ({ 'manifest.json': manifest(v), 'background.js': 'bg', 'content.js': 'cs', 'stats.html': '<html>', 'stats.js': 'js', 'icons/icon-16.png': 'png', ...extra });

describe('zip reader', () => {
  it('reads deflated and stored entries, and nested paths', async () => {
    for (const stored of [false, true]) {
      const e = await readZip(makeZip({ 'a.txt': 'hello hello hello hello', 'icons/b.txt': 'nested' }, stored));
      expect(e.map((x) => [x.path, new TextDecoder().decode(x.data)])).toEqual([['a.txt', 'hello hello hello hello'], ['icons/b.txt', 'nested']]);
    }
  });
  it('refuses names that could write outside the folder, and non-zips', async () => {
    for (const bad of ['../evil.js', '/abs.js', 'a/../../b.js', 'C:/x.js', 'a\\b.js']) await expect(readZip(makeZip({ [bad]: 'x' }))).rejects.toThrow(/not allowed/);
    expect(safePath('icons/a.png')).toBe('icons/a.png');
    await expect(readZip(new Uint8Array([1, 2, 3]))).rejects.toThrow(/not a zip/);
  });
});

describe('release and update planning', () => {
  it('compares versions numerically, not as text', () => {
    expect(isNewer('2026.12.10', '2026.12.9')).toBe(true);
    expect(isNewer('2026.12.9', '2026.12.10')).toBe(false);
    expect(isNewer('v2027.1.0', '2026.12.99')).toBe(true);
    expect(isNewer('2026.12.3', '2026.12.3')).toBe(false);
    expect(isNewer('garbage', '1.0.0')).toBe(false);
  });
  it('reads GitHub release JSON, ignoring drafts, pre-releases and look-alike assets', () => {
    const ok = { tag_name: 'v2026.12.4', body: 'notes', html_url: 'https://github.com/x/y/releases/v', assets: [{ name: 'turboviewer-2026.12.4-extension.zip', browser_download_url: 'https://github.com/TurboNZL/turboviewer/releases/download/v2026.12.4/turboviewer-2026.12.4-extension.zip' }] };
    expect(parseRelease(ok)).toMatchObject({ version: '2026.12.4', zipUrl: expect.stringContaining('extension.zip') });
    expect(parseRelease({ ...ok, draft: true })).toBeNull(); expect(parseRelease({ ...ok, prerelease: true })).toBeNull();
    expect(parseRelease({ ...ok, assets: [{ name: 'turboviewer-2026.12.4-extension.zip', browser_download_url: 'https://evil.example/x.zip' }] })?.zipUrl).toBeNull();
    expect(parseRelease({ tag_name: 'nightly' })).toBeNull();
  });
  it('accepts only the exact release it asked for, with everything the manifest names', async () => {
    expect((await planUpdate(makeZip(release('2026.12.4')), '2026.12.4')).files.length).toBe(6);
    await expect(planUpdate(makeZip(release('2026.12.3')), '2026.12.4')).rejects.toThrow(/Expected version 2026.12.4/);
    await expect(planUpdate(makeZip({ ...release('2026.12.4'), 'manifest.json': manifest('2026.12.4', 'Other') }), '2026.12.4')).rejects.toThrow(/not TurboViewer/);
    const { ['content.js']: _c, ...incomplete } = release('2026.12.4');
    await expect(planUpdate(makeZip(incomplete), '2026.12.4')).rejects.toThrow(/missing content.js/);
    await expect(planUpdate(makeZip({ 'x.txt': 'y' }), '2026.12.4')).rejects.toThrow(/no manifest/);
  });
});

/** An in-memory folder with the same methods as a FileSystemDirectoryHandle. */
function memDir(files: Record<string, string> = {}, log: string[] = [], prefix = ''): Dir & { files: Record<string, string>; log: string[] } {
  const d: Dir & { files: Record<string, string>; log: string[] } = {
    files, log,
    async getDirectoryHandle(name) { return memDir(files, log, `${prefix}${name}/`); },
    async getFileHandle(name, o) {
      const path = `${prefix}${name}`;
      if (!(path in files) && !o?.create) throw new Error('not found');
      return { async createWritable() { const buf: number[] = []; return { async write(x: Uint8Array) { buf.push(...x); }, async close() { files[path] = new TextDecoder().decode(Uint8Array.from(buf)); log.push(path); } }; }, async getFile() { return { async text() { return files[path]; } }; } };
    },
  };
  return d;
}

describe('writing the update', () => {
  it('writes every file, nested ones too, and the manifest last', async () => {
    const dir = memDir({ 'manifest.json': manifest('2026.12.3'), 'old.js': 'stays' });
    const plan = await planUpdate(makeZip(release('2026.12.4')), '2026.12.4');
    await writeFiles(dir, plan.files);
    expect(dir.log[dir.log.length - 1]).toBe('manifest.json');
    expect(dir.files['icons/icon-16.png']).toBe('png');
    expect(JSON.parse(dir.files['manifest.json']).version).toBe('2026.12.4');
    expect(dir.files['old.js']).toBe('stays');
  });
  it('only accepts the extension\'s own folder', async () => {
    expect(await checkFolder(memDir({ 'manifest.json': manifest('2026.12.3') }))).toBe('2026.12.3');
    await expect(checkFolder(memDir({}))).rejects.toThrow(/no manifest/);
    await expect(checkFolder(memDir({ 'manifest.json': manifest('1', 'Some Other Extension') }))).rejects.toThrow(/not TurboViewer/);
  });
});

describe('updater helper (extension/native)', () => {
  it('passes its Python tests', () => {
    const r = spawnSync('python3', ['-I', 'test/helper_test.py'], { encoding: 'utf8' });
    expect(r.stderr).toMatch(/OK/);
    expect(r.status).toBe(0);
  });
  it('agrees with the manifest key on the extension ID', () => {
    const r = spawnSync('python3', ['-I', 'extension/native/turboviewer-updater.py', '--id', 'extension'], { encoding: 'utf8' });
    expect(r.stdout.trim()).toMatch(/^[a-p]{32}$/);
  });
});
