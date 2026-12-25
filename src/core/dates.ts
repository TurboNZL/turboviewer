// TurboSuite date rule (owner, 2026-12-14): "1 Mar 2026" wherever people read a date, "2026/03/01" in the backend.
// File and folder names keep dashes (a slash is not allowed in a name), e.g. turboviewer-backup-2026-03-01.json.
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n: number) => String(n).padStart(2, '0');

/** "1 Mar 2026" (local time). */
export const humanDate = (ts: number) => { const d = new Date(ts); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
/** YouTube's "2026-12-23" (or a whole ISO time) -> "23 Dec 2026"; anything else as it came. */
export const dateWords = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s.trim()); return m ? humanDate(new Date(+m[1]!, +m[2]! - 1, +m[3]!).getTime()) : s; };
/** "Mar 2026". */
export const humanMonth = (ts: number) => { const d = new Date(ts); return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
/** "1 Mar 2026, 14:05" (the time in the device's own clock, 12- or 24-hour). */
export const humanDateTime = (ts: number) => `${humanDate(ts)}, ${new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
/** "2026/03/01" (local time): the backend day key. */
export const backendDate = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}/${p2(d.getMonth() + 1)}/${p2(d.getDate())}`; };
/** "2026/03": the backend month key (the first 7 characters of a day key). */
export const backendMonth = (ts: number) => backendDate(ts).slice(0, 7);
/** "2026/03" -> "Mar 2026". */
export const monthKeyLabel = (k: string) => { const [y, m] = k.split('/').map(Number); return y && m ? `${MONTHS[m - 1]} ${y}` : k; };
/** "2026-03-01" for file names. */
export const fileDate = (ts: number) => backendDate(ts).replace(/\//g, '-');
