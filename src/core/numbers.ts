/**
 * Counts as people read them, cut down and never rounded up (owner, 25 Dec: "405681 should be 405K"): 8586 -> 8.5K, 405,681 views -> 405K views,
 * 1559043 -> 1.5M. Words behind the number stay, and what YouTube shortened itself ("1.2M views") passes through.
 */
export function shortCount(s: string): string {
  const m = /^(\d[\d,]*)(?=$|\s)/.exec(s.trim());
  if (!m) return s;
  const n = Number(m[1]!.replace(/,/g, '')), rest = s.trim().slice(m[1]!.length);
  const cut = (by: number, unit: string) => { const x = n / by; return (x >= 10 ? Math.floor(x) : Math.floor(x * 10) / 10) + unit; };
  return (n >= 1e9 ? cut(1e9, 'B') : n >= 1e6 ? cut(1e6, 'M') : n >= 1e3 ? cut(1e3, 'K') : String(n)) + rest;
}
