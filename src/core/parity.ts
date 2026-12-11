import type { Watch } from './model.ts';
import { isUnknownChannel } from './heal.ts';

/**
 * A sanitised look at how the history is tracked, for the diagnostics report: whether what the recorder stores and what a Takeout import
 * stores describe the same watches the same way. It holds shapes and numbers only. A title becomes its length and word count; a channel
 * becomes its length and whether an id exists; a video id becomes a number that means nothing outside this report; times become the
 * differences between a recorded watch and its imported twin. Nothing in it can be read back into a title, a name, an id or a date.
 */
export interface SampleLine { n: number; kind: string; source: string; exact: boolean; title: string; channel: string; channelId: string; ms: number; length: number | null; reached: number | null; device: boolean; account: boolean; importFile: boolean; tsMs: boolean }
export interface Parity {
  sample: SampleLine[];
  /** imported watches that have each property, as shares of all imported watches */
  imported: { total: number; unknownChannel: number; noChannelId: number; shorts: number; live: number; titleIsVideoId: number };
  recorded: { total: number; unknownChannel: number; noChannelId: number; shorts: number; live: number; titleIsVideoId: number; noLength: number };
  /** the period both sources cover, in whole days (0 when they do not overlap) */
  overlapDays: number;
  /** inside the overlap: recorded watches, imported watches, pairs of the same video within 24 h, and what has no twin */
  pairs: { recorded: number; imported: number; matched: number; recordedOnly: number; importedOnly: number; deltaMinutes: Record<string, number>; sameKind: number; sameChannel: number };
  /** the file shapes seen by the importer (keys, headers, products, detail names), by name */
  files: FileShape[];
}
export interface FileShape { entries: number; keys: Record<string, number>; headers: Record<string, number>; products: Record<string, number>; details: Record<string, number>; titlePrefixes: Record<string, number>; urlShapes: Record<string, number>; timeShapes: Record<string, number>; subtitleCounts: Record<string, number>; skipped: { ads: number; noVideo: number; other: number } }

const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
// eslint-disable-next-line no-control-regex
const nonAscii = (s: string) => /[^\x00-\x7f]/.test(s);
/** "title 34 chars 6 words, non-ASCII" and nothing of the text. */
export const titleShape = (t: string, videoId: string): string => `${t === videoId ? 'is the video id' : !t.trim() ? 'empty' : t === 'Untitled' ? 'placeholder' : `${t.length} chars ${words(t)} words`}${t !== videoId && nonAscii(t) ? ', non-ASCII' : ''}${/ - YouTube$/.test(t) ? ', ends with " - YouTube"' : ''}${t !== t.trim() ? ', padded' : ''}`;
export const channelShape = (c: string): string => (isUnknownChannel(c) ? (c.trim() ? 'placeholder' : 'empty') : `${c.length} chars${nonAscii(c) ? ', non-ASCII' : ''}`);
export const idShape = (id: string | null): string => (!id ? 'none' : /^UC[\w-]{22}$/.test(id) ? 'UC+22' : `other (${id.length} chars)`);

const bucket = (min: number) => (min < -60 ? '< -60' : min < -10 ? '-60..-10' : min < -2 ? '-10..-2' : min <= 2 ? '-2..2' : min <= 10 ? '2..10' : min <= 60 ? '10..60' : '> 60');
const BUCKETS = ['< -60', '-60..-10', '-10..-2', '-2..2', '2..10', '10..60', '> 60'];

const share = (rows: Watch[], f: (w: Watch) => boolean) => rows.filter(f).length;

export function buildParity(all: Watch[], files: FileShape[] = [], sampleSize = 12): Parity {
  const rec = all.filter((w) => w.source === 'extension'), imp = all.filter((w) => w.source === 'takeout');
  const num = new Map<string, number>(); const idx = (id: string) => num.get(id) ?? (num.set(id, num.size + 1), num.size);
  const newest = (rows: Watch[]) => [...rows].sort((a, b) => b.ts - a.ts).slice(0, sampleSize);
  const sample: SampleLine[] = [...newest(rec), ...newest(imp)].map((w) => ({ n: idx(w.videoId), kind: w.kind, source: w.source, exact: w.exact, title: titleShape(w.title, w.videoId), channel: channelShape(w.channel), channelId: idShape(w.channelId), ms: w.ms, length: w.length, reached: w.reached, device: !!w.device, account: !!w.account, importFile: !!w.importId, tsMs: w.ts % 1000 !== 0 }));
  const base = (rows: Watch[]) => ({ total: rows.length, unknownChannel: share(rows, (w) => isUnknownChannel(w.channel)), noChannelId: share(rows, (w) => !w.channelId), shorts: share(rows, (w) => w.kind === 'short'), live: share(rows, (w) => w.kind === 'live'), titleIsVideoId: share(rows, (w) => w.title === w.videoId) });

  // the overlap: from the first recorded start to the last recorded end, limited to what the import covers
  let overlapDays = 0;
  const pairs = { recorded: 0, imported: 0, matched: 0, recordedOnly: 0, importedOnly: 0, deltaMinutes: Object.fromEntries(BUCKETS.map((b) => [b, 0])) as Record<string, number>, sameKind: 0, sameChannel: 0 };
  const recEx = rec.filter((w) => w.exact);
  if (recEx.length && imp.length) {
    const from = Math.max(Math.min(...recEx.map((w) => w.ts - w.ms)), Math.min(...imp.map((w) => w.ts))), to = Math.min(Math.max(...recEx.map((w) => w.ts)), Math.max(...imp.map((w) => w.ts)));
    if (to > from) {
      overlapDays = Math.max(1, Math.round((to - from) / 86_400_000));
      const r = recEx.filter((w) => w.ts - w.ms >= from && w.ts <= to), i = imp.filter((w) => w.ts >= from && w.ts <= to);
      pairs.recorded = r.length; pairs.imported = i.length;
      const byVideo = new Map<string, Watch[]>();
      for (const w of i) (byVideo.get(w.videoId) ?? byVideo.set(w.videoId, []).get(w.videoId)!).push(w);
      const used = new Set<string>();
      for (const w of r) {
        const start = w.ts - w.ms;
        const cand = (byVideo.get(w.videoId) ?? []).filter((x) => !used.has(x.id) && Math.abs(x.ts - start) <= 86_400_000).sort((a, b) => Math.abs(a.ts - start) - Math.abs(b.ts - start))[0];
        if (!cand) { pairs.recordedOnly++; continue; }
        used.add(cand.id); pairs.matched++;
        pairs.deltaMinutes[bucket((cand.ts - start) / 60_000)]!++;
        if (cand.kind === w.kind) pairs.sameKind++;
        if (cand.channelId && w.channelId ? cand.channelId === w.channelId : cand.channel.toLowerCase() === w.channel.toLowerCase()) pairs.sameChannel++;
      }
      pairs.importedOnly = i.length - used.size;
    }
  }
  return { sample, imported: base(imp), recorded: { ...base(rec), noLength: share(rec, (w) => w.exact && !w.length) }, overlapDays, pairs, files };
}

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '–');
const safeKey = (k: string) => /^[\w .:/*<>@?&…-]{1,60}$/.test(k);
const tally = (m: Record<string, number>) => Object.entries(m).filter(([k, v]) => safeKey(k) && Number.isFinite(v)).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} ×${v}`).join(', ');

/** The report's section: markdown with shapes and numbers. */
export function parityLines(p: Parity): string[] {
  const L: string[] = ['## Watch history parity (shapes only)', ''];
  const a = p.recorded, b = p.imported;
  L.push(`- recorded: ${a.total} (unknown channel ${a.unknownChannel}, no channel id ${a.noChannelId}, shorts ${a.shorts}, live ${a.live}, title is the video id ${a.titleIsVideoId}, measured but no length ${a.noLength})`);
  L.push(`- imported: ${b.total} (unknown channel ${b.unknownChannel}, no channel id ${b.noChannelId}, shorts ${b.shorts} = ${pct(b.shorts, b.total)}, live ${b.live}, title is the video id ${b.titleIsVideoId})`);
  if (p.overlapDays) {
    const x = p.pairs;
    L.push(`- period both cover: ${p.overlapDays} days; recorded ${x.recorded}, imported ${x.imported}; matched ${x.matched} (${pct(x.matched, x.recorded)} of recorded); recorded with no imported twin ${x.recordedOnly}; imported with no recorded twin ${x.importedOnly}`);
    L.push(`- imported time minus recorded start, in minutes: ${BUCKETS.map((k) => `${k}: ${x.deltaMinutes[k] ?? 0}`).join(' · ')}`);
    L.push(`- twins agreeing on kind: ${x.sameKind}/${x.matched}, on channel: ${x.sameChannel}/${x.matched}`);
  } else L.push('- the recorded and imported watches do not overlap in time, so they cannot be compared yet');
  L.push('', '### Sample (newest recorded, then newest imported; video numbers mean nothing outside this report)');
  for (const s of p.sample) L.push(`- #${s.n} ${s.source} ${s.kind}${s.exact ? '' : ' (no duration)'} · title ${s.title} · channel ${s.channel}, id ${s.channelId} · ${s.ms} ms${s.length !== null ? ` of ${s.length} s` : ''}${s.reached !== null ? `, reached ${s.reached} s` : ''} · device ${s.device ? 'set' : 'none'}, profile ${s.account ? 'set' : 'none'}${s.importFile ? ', from a file' : ''}${s.tsMs ? ', time has milliseconds' : ''}`);
  for (const [i, f] of p.files.entries()) {
    L.push('', `### Imported file ${i + 1} (the shape of the JSON, no values)`, `- entries ${f.entries}; skipped: ads ${f.skipped.ads}, no video ${f.skipped.noVideo}, other ${f.skipped.other}`);
    for (const [k, v] of [['keys', f.keys], ['headers', f.headers], ['products', f.products], ['details', f.details], ['title starts', f.titlePrefixes], ['link shapes', f.urlShapes], ['time shapes', f.timeShapes], ['subtitles per entry', f.subtitleCounts]] as const) { const t = tally(v); if (t) L.push(`- ${k}: ${t}`); }
  }
  L.push('');
  return L;
}
