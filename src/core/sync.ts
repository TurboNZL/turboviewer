/**
 * LAN sync between the phone app and the extension. The phone serves its history, sealed with a pairing code (backup.ts `seal`), on the
 * local network; the computer fetches it, merges it, and sends its own back the same way. Nothing goes through a server.
 * The code is the key, so it is long (12 characters from 31, about 59 bits) and made fresh each time.
 */
export const SYNC_PORT = 8765;
export const SYNC_PATH = '/turboviewer-sync';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L

export function makeCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const out: string[] = [];
  while (out.length < 12) for (const b of random(16)) if (b < 248 && out.length < 12) out.push(ALPHABET[b % 31]!); // 248 = 8 × 31: no bias
  return `${out.slice(0, 4).join('')}-${out.slice(4, 8).join('')}-${out.slice(8).join('')}`;
}

/** What the person typed, as the code the phone showed (case, spaces and dashes do not matter); null when it cannot be one. */
export function normalizeCode(v: string): string | null {
  const s = v.toUpperCase().replace(/[\s-]/g, '');
  if (s.length !== 12 || [...s].some((c) => !ALPHABET.includes(c))) return null;
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

/** "192.168.1.20", "192.168.1.20:8765" or "http://192.168.1.20:8765" → the sync address on a private network; null for anything else. */
export function normalizeAddress(v: string): string | null {
  const m = /^\s*(?:http:\/\/)?(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?\/?\s*$/.exec(v);
  if (!m) return null;
  const parts = m[1]!.split('.').map(Number);
  if (parts.some((n) => n > 255)) return null;
  const [a, b] = parts as [number, number];
  const privateNet = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  if (!privateNet) return null;
  return `http://${m[1]}:${m[2] ? Number(m[2]) : SYNC_PORT}`;
}

export const DISCOVERY_PORT = 8766;

/** The link a computer shows as a QR code: the phone's camera opens it in TurboViewer, which then needs no typing. Private addresses only. */
export function pairingLink(host: string, port: number, code: string): string | null {
  const addr = normalizeAddress(host), c = normalizeCode(code);
  if (!addr || !c || !Number.isInteger(port) || port < 1024 || port > 65535) return null;
  return `turboviewer://sync?h=${new URL(addr).hostname}&p=${port}&c=${c}`;
}

/** The inverse, as the phone reads it (the Java side, Policy.parsePairing, applies the same rules). */
export function parsePairingLink(link: string): { host: string; port: number; code: string } | null {
  const m = /^turboviewer:\/\/sync\?(.*)$/.exec(link.trim());
  if (!m) return null;
  const q = new URLSearchParams(m[1]), port = Number(q.get('p')), code = normalizeCode(q.get('c') ?? ''), addr = normalizeAddress(q.get('h') ?? '');
  if (!addr || !code || !Number.isInteger(port) || port < 1024 || port > 65535) return null;
  return { host: new URL(addr).hostname, port, code };
}
