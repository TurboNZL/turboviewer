/**
 * Linked devices (24 Dec, owner: "Sync now doesn't let the device sync without a re-pair"; "make sure pairing KEEPS the devices linked over LAN - the idea
 * is intermittent data syncs"). The first pairing (a QR code, or accepting on the other device) also hands over a lasting key, inside the sealed history, so
 * from then on the two exchange sealed parts of their history by themselves whenever both are open on the same network. Pure parts; link-sync.ts does the work.
 *
 * On the wire, to a phone's own small server (only a phone can listen by itself; a computer asks):
 *   GET  /turboviewer-sync/link/hello?id=<asker>   {"tv":1,"id":…,"name":…,"want":bool}   want: the person pressed Sync now there
 *   POST /turboviewer-sync/link                    {"from":<asker>,"sealed":…}  ->  {"sealed":…}
 * The sealed parts are backups (backup.ts, AES-GCM) with this `link` beside the watches. Whoever cannot open them learns nothing and changes nothing.
 */
import type { Backup } from './backup.ts';
import type { Watch } from './model.ts';
import { makeCode, normalizeAddress } from './sync.ts';

export type LinkKind = 'phone' | 'computer';
/** A device this one has synced with. `key` is missing for one paired before 24 Dec: it has to be paired once more to be linked. */
export interface Peer { name: string; address: string; last: number; id?: string; key?: string; kind?: LinkKind; fails?: number }
/** What a device says about itself inside a sealed part. `key` comes from the side that showed the code. */
export interface LinkInfo { id: string; name: string; kind: LinkKind; address: string; key?: string }
export type LinkedBackup = Backup & { link?: LinkInfo; full?: boolean };

export const LINK_PATH = '/turboviewer-sync/link';
const ID = /^[a-z0-9]{16}$/, KEY = /^[A-Z0-9]{4}(-[A-Z0-9]{4}){5}$/;
export const newDeviceId = (): string => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => 'abcdefghijklmnopqrstuvwxyz012345'[b % 32]).join('');
/** Twice the pairing code's length: it is kept, not shown for ten minutes. */
export const newKey = (): string => `${makeCode()}-${makeCode()}`;

/** The other device's word about itself, checked; null when there is none (an older TurboViewer). */
export function readLink(j: unknown): LinkInfo | null {
  const l = (j as { link?: Partial<LinkInfo> } | null)?.link;
  if (!l || typeof l.id !== 'string' || !ID.test(l.id)) return null;
  return {
    id: l.id, name: String(l.name ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40) || 'A device', kind: l.kind === 'phone' ? 'phone' : 'computer',
    address: typeof l.address === 'string' ? normalizeAddress(l.address) ?? '' : '', ...(typeof l.key === 'string' && KEY.test(l.key) ? { key: l.key } : {}),
  };
}

/** The list with this device in it: found by its id, else by the name or address an older pairing kept. Newest first. */
export function withPeer(list: Peer[], p: Peer): Peer[] {
  const same = (o: Peer) => (p.id && o.id ? o.id === p.id : (!!p.address && o.address === p.address) || o.name === p.name);
  const old = list.find(same);
  return [{ ...old, ...p, address: p.address || old?.address || '', fails: 0 }, ...list.filter((o) => !same(o))].slice(0, 12);
}

const DAY = 86_400_000;
/** What a sync by itself sends: watches since a day before the last one, not the whole history (so something deleted here is not brought back each time). */
export const recentWatches = (all: Watch[], since: number): Watch[] => all.filter((w) => w.ts + w.ms >= since - DAY);

/** Whether to talk to a device now: often while it answers, rarely once it has been gone a while. */
export function due(p: Peer, now: number, lastTry: number, every = 5 * 60_000): boolean {
  if (!p.key || !p.id) return false;
  return now - lastTry >= Math.min(30 * 60_000, (p.fails ?? 0) > 3 ? every * 2 : 60_000);
}
