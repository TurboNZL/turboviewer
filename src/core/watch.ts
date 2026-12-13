/** Pure helpers of TurboViewer's own video player screen (src/extension/watch-ui.ts). */
export const QUALITY_NAMES: Record<string, string> = { auto: 'Auto', hd2160: '4K', hd1440: '1440p', hd1080: '1080p', hd720: '720p', large: '480p', medium: '360p', small: '240p', tiny: '144p' };
export const RATES = [0.75, 1, 1.25, 1.5, 2];
export const nextRate = (r: number) => { const i = RATES.indexOf(r); return i < 0 ? 1 : RATES[(i + 1) % RATES.length]!; };
export function clock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}
/** The next quality in the cycle: Auto, then each level the player offers (best first), then Auto again. */
export function nextQuality(cur: string, offered: string[]): string {
  const order = ['auto', ...Object.keys(QUALITY_NAMES).filter((q) => q !== 'auto' && offered.includes(q))];
  return order[(Math.max(0, order.indexOf(cur)) + 1) % order.length]!;
}

