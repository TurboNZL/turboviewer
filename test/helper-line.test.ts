import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Watch } from '../src/core/model.ts';
import { helperLine, joined, type Line, type Local } from '../src/extension/helper-line.ts';

// against the real helper: `cd native && cargo build -p tv-helper` first (native-app.yml does)
const program = [process.env.HELPER ?? '', 'native/target/debug/turboviewer-helper', 'native/target/release/turboviewer-helper'].find((p) => p && existsSync(p)) ?? '';
const open: ChildProcess[] = []; afterEach(() => { for (const c of open.splice(0)) c.kill(); });
function line(dir: string): Line {
  const c = spawn(program, [], { env: { ...process.env, XDG_DATA_HOME: dir, LOCALAPPDATA: dir } }); open.push(c); let buf = Buffer.alloc(0); const heard: ((m: unknown) => void)[] = [], gone: (() => void)[] = [];
  c.stdout!.on('data', (d: Buffer) => { buf = Buffer.concat([buf, d]); while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) { const n = buf.readUInt32LE(0); expect(n).toBeLessThan(1024 * 1024); const m = JSON.parse(buf.subarray(4, 4 + n).toString()); buf = buf.subarray(4 + n); for (const f of heard) f(m); } });
  c.stdin!.on('error', () => undefined); c.on('exit', () => { for (const f of gone) f(); });
  return { postMessage: (m) => { const b = Buffer.from(JSON.stringify(m)), h = Buffer.alloc(4); h.writeUInt32LE(b.length); c.stdin!.write(Buffer.concat([h, b])); }, disconnect: () => c.stdin!.end(), onMessage: { addListener: (f) => heard.push(f) }, onDisconnect: { addListener: (f) => gone.push(f) } };
}
function browser(w: Watch[], meta: Record<string, unknown> = {}): Local & { w: Map<string, Watch>; m: Map<string, unknown> } {
  const s = { w: new Map(w.map((x) => [x.id, x])), m: new Map(Object.entries(meta)) };
  return { ...s, all: async () => [...s.w.values()], get: async (k, d) => (s.m.has(k) ? structuredClone(s.m.get(k)) : d) as typeof d, set: async (k, v) => { s.m.set(k, structuredClone(v)); }, remove: async (l) => { for (const i of l) s.w.delete(i); }, clear: async () => s.w.clear() };
}
const watch = (i: number, ms = 60_000): Watch => ({ id: `w${i}`, videoId: `vid${i}`, title: `Título ${i} "x"`, channel: 'C', channelId: null, kind: 'video', ts: 1_760_000_000_000 + i * 60_000, ms, exact: true, length: 100, reached: null, source: 'extension', device: null } as unknown as Watch);
const many = (n: number) => Array.from({ length: n }, (_, i) => watch(i)); const none = { changed: () => undefined };

describe.skipIf(!program)('the line to the helper', () => {
  it('moves the history, checks it, and leaves the browser its copy', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tv-line-')), b = browser(many(5000), { imports: [{ id: 'f1' }], profiles: ['Me'], look: { x: 1 } }), h = helperLine(() => line(dir), b, none);
    expect(await h.moved()).toBe(true); expect(b.m.get('historyMoved')).toBeTruthy(); expect(b.w.size).toBe(5000);
    expect(await h.all()).toEqual(many(5000)); expect(await h.get('imports', [])).toEqual([{ id: 'f1' }]); expect(await h.get('linkId', 'none')).toBe('none');
    // recording: the same watch grows; what is kept in memory agrees with the file
    await h.put([watch(5000, 3000)]); await h.put([watch(5000, 6000)]); await h.remove(['w1', 'w2']); const mine = await h.all(); expect(mine.length).toBe(4999); expect(mine.at(-1)!.ms).toBe(6000); expect(b.w.has('w1')).toBe(false);
    // a second browser with a part of it, and with something of its own
    const c = browser([watch(3, 90_000), { ...watch(9999), id: 'other' }], { profiles: ['Work'], pairedDevices: [{ id: 'p', name: 'Pixel', key: 'K' }], linkId: 'mine' }), k = helperLine(() => line(dir), c, none);
    expect((await k.all.call(null)).length).toBe(4999); expect(await k.moved()).toBe(true); const all = await h.all(); expect(all.length).toBe(5000); expect(all.find((w) => w.id === 'w3')!.ms).toBe(90_000); expect(await k.all()).toEqual(all); expect(await h.get('profiles', [])).toEqual(['Me', 'Work']);
    await h.clear(); expect(await k.all()).toEqual([]); expect(b.w.size).toBe(0);
  }, 60_000);
  it('keeps what was recorded while the helper was away', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tv-line-')), b = browser(many(3)); let up = true; const h = helperLine(() => { if (!up) throw new Error('not there'); return line(dir); }, b, none);
    expect(await h.moved()).toBe(true); up = false; open.at(-1)!.kill(); await new Promise((r) => setTimeout(r, 200));
    await h.put([watch(7, 1000)]); await h.put([watch(7, 4000)]); await expect(h.all()).rejects.toThrow('not there'); expect(b.m.get('outbox')).toEqual([watch(7, 4000)]);
    up = true; expect((await h.all()).map((w) => [w.id, w.ms])).toEqual([['w0', 60_000], ['w1', 60_000], ['w2', 60_000], ['w7', 4000]]); expect(b.m.get('outbox')).toEqual([]);
  }, 30_000);
  it('stays in the browser when there is no helper, or something did not arrive', async () => {
    const b = browser(many(3)); expect(await helperLine(() => { throw new Error('no helper'); }, b, none).moved()).toBe(false); expect(b.m.get('historyMoved')).toBeUndefined();
    const fake = (helper: number): Line => { let say: (m: unknown) => void = () => undefined; return { disconnect: () => undefined, onDisconnect: { addListener: () => undefined }, onMessage: { addListener: (f) => { say = f; } }, postMessage: (m) => { const q = m as { n: number; type: string; op?: string }; queueMicrotask(() => say(q.type === 'hello' ? { helper, n: q.n } : { type: 'db', n: q.n, value: q.op === 'missing' ? ['w1'] : 1 })); } }; };
    expect(await helperLine(() => fake(6), b, none).moved()).toBe(false); expect(await helperLine(() => fake(7), b, none).moved()).toBe(false); expect(b.m.get('historyMoved')).toBeUndefined(); expect(b.m.get('moveProblem')).toContain('1 watches did not arrive');
  });
});
describe('two browsers with one file', () => {
  it('joins what both had', () => {
    expect(joined('imports', [{ id: 'a', n: 1 }], [{ id: 'a', n: 2 }, { id: 'b' }])).toEqual([{ id: 'a', n: 1 }, { id: 'b' }]); expect(joined('linkId', 'x', 'y')).toBe('x'); expect(joined('linkId', null, 'y')).toBe('y');
    expect(joined('pairedDevices', [{ id: 'p', key: '1' }], [{ id: 'p', key: '2' }, { id: 'q', key: '3', name: 'Old' }])).toEqual([{ id: 'p', key: '1' }, { id: 'q', name: 'Old' }]); expect(joined('shortChecks', { a: true }, { a: false, b: true })).toEqual({ a: true, b: true });
  });
});
