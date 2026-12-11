import { hourLabel, formatDuration } from '../core/model.ts';
import type { SeriesPoint } from '../core/stats.ts';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);


/** Bars with a label under every `every`th one. Titles give the exact value on hover (and to screen readers). */
export function bars(points: { label: string; full: string; value: number }[], o: { height?: number; width?: number; fmt: (v: number) => string; every?: number; color?: string }): string {
  const W = o.width ?? 640, H = o.height ?? 140, pad = 22, n = points.length;
  if (!n) return '<p class="muted">Nothing to show for this range yet.</p>';
  const max = Math.max(...points.map((p) => p.value), 1), bw = (W - 8) / n, every = o.every ?? Math.max(1, Math.ceil(n / 8));
  const rects = points.map((p, i) => {
    const h = Math.max(p.value > 0 ? 1.5 : 0, (p.value / max) * (H - pad - 4));
    return `<rect x="${(4 + i * bw + bw * 0.12).toFixed(1)}" y="${(H - pad - h).toFixed(1)}" width="${Math.max(1, bw * 0.76).toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="${o.color ?? 'hsl(var(--accent))'}"><title>${esc(p.full)}: ${esc(o.fmt(p.value))}</title></rect>`;
  }).join('');
  const labels = points.map((p, i) => (i % every === 0 ? `<text x="${(i === 0 ? 4 : 4 + i * bw + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : 'middle'}">${esc(p.label)}</text>` : '')).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart">${rects}${labels}</svg>`;
}

export const hourChart = (byHour: number[], fmt: (v: number) => string) => bars(byHour.map((v, h) => ({ label: hourLabel(h), full: hourLabel(h), value: v })), { fmt, every: 3, width: 320, height: 130 });

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const weekdayChart = (by: number[]) => bars(by.map((v, i) => ({ label: DAYS[i], full: DAYS[i], value: v })), { fmt: (v) => `${v} watches`, every: 1, height: 130, width: 320 });

/** weekday x hour grid, darker = more watches */
export function clockChart(clock: number[][]): string {
  const max = Math.max(1, ...clock.flat()), cw = 22, ch = 18, left = 34, top = 4;
  let cells = '';
  clock.forEach((row, d) => row.forEach((v, h) => { cells += `<rect x="${left + h * cw}" y="${top + d * ch}" width="${cw - 2}" height="${ch - 2}" rx="3" fill="hsl(var(--accent))" fill-opacity="${v ? (0.12 + 0.88 * v / max).toFixed(2) : 0.05}"><title>${DAYS[d]} ${hourLabel(h)}: ${v} watches</title></rect>`; }));
  const rows = DAYS.map((n, d) => `<text font-size="8" x="0" y="${top + d * ch + 13}">${n}</text>`).join('');
  const cols = [0, 3, 6, 9, 12, 15, 18, 21].map((h) => `<text font-size="8" x="${left + h * cw}" y="${top + 7 * ch + 14}">${hourLabel(h)}</text>`).join('');
  return `<svg class="chart" viewBox="0 0 ${left + 24 * cw} ${top + 7 * ch + 22}" role="img" aria-label="Weekday by hour heatmap">${cells}${rows}${cols}</svg>`;
}

/** A year of days, one column per week, like a contribution calendar. `end` is the last day shown. */
export function calendar(playsByDay: Map<string, number>, end: number): string {
  const cell = 11, gap = 2, weeks = 53, left = 0, top = 14;
  const last = new Date(end); last.setHours(0, 0, 0, 0);
  const lastMon = (last.getDay() + 6) % 7; // 0 = Monday
  const start = new Date(last.getFullYear(), last.getMonth(), last.getDate() - lastMon - (weeks - 1) * 7);
  const max = Math.max(1, ...playsByDay.values());
  let cells = '', months = '', lastMonth = -1;
  for (let w = 0; w < weeks; w++) {
    for (let d = 0; d < 7; d++) {
      const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d);
      if (day > last) continue;
      const k = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`, v = playsByDay.get(k) ?? 0;
      cells += `<rect x="${left + w * (cell + gap)}" y="${top + d * (cell + gap)}" width="${cell}" height="${cell}" rx="2" fill="hsl(var(--accent))" fill-opacity="${v ? (0.2 + 0.8 * v / max).toFixed(2) : 0.06}"><title>${day.toDateString()}: ${v} watches</title></rect>`;
    }
    const first = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7);
    if (first.getMonth() !== lastMonth && first.getDate() <= 7) { months += `<text font-size="8" x="${left + w * (cell + gap)}" y="10">${first.toLocaleString('en', { month: 'short' })}</text>`; lastMonth = first.getMonth(); }
  }
  return `<svg class="chart" viewBox="0 0 ${left + weeks * (cell + gap)} ${top + 7 * (cell + gap)}" role="img" aria-label="Watches per day over the last year">${months}${cells}</svg>`;
}

export const series = (points: SeriesPoint[], by: 'ms' | 'plays') => bars(points, { fmt: (v) => (by === 'ms' ? formatDuration(v) : `${v} watches`), width: 900, height: 170 });

/** One stacked bar for shares, with a legend underneath. */
export function split(parts: { label: string; value: number; color: string }[]): string {
  const W = 640, total = parts.reduce((a, p) => a + p.value, 0);
  if (!total) return '';
  let x = 0;
  const rects = parts.filter((p) => p.value > 0).map((p) => { const w = (p.value / total) * W; const r = `<rect x="${x.toFixed(1)}" y="0" width="${w.toFixed(1)}" height="14" fill="${p.color}"><title>${esc(p.label)}: ${Math.round(p.value / total * 100)}%</title></rect>`; x += w; return r; }).join('');
  const legend = parts.map((p) => `<span class="key"><i style="background:${p.color}"></i>${esc(p.label)} ${Math.round(p.value / total * 100)}%</span>`).join('');
  return `<svg class="chart split" viewBox="0 0 ${W} 14" preserveAspectRatio="none" role="img" aria-label="Share">${rects}</svg><div class="legend">${legend}</div>`;
}
