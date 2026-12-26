/** Linked devices at work (core/link.ts): the background of the extension and the app's page both use this, over their own store and network. */
import { makeBackup, mergeImports, mergeWatches, parseBackup, seal, unseal, type Sealed } from '../core/backup.ts';
import type { ImportInfo } from '../core/imports.ts';
import { LINK_PATH, newDeviceId, newKey, readLink, recentWatches, withPeer, due, type LinkInfo, type LinkKind, type LinkedBackup, type Peer } from '../core/link.ts';
import { normalizeAddress } from '../core/sync.ts';
import { allWatches, getMeta, homeAddress, putWatches, setMeta } from './db.ts';

export const getPeers = (): Promise<Peer[]> => getMeta<Peer[]>('pairedDevices', []);
export const setPeers = (l: Peer[]): Promise<void> => setMeta('pairedDevices', l) as Promise<void>;

let kind: LinkKind = 'computer', ownAddress = (): string => '';
export function linkSetup(k: LinkKind, address: () => string): void { kind = k; ownAddress = address; }

export async function selfId(): Promise<string> {
  let id = await getMeta('linkId', '');
  if (!id) { id = newDeviceId(); await setMeta('linkId', id); }
  return id;
}
async function self(key?: string): Promise<LinkInfo> {
  return { id: await selfId(), name: await getMeta('device', kind === 'phone' ? 'This phone' : 'This browser'), kind, address: kind === 'computer' ? await homeAddress() : ownAddress(), ...(key ? { key } : {}) };
}
/** This history as a sealed text, with this device's own details in it; `since` 0 is everything. `newLink` adds the lasting key (the side that shows the code). */
export async function sealed(pass: string, since = 0, newLink?: string): Promise<string> {
  const all = await allWatches(), full = !since;
  const b: LinkedBackup = { ...makeBackup(full ? all : recentWatches(all, since), Date.now(), full ? await getMeta<ImportInfo[]>('imports', []) : []), link: await self(newLink), full };
  return JSON.stringify(await seal(b, pass));
}
/** Opens what came, merges it, and says how many watches were new and who sent it. Throws when the key does not fit. */
export async function takeIn(text: string, pass: string): Promise<{ added: number; link: LinkInfo | null; full: boolean }> {
  const j = await unseal(JSON.parse(text) as Sealed, pass), { watches, imports } = parseBackup(j);
  const all = await allWatches(), had = new Map(all.map((w) => [w.id, w.ms])), m = mergeWatches(all, watches);
  const put = m.merged.filter((w) => had.get(w.id) !== w.ms);
  if (put.length) await putWatches(put);
  if (imports.length) { const mine = await getMeta<ImportInfo[]>('imports', []); await setMeta('imports', mergeImports(mine, imports)); }
  return { added: m.added, link: readLink(j), full: (j as LinkedBackup).full !== false };
}
/** Keeps a device after a pairing. `key`: the one this side handed out, else the one that came with its history. */
export async function remember(link: LinkInfo | null, name: string, address: string, key?: string): Promise<Peer> {
  const p: Peer = { name: link?.name ?? (name || 'A device').slice(0, 40), address: normalizeAddress(address) ?? link?.address ?? '', last: Date.now(), ...(link ? { id: link.id, kind: link.kind } : {}) };
  const k = key && link ? key : link?.key; if (k) p.key = k;
  await setPeers(withPeer(await getPeers(), p));
  return p;
}

/** The phone's server got a linked device's part: merge it and answer with ours. '' refuses (unknown device, wrong key). */
export async function answerLink(body: string): Promise<{ reply: string; added: number }> {
  try {
    const o = JSON.parse(body) as { from?: unknown; sealed?: unknown }, peer = (await getPeers()).find((p) => p.id && p.id === o.from && p.key);
    if (!peer) return { reply: '', added: 0 };
    const got = await takeIn(JSON.stringify(o.sealed), peer.key!);
    const mine = await sealed(peer.key!, got.full ? 0 : peer.last || 1);
    await remember(got.link, peer.name, got.link?.address || peer.address, peer.key);
    return { reply: `{"sealed":${mine}}`, added: got.added };
  } catch { return { reply: '', added: 0 }; }
}

/** One plain request on the local network: the answer's text, or null. */
export type Request = (address: string, method: 'GET' | 'POST', path: string, body: string | null) => Promise<string | null>;
export interface Hello { id: string; name: string; want: boolean }
export async function hello(req: Request, address: string): Promise<Hello | null> {
  try {
    const h = JSON.parse(await req(address, 'GET', `${LINK_PATH}/hello?id=${await selfId()}`, null) ?? '') as { tv?: unknown; id?: unknown; name?: unknown; want?: unknown };
    return h.tv === 1 && typeof h.id === 'string' ? { id: h.id, name: String(h.name ?? ''), want: h.want === true } : null;
  } catch { return null; }
}
/** Exchanges parts with a linked device that listens. Resolves to the number of new watches here; throws with words for the person. */
export async function exchange(req: Request, peer: Peer, full: boolean): Promise<number> {
  const since = full ? 0 : peer.last || 1;
  const r = await req(peer.address, 'POST', LINK_PATH, `{"from":${JSON.stringify(await selfId())},"sealed":${await sealed(peer.key!, since)}}`);
  if (!r) throw new Error(`${peer.name} did not take it. If it forgot this device, pair the two again.`);
  const got = await takeIn(JSON.stringify((JSON.parse(r) as { sealed: unknown }).sealed), peer.key!);
  await remember(got.link, peer.name, peer.address, peer.key);
  return got.added;
}

const tried = new Map<string, number>();
let ticking = false;
/** Goes round the linked devices that listen and syncs with the ones that are there. `find`: other addresses to try for a device that moved. */
export async function linkTick(req: Request, find?: () => Promise<string[]>): Promise<{ synced: number; added: number }> {
  const out = { synced: 0, added: 0 };
  if (ticking) return out; ticking = true;
  try {
    const now = Date.now(); let others: string[] | null = null;
    for (const p of await getPeers()) {
      if (p.kind !== 'phone' || !due(p, now, tried.get(p.id ?? '') ?? 0)) continue;
      tried.set(p.id!, now);
      let h: Hello | null = p.address ? await hello(req, p.address) : null, address = p.address;
      if (h?.id !== p.id && find && ((p.fails ?? 0) % 10 === 1 || !p.address)) { // gone from its address: the router may have given it another
        others ??= await find().catch(() => []);
        for (const a of others) { const at = normalizeAddress(a); if (!at) continue; const g = await hello(req, at); if (g?.id === p.id) { h = g; address = at; break; } }
      }
      if (!h || h.id !== p.id) { await setPeers((await getPeers()).map((x) => (x.id === p.id ? { ...x, fails: Math.min(99, (x.fails ?? 0) + 1) } : x))); continue; }
      if (!h.want && now - p.last < 5 * 60_000) continue;
      try { out.added += await exchange(req, { ...p, address }, h.want); out.synced++; } catch { /* the next round */ }
    }
  } finally { ticking = false; }
  return out;
}
/** Sync now with one linked device that listens: everything, both ways. */
export async function syncPeer(req: Request, id: string, find?: () => Promise<string[]>): Promise<{ added: number; name: string }> {
  const p = (await getPeers()).find((x) => x.id === id && x.key); if (!p) throw new Error('This device has to be paired again first.');
  let address = p.address, h: Hello | null = address ? await hello(req, address) : null;
  if (h?.id !== p.id && find) for (const a of await find().catch(() => [])) { const at = normalizeAddress(a); if (!at) continue; h = await hello(req, at); if (h?.id === p.id) { address = at; break; } }
  if (!h || h.id !== p.id) throw new Error(`${p.name} is not there. Open TurboViewer on it, on the same Wi-Fi, and try again.`);
  return { added: await exchange(req, { ...p, address }, true), name: p.name };
}
export { newKey };
