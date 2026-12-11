/**
 * A small zip reader for the extension's own release zip: stored and deflated entries, read with the browser's DecompressionStream
 * (also in Node 18+). No zip64, no encryption: this reads what `zip -r` makes. Entry names are checked, because the files are written to disk.
 */
export interface ZipEntry { path: string; data: Uint8Array }

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** A path from inside a zip is only accepted when it stays inside the folder it is written to. */
export function safePath(name: string): string | null {
  if (!name || name.startsWith('/') || name.includes('\\') || name.includes('\0') || /^[a-zA-Z]:/.test(name)) return null;
  const parts = name.split('/').filter((p) => p !== '');
  if (!parts.length || parts.some((p) => p === '..' || p === '.')) return null;
  return parts.join('/');
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readZip(zip: Uint8Array, limit = { files: 500, bytes: 50_000_000 }): Promise<ZipEntry[]> {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65_535); i--) if (u32(zip, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This is not a zip file.');
  const count = u16(zip, eocd + 10);
  if (count > limit.files) throw new Error('The zip has too many files.');
  let p = u32(zip, eocd + 16), total = 0;
  const out: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (u32(zip, p) !== 0x02014b50) throw new Error('The zip is damaged (central directory).');
    const method = u16(zip, p + 10), csize = u32(zip, p + 20), usize = u32(zip, p + 24), nlen = u16(zip, p + 28), xlen = u16(zip, p + 30), clen = u16(zip, p + 32), lho = u32(zip, p + 42);
    const name = new TextDecoder().decode(zip.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue; // a folder
    const path = safePath(name);
    if (!path) throw new Error(`The zip holds a file name that is not allowed: ${name}`);
    total += usize;
    if (total > limit.bytes) throw new Error('The zip is too big.');
    if (u32(zip, lho) !== 0x04034b50) throw new Error('The zip is damaged (file header).');
    const start = lho + 30 + u16(zip, lho + 26) + u16(zip, lho + 28), raw = zip.subarray(start, start + csize);
    const data = method === 0 ? raw.slice() : method === 8 ? await inflateRaw(raw) : null;
    if (!data) throw new Error(`The zip uses a compression method (${method}) that is not supported.`);
    if (data.length !== usize) throw new Error(`The zip is damaged (${path}).`);
    out.push({ path, data });
  }
  return out;
}
