/**
 * The diagnostics recipe: WHAT the report measures, as data in the project's repository (diagnostics/recipe.json), so it can change without a
 * new app. The settings page fetches it (only with diagnostics switched on) and hands it to the page script, which can only count elements,
 * list tag and attribute names, read the host of a picture address, read a few layout numbers, describe the shape (key names) of
 * YouTube's data and count what the app's feed parser made of it (`feed`). A recipe is never code. This validates it and turns the results into report lines that cannot hold page text.
 */
export const RECIPE_URL = 'https://raw.githubusercontent.com/TurboNZL/turboviewer/main/diagnostics/recipe.json';
export const MEASURES = ['count', 'tags', 'attrNames', 'srcHost', 'rect', 'style', 'shape', 'videos', 'feed'] as const;
export type Measure = (typeof MEASURES)[number];
export interface RecipeProbe { id: string; pages?: string[]; selector?: string; measure: Measure; props?: string[]; data?: string; depth?: number }
export interface Recipe { version: number; note?: string; probes: RecipeProbe[] }

const PAGES = ['home', 'shorts', 'watch', 'search', 'subscriptions', 'library', 'channel', 'other'];
const ID = /^[a-z][a-zA-Z0-9-]{0,40}$/;

/** A recipe that is well formed and within limits, or null. Unknown fields and measures are dropped, not trusted. */
export function validateRecipe(raw: unknown): Recipe | null {
  const r = raw as Partial<Recipe> | null;
  if (!r || typeof r !== 'object' || !Number.isInteger(r.version) || !Array.isArray(r.probes)) return null;
  const probes: RecipeProbe[] = [];
  for (const p of r.probes.slice(0, 40) as Partial<RecipeProbe>[]) {
    if (!p || typeof p.id !== 'string' || !ID.test(p.id) || !MEASURES.includes(p.measure as Measure)) continue;
    const needsSel = p.measure !== 'shape' && p.measure !== 'videos' && p.measure !== 'feed';
    if (needsSel && (typeof p.selector !== 'string' || !p.selector || p.selector.length > 400)) continue;
    probes.push({
      id: p.id, measure: p.measure as Measure,
      ...(Array.isArray(p.pages) ? { pages: p.pages.filter((x): x is string => PAGES.includes(x as string)) } : {}),
      ...(needsSel ? { selector: p.selector } : {}),
      ...(Array.isArray(p.props) ? { props: p.props.filter((x): x is string => typeof x === 'string' && /^[a-z-]{3,30}$/.test(x)).slice(0, 12) } : {}),
      ...(typeof p.data === 'string' && PAGES.includes(p.data) ? { data: p.data } : {}),
      ...(Number.isInteger(p.depth) ? { depth: Math.max(1, Math.min(10, p.depth as number)) } : {}),
    });
  }
  return { version: r.version as number, ...(typeof r.note === 'string' ? { note: r.note.slice(0, 200) } : {}), probes };
}

/** A key that can only be an API field name (camel case words), never an id, a title or a name. */
export function wordKey(k: string): boolean {
  if (!/^[a-z][a-zA-Z]{2,39}\d{0,2}$/.test(k)) return false;
  return !((k.length === 11 || k.length === 24) && (k.match(/[A-Z]/g) ?? []).length >= 3);
}

/** A result value as report text: numbers, booleans, enum-like or tag-like words, and nested objects of those; anything else becomes "?". */
export function safeValue(v: unknown, depth = 0): string {
  if (v === null || v === undefined) return 'none';
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 10) / 10) : '?';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'string') return /^(rgba?\([\d., ]+\)|-?[\d.]+(px|%|em)?|[A-Za-z][A-Za-z0-9_-]{0,40}|[a-z0-9.-]{3,60})$/.test(v) ? v : '?';
  if (depth > 9) return '…';
  if (Array.isArray(v)) return `[${v.slice(0, 12).map((x) => safeValue(x, depth + 1)).join(', ')}]`;
  if (typeof v === 'object') return `{${Object.entries(v as Record<string, unknown>).filter(([k]) => wordKey(k) || /^[a-z][a-z0-9-]{0,40}$/.test(k) || /^[a-z0-9.-]{3,60}$/.test(k) || k === '[]' || k === '…').slice(0, 40).map(([k, x]) => `${k}: ${safeValue(x, depth + 1)}`).join(', ')}}`;
  return '?';
}

export const ENUM_OK = /^(SHORTS|LIVE|UPCOMING|DEFAULT|NORMAL|DISABLED|ENABLED|TRUE|FALSE|UNKNOWN|NONE)$|^(BADGE|ICON|STYLE|SIZE|LAYOUT|TYPE|OVERLAY|THUMBNAIL|WATCH|TEXT|BUTTON|RENDERER|WEB|MOBILE|DESKTOP|GENERAL|NAVIGATION|PAGE|VIDEO|CONTINUATION|FEED|ENGAGEMENT|ELEMENTS|YT)(_[A-Z]{2,14}){1,5}$/;
const SHAPE_WORDS = new Set(['str', 'num', 'bool', 'null', 'empty', '…', '[…]', '{…}', 'more', 'undefined', 'object', 'string', 'number', 'boolean']);
/** Like safeValue, but for a data shape: a string is kept only when it is one of the shape's own words or a known YouTube enum. */
function shapeValue(v: unknown, depth = 0): string {
  if (typeof v === 'string') return SHAPE_WORDS.has(v) || ENUM_OK.test(v) ? v : (v.includes('|') && v.split('|').every((x) => SHAPE_WORDS.has(x)) ? v : '?');
  if (depth > 9) return '…';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '?';
  if (Array.isArray(v)) return `[${v.slice(0, 12).map((x) => shapeValue(x, depth + 1)).join(', ')}]`;
  if (v && typeof v === 'object') return `{${Object.entries(v as Record<string, unknown>).filter(([k]) => wordKey(k) || k === '[]' || k === 'of' || k === '…').slice(0, 40).map(([k, x]) => `${k}: ${shapeValue(x, depth + 1)}`).join(', ')}}`;
  return safeValue(v, depth);
}

/** The `shape` result is a JSON string from the page; it is parsed and printed through `safeValue` so only key names and enum words survive. */
export function shapeText(s: unknown): string {
  if (typeof s !== 'string') return safeValue(s);
  if (s === 'none') return 'none';
  try { return shapeValue(JSON.parse(s)).slice(0, 14000); } catch { return '?'; }
}

export interface RecipeResults { v?: number; results?: Record<string, unknown> }

export function recipeLines(kind: string, r: RecipeResults | undefined): string[] {
  if (!r?.results) return [];
  const L = [`- recipe v${Number(r.v) || 0} results:`];
  for (const [id, v] of Object.entries(r.results)) {
    if (!ID.test(id)) continue;
    const isShape = typeof v === 'string' && (v.startsWith('{') || v === 'none');
    L.push(`  - ${id}: ${isShape ? shapeText(v) : safeValue(v)}`);
  }
  void kind;
  return L;
}
