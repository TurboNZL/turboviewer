/**
 * Opt-in diagnostics: one markdown report sent to a private repository (TurboNZL/turbofeedback, `turboviewer/<date-time>/diagnostics.md`) so a
 * coding session can see what the app does on a real device. The report holds counts, versions, timings and the SHAPE of pages and links only:
 * never a title, a channel, a video id or a search. `parseRepo`, `folderName` and `toBase64` follow the engine's feedback-toolbar module.
 */

export interface AppFacts {
  app?: string; version?: string; sdk?: number; webview?: string; screen?: string; timings?: Record<string, number>; nav?: string[];
  /** latest probe of the YouTube page: what exists in its DOM, by selector/tag name only (round 4: one page) */
  probe?: Probe | null;
  /** round 5: the latest probe of each kind of page (home, watch, shorts, search, …) */
  probes?: Record<string, Probe> | null;
  /** what the page scripts did and saw (Shorts autoplay, unmuting, refused play() calls), names and numbers only */
  events?: Record<string, unknown>[];
}
export interface Probe {
  path?: string; counts?: Record<string, number>; tags?: string[] | Record<string, number>; flags?: Record<string, boolean>;
  look?: Record<string, number | boolean> | null; specVars?: string[]; unthemed?: Record<string, number>;
  /** what the diagnostics recipe measured on this page (see recipe.ts) */
  recipe?: RecipeResults;
}
import { parityLines, type Parity } from './parity.ts';
import { recipeLines, type RecipeResults } from './recipe.ts';
export interface DiagInput { /** the sanitised history sample, only when the person switched it on */ parity?: Parity | null; facts: AppFacts; watches: number; exact: number; untitled: number; unknownChannel: number; accounts: number; imports: number; settings: Record<string, string | number | boolean>;
  /** watches that carry a channel picture address (so the "channel pictures" setting has something to show) */
  avatars?: number; recipeVersion?: number;
  /** the settings page's own look state: theme names only, to debug the style picker */
  appearance?: Record<string, string> }

const p2 = (n: number) => String(n).padStart(2, '0');
export const folderName = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
export const toBase64 = (text: string): string => { const bytes = new TextEncoder().encode(text); let bin = ''; for (const b of bytes) bin += String.fromCharCode(b); return btoa(bin); };
export const parseRepo = (v: string): { owner: string; repo: string } | null => {
  const m = /^\s*([\w.-]+)\/([\w.-]+)\s*$/.exec(v.replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, ''));
  return m ? { owner: m[1]!, repo: m[2]! } : null;
};

/** Only short tag-like words survive: a probe cannot smuggle page text into the report. */
const safeWord = (s: string) => /^[a-z][a-z0-9-]{0,40}$/i.test(s);

export function buildReport(i: DiagInput, now = new Date()): string {
  const f = i.facts, L: string[] = [];
  L.push(`# TurboViewer diagnostics ${folderName(now)}`, '');
  L.push(`App ${f.version ?? '?'}${f.sdk ? ` · Android API ${f.sdk}` : ''}${f.webview ? ` · WebView ${f.webview}` : ''}${f.screen ? ` · screen ${f.screen}` : ''}`, '');
  L.push('## History (counts only)', `- watches: ${i.watches} (${i.exact} measured, ${i.watches - i.exact} imported)`, `- watches with no real title (title is the video id or empty): ${i.untitled}`, `- watches with an unknown channel: ${i.unknownChannel}`, `- accounts: ${i.accounts}, imported files: ${i.imports}`, ...(i.avatars !== undefined ? [`- watches with a channel picture address: ${i.avatars}`] : []), ...(i.recipeVersion !== undefined ? [`- diagnostics recipe version: ${i.recipeVersion}`] : []), '');
  const ap = Object.entries(i.appearance ?? {}).filter(([k, v]) => safeWord(k) && /^[\w .:-]{1,40}$/.test(v));
  if (ap.length) L.push('## Appearance (the settings page)', ...ap.map(([k, v]) => `- ${k}: ${v}`), '');
  if (i.parity) L.push(...parityLines(i.parity));
  const st = Object.entries(i.settings).map(([k, v]) => `- ${k}: ${v}`);
  if (st.length) L.push('## Settings', ...st, '');
  const t = Object.entries(f.timings ?? {}).filter(([k, v]) => safeWord(k) && Number.isFinite(v));
  if (t.length) L.push('## Startup (ms since the app started)', ...t.map(([k, v]) => `- ${k}: ${Math.round(v)}`), '');
  if (f.nav?.length) L.push('## Recent link decisions (host and masked path)', ...f.nav.slice(-40).map((n) => `- ${n.replace(/[`\r\n]/g, ' ').slice(0, 160)}`), '');
  const probes: [string, Probe][] = f.probes ? Object.entries(f.probes) : f.probe ? [['page', f.probe]] : [];
  for (const [kind, p] of probes) {
    if (!safeWord(kind) || !p) continue;
    const c = Object.entries(p.counts ?? {}).filter(([k, v]) => k.length < 80 && Number.isFinite(v));
    L.push(`## YouTube page probe: ${kind}`, `- page: ${(p.path ?? '').replace(/[^\w/*#.-]/g, '?').slice(0, 80)}`);
    for (const [k, v] of c) L.push(`- \`${k.replace(/`/g, '')}\`: ${v}`);
    for (const [k, v] of Object.entries(p.flags ?? {})) if (safeWord(k)) L.push(`- ${k}: ${v ? 'yes' : 'no'}`);
    for (const [k, v] of Object.entries(p.look ?? {})) if (safeWord(k) && (typeof v === 'boolean' || Number.isFinite(v))) L.push(`- look ${k}: ${typeof v === 'boolean' ? (v ? 'yes' : 'no') : v}`);
    const tags = Array.isArray(p.tags) ? p.tags.filter(safeWord).slice(0, 60) : Object.entries(p.tags ?? {}).filter(([k, v]) => safeWord(k) && Number.isFinite(v)).sort((a, b) => b[1] - a[1]).slice(0, 150).map(([k, v]) => `${k} ×${v}`);
    if (tags.length) L.push(`- custom elements seen: ${tags.join(', ')}`);
    const un = Object.entries(p.unthemed ?? {}).filter(([k, v]) => /^[a-z][a-z0-9>-]{0,60}$/i.test(k) && Number.isFinite(v)).sort((a, b) => b[1] - a[1]).slice(0, 40);
    if (un.length) L.push(`- painting a colour outside the theme: ${un.map(([k, v]) => `${k} ×${v}`).join(', ')}`);
    const vars = (p.specVars ?? []).filter(safeWord).slice(0, 150);
    if (vars.length) L.push(`- YouTube colour variables present (--yt-spec-…): ${vars.join(', ')}`);
    L.push(...recipeLines(kind, p.recipe));
    L.push('');
  }
  const evs = (f.events ?? []).slice(-60).map((e) => Object.entries(e ?? {}).filter(([k, v]) => safeWord(k) && (typeof v === 'boolean' || Number.isFinite(v) || (typeof v === 'string' && /^[\w .>-]{0,60}$/.test(v)))).map(([k, v]) => `${k}=${v}`).join(' ')).filter(Boolean);
  if (evs.length) L.push('## Page events (Shorts, autoplay, captions)', ...evs.map((e) => `- ${e}`), '');
  L.push('_Nothing in this report names a video, channel, search, account or person._', '');
  return L.join('\n');
}

export const reportPath = (when: Date) => `turboviewer/${folderName(when)}/diagnostics.md`;

/** Sends the report with one contents-API call. Throws a plain-language error. */
export async function sendReport(repoText: string, token: string, report: string, when = new Date(), fetchFn: typeof fetch = fetch): Promise<string> {
  const r = parseRepo(repoText);
  if (!r) throw new Error('The repository must look like owner/name.');
  if (!token.trim()) throw new Error('Add a token first.');
  const path = reportPath(when);
  const res = await fetchFn(`https://api.github.com/repos/${r.owner}/${r.repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}`, {
    method: 'PUT', headers: { Authorization: `Bearer ${token.trim()}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: `diagnostics: turboviewer ${folderName(when)}`, content: toBase64(report) }),
  });
  if (!res.ok) {
    if ([401, 403, 404].includes(res.status)) throw new Error(`GitHub says ${res.status}: the token cannot write to ${r.owner}/${r.repo}. Use a fine-grained token for that one repository with Contents: Read and write.`);
    throw new Error(`GitHub says ${res.status}.`);
  }
  return path;
}
