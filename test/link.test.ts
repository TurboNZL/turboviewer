import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Watch } from '../src/core/model.ts';
import { due, newDeviceId, newKey, readLink, withPeer, type Peer } from '../src/core/link.ts';
import { mergeWatches } from '../src/core/backup.ts';

// two devices in one process: the store below is whichever one is "in use"
const { box } = vi.hoisted(() => ({ box: { cur: null as unknown as { w: Map<string, unknown>; m: Map<string, unknown> } } }));
vi.mock('../src/extension/db.ts', () => ({
  homeAddress: async () => '',
  allWatches: async () => [...box.cur.w.values()], putWatches: async (l: { id: string }[]) => { for (const x of l) box.cur.w.set(x.id, x); },
  getMeta: async (k: string, d: unknown) => (box.cur.m.has(k) ? structuredClone(box.cur.m.get(k)) : d), setMeta: async (k: string, v: unknown) => { box.cur.m.set(k, structuredClone(v)); },
}));
const L = await import('../src/extension/link-sync.ts');

const store = (device: string) => ({ w: new Map<string, unknown>(), m: new Map<string, unknown>([['device', device]]) });
const watch = (n: number, ts: number, ms = 60_000): Watch => ({ id: `w${n}`, videoId: `vid${String(n).padStart(8, '0')}`, title: `T${n}`, channel: 'C', channelId: null, kind: 'video', ts, ms, exact: true } as unknown as Watch);
const NOW = Date.now(), OLD = NOW - 40 * 86_400_000;
let pc: ReturnType<typeof store>, phone: ReturnType<typeof store>, up = true, want = false, calls = 0;
const as = async <T>(s: typeof pc, k: 'phone' | 'computer', f: () => Promise<T>): Promise<T> => { const was = box.cur; box.cur = s; L.linkSetup(k, () => (k === 'phone' ? '192.168.1.9:8765' : '')); try { return await f(); } finally { box.cur = was; L.linkSetup('computer', () => ''); } };
// what the phone's server does (LanSync.java)
const net = async (_a: string, method: string, path: string, body: string | null): Promise<string | null> => {
  if (!up) return null;
  if (path.includes('/link/hello')) return JSON.stringify({ tv: 1, id: await as(phone, 'phone', () => L.selfId()), name: 'Pixel', want });
  if (path.endsWith('/link') && method === 'POST') { calls++; return (await as(phone, 'phone', () => L.answerLink(body!))).reply || null; }
  return null;
};
async function pair(): Promise<void> { // the computer shows a code, the phone takes its history and sends its own
  const code = 'ABCD-EFGH-JKMN', key = newKey();
  const mine = await L.sealed(code, 0, key);
  const back = await as(phone, 'phone', async () => { const r = await L.takeIn(mine, code); await L.remember(r.link, 'pc', ''); return L.sealed(code); });
  const r = await L.takeIn(back, code); await L.remember(r.link, 'phone', '', key);
}
beforeEach(() => { pc = store('Helium'); phone = store('Pixel'); box.cur = pc; up = true; want = false; calls = 0; pc.w.set('w1', watch(1, OLD)); phone.w.set('w2', watch(2, OLD)); L.linkSetup('computer', () => ''); });

describe('linked devices', () => {
  it('pairs once, keeps the key and the phone’s address on the computer, and both have everything', async () => {
    await pair();
    const p = pc.m.get('pairedDevices') as Peer[], q = phone.m.get('pairedDevices') as Peer[];
    expect([p[0]!.name, p[0]!.kind, p[0]!.address]).toEqual(['Pixel', 'phone', 'http://192.168.1.9:8765']);
    expect(p[0]!.key).toBe(q[0]!.key); expect(q[0]!.kind).toBe('computer');
    expect([pc.w.size, phone.w.size]).toEqual([2, 2]);
  });
  it('Sync now needs no new pairing and brings what each has', async () => {
    await pair(); pc.w.set('w3', watch(3, NOW)); phone.w.set('w4', watch(4, OLD + 5));
    const r = await L.syncPeer(net, (pc.m.get('pairedDevices') as Peer[])[0]!.id!);
    expect(r).toEqual({ added: 1, name: 'Pixel' }); expect([pc.w.size, phone.w.size]).toEqual([4, 4]);
  });
  it('a sync by itself sends only what is new, so an old watch deleted on one side is not brought back', async () => {
    await pair(); phone.w.delete('w1'); phone.w.set('w5', watch(5, NOW));
    const list = pc.m.get('pairedDevices') as Peer[]; pc.m.set('pairedDevices', list.map((p) => ({ ...p, last: NOW - 3_600_000 })));
    expect(await L.linkTick(net)).toEqual({ synced: 1, added: 1 });
    expect(phone.w.has('w1')).toBe(false); expect(pc.w.has('w5')).toBe(true);
  });
  it('refuses a device it does not know or one with another key, and says when a phone is not there', async () => {
    await pair(); const id = (pc.m.get('pairedDevices') as Peer[])[0]!.id!;
    phone.m.set('pairedDevices', []);
    await expect(L.syncPeer(net, id)).rejects.toThrow(/pair the two again/);
    up = false; await expect(L.syncPeer(net, id)).rejects.toThrow(/is not there/);
    expect(pc.w.size).toBe(2);
  });
  it('finds a phone whose address changed', async () => {
    await pair(); const l = pc.m.get('pairedDevices') as Peer[]; pc.m.set('pairedDevices', l.map((p) => ({ ...p, address: 'http://192.168.1.2:8765' })));
    const moved: typeof net = async (a, ...r) => (a === 'http://192.168.1.77:8765' ? net(a, ...r) : null);
    await L.syncPeer(moved, l[0]!.id!, async () => ['192.168.1.5:8765', '192.168.1.77:8765']);
    expect((pc.m.get('pairedDevices') as Peer[])[0]!.address).toBe('http://192.168.1.77:8765');
  });
  it('checks what the other side says about itself, keeps old pairings in the list, and takes the longer of one watch', () => {
    expect(readLink({ link: { id: 'x' } })).toBeNull();
    const l = readLink({ link: { id: newDeviceId(), name: '<b>P</b>', kind: 'phone', address: '8.8.8.8:1', key: 'no' } })!;
    expect([l.name, l.address, l.key]).toEqual(['bP/b', '', undefined]);
    expect(withPeer([{ name: 'Pixel', address: '', last: 1 }], { name: 'Pixel', address: '', last: 2, id: 'a', key: 'k' })).toHaveLength(1);
    expect(due({ name: '', address: '', last: 0 }, NOW, 0)).toBe(false);
    const m = mergeWatches([watch(1, 5, 3000)], [watch(1, 5, 90_000)]); expect([m.added, m.merged[0]!.ms]).toEqual([0, 90_000]);
  });
});
