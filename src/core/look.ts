/**
 * How YouTube's own page looks inside TurboViewer: the app's theme (the engine look chosen in Settings) laid over YouTube's colours,
 * and the caption style. Pure: the stats page turns its theme into `ThemeTokens`, the page scripts turn a `Look` into CSS.
 */

export type Edge = 'none' | 'shadow' | 'outline';
/** The caption settings TurboViewer can override; each has its own switch (round 23, owner: "each option could be toggled for override individually"). */
export type CaptionKey = 'size' | 'font' | 'edge' | 'color' | 'bg' | 'bgOpacity';
export const CAPTION_KEYS: CaptionKey[] = ['size', 'font', 'edge', 'color', 'bg', 'bgOpacity'];
export interface Captions { size: number; color: string; bg: string; bgOpacity: number; edge: Edge; font: string; /** which settings TurboViewer applies; an off one is left to the video (creators colour captions by speaker or size them for emphasis) */ own: Record<CaptionKey, boolean>; /** 2 = `own` follows the 2026-12-14 rule (off unless the person changed that setting) */ ownV?: 2 }
const allOwn = (on: boolean): Record<CaptionKey, boolean> => ({ size: on, font: on, edge: on, color: on, bg: on, bgOpacity: on });
/** The engine theme's colours as #rrggbb, plus the corner radius of controls and cards in px. */
export interface ThemeTokens { bg: string; surface: string; raised: string; fg: string; muted: string; accent: string; accentFg: string; line: string; ctlR: number; cardR: number; chipR: number; dark: boolean }
/** `page: 'app'` recolours YouTube with the app's theme; `'off'` leaves YouTube's own colours. */
export interface Look { captions: Captions; page: 'app' | 'off'; theme: ThemeTokens | null; quality: Quality; ownPlayer: boolean; playerChosen?: boolean; sponsor?: boolean }
/** YouTube's own names for playback quality, best first; 'auto' leaves the choice to YouTube. */
export const QUALITIES: [string, string][] = [['auto', 'Auto'], ['hd2160', '4K'], ['hd1440', '1440p'], ['hd1080', '1080p'], ['hd720', '720p'], ['large', '480p'], ['medium', '360p'], ['small', '240p'], ['tiny', '144p']];
export type Quality = string;
/** The wanted level, or the best one at or below it that the player offers (levels as the player lists them); null when none fits. */
export function pickQuality(want: string, offered: string[]): string | null {
  if (want === 'auto') return null;
  const order = QUALITIES.map(([v]) => v).filter((v) => v !== 'auto'), i = order.indexOf(want);
  if (i < 0) return null;
  return order.slice(i).find((q) => offered.includes(q)) ?? null;
}

/** YouTube's own remembered quality (`yt-player-quality` in its local storage) for a chosen level: the player then asks for that size from the
 * first second, where changing it once a video plays still brings the first stretch at the larger size. Null on 'auto'. */
export function rememberedQuality(want: string, now: number): string | null {
  const height = ({ hd2160: 2160, hd1440: 1440, hd1080: 1080, hd720: 720, large: 480, medium: 360, small: 240, tiny: 144 } as Record<string, number>)[want];
  return height ? JSON.stringify({ data: JSON.stringify({ quality: height, previousQuality: height }), expiration: now + 30 * 86_400_000, creation: now }) : null;
}

export const CAPTION_SIZES = { min: 50, max: 300, step: 10 } as const;
export const DEFAULT_CAPTIONS: Captions = { size: 100, color: '#ffffff', bg: '#000000', bgOpacity: 0, edge: 'shadow', font: 'default', own: allOwn(false), ownV: 2 };
export const DEFAULT_LOOK: Look = { captions: { ...DEFAULT_CAPTIONS }, page: 'app', theme: null, quality: 'auto', ownPlayer: true };
/** Caption colours offered as swatches (no colour wheel: a native colour input is the OS's control, not the theme's). */
export const CAPTION_TEXT_COLOURS = ['#ffffff', '#ffff00', '#00ffff', '#00ff00', '#ff79c6', '#000000'];
export const CAPTION_BG_COLOURS = ['#000000', '#1f1f26', '#ffffff', '#003366', '#4a0033'];
// (owner 2026-12-14) only YouTube, Small caps and Mono: the rest looked bad; a saved one of them reads as YouTube
export const CAPTION_FONTS: [string, string][] = [['default', 'YouTube'], ['smallcaps', 'Small caps'], ['mono', 'Mono']];

const HEX = /^#[0-9a-f]{6}$/i;
export const hexOr = (v: unknown, d: string): string => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : d);
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

/** Reads a saved look, including the round-4 shape (`page: { mode, accent }`), into the current one. A page theme is on unless switched off. */
/** Defaults that depend on where the code runs: the Android app turns TurboViewer's player controls on unless the person chose otherwise (round 15). */
export const lookDefaults = { ownPlayer: true }; // TurboViewer's player unless switched off (extension too since round 18)
export function normalizeLook(raw: unknown): Look {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { captions?: Partial<Captions>; page?: unknown; theme?: unknown; quality?: unknown; ownPlayer?: unknown; playerChosen?: unknown; sponsor?: unknown };
  const c = r.captions ?? {};
  // round 21: a look saved while the player was off by default (rounds 15b-17) carries ownPlayer:false that nobody chose; only the switch itself counts now
  const chosen = r.playerChosen === true;
  const size = Number(c.size);
  const captions: Captions = {
    size: Number.isFinite(size) ? clamp(Math.round(size), CAPTION_SIZES.min, CAPTION_SIZES.max) : 100,
    color: hexOr(c.color, DEFAULT_CAPTIONS.color), bg: hexOr(c.bg, DEFAULT_CAPTIONS.bg),
    bgOpacity: Number.isFinite(Number(c.bgOpacity)) ? clamp(Number(c.bgOpacity), 0, 100) : DEFAULT_CAPTIONS.bgOpacity,
    edge: c.edge === 'shadow' || c.edge === 'outline' || c.edge === 'none' ? c.edge : DEFAULT_CAPTIONS.edge,
    font: CAPTION_FONTS.some(([v]) => v === c.font) ? c.font! : 'default',
    // older looks had one switch for all ("let each video choose", auto): on meant nothing overridden
    own: allOwn(false), ownV: 2,
  };
  // (owner 2026-12-14) by default the video controls every caption setting; changing one turns its switch on. Looks saved before this
  // (no ownV) had every switch on: keep a switch on only where the setting differs from the default, so nothing unasked is overridden.
  const o = (c as { own?: unknown }).own, v2 = (c as { ownV?: unknown }).ownV === 2;
  for (const k of CAPTION_KEYS) {
    const saved = o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined;
    captions.own[k] = v2 ? saved === true : saved !== false && (c as { auto?: unknown }).auto !== true && captions[k] !== DEFAULT_CAPTIONS[k];
  }
  return { captions, page: r.page === 'off' ? 'off' : 'app', theme: normalizeTokens(r.theme), quality: QUALITIES.some(([v]) => v === r.quality) ? (r.quality as string) : 'auto', ownPlayer: chosen && typeof r.ownPlayer === 'boolean' ? r.ownPlayer : lookDefaults.ownPlayer, ...(chosen ? { playerChosen: true } : {}), ...(r.sponsor === true ? { sponsor: true } : {}) };
}

export function normalizeTokens(raw: unknown): ThemeTokens | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Record<string, unknown>;
  const keys = ['bg', 'surface', 'raised', 'fg', 'muted', 'accent', 'accentFg', 'line'] as const;
  if (!keys.every((k) => typeof t[k] === 'string' && HEX.test(t[k] as string))) return null;
  const px = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? clamp(Number(v), 0, 9999) : d);
  const out = Object.fromEntries(keys.map((k) => [k, (t[k] as string).toLowerCase()])) as Pick<ThemeTokens, (typeof keys)[number]>;
  return { ...out, ctlR: px(t.ctlR, 8), cardR: px(t.cardR, 12), chipR: px(t.chipR, 9999), dark: t.dark !== false };
}

/** "262 83% 66%" (the engine's HSL token form, also with commas or deg) to #rrggbb; null when it is not that. */
export function hslToHex(v: string): string | null {
  const m = /^\s*(-?[\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%\s*$/.exec(v);
  if (!m) return null;
  const h = ((Number(m[1]) % 360) + 360) % 360, s = clamp(Number(m[2]), 0, 100) / 100, l = clamp(Number(m[3]), 0, 100) / 100;
  const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}

/** Relative luminance (0 black, 1 white). */
export function luminance(hex: string): number {
  const n = parseInt(hexOr(hex, '#000000').slice(1), 16);
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map((c) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

export const rgba = (hex: string, a: number) => { const n = parseInt(hexOr(hex, '#000000').slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${clamp(a, 0, 1)})`; };

const EDGES: Record<Edge, string> = { none: 'none', shadow: '0 1px 3px #000,0 0 6px #000', outline: '-1px -1px 0 #000,1px -1px 0 #000,-1px 1px 0 #000,1px 1px 0 #000' };
const FAMILIES: Record<string, string> = { default: 'inherit', sans: 'Roboto,"Helvetica Neue",Arial,"Liberation Sans","DejaVu Sans",sans-serif', serif: 'Georgia,"Times New Roman","Liberation Serif","DejaVu Serif",serif', mono: '"DejaVu Sans Mono","Liberation Mono","Courier New",monospace', monoserif: '"Courier New","Liberation Mono","Nimbus Mono PS",monospace', casual: '"Comic Sans MS","Comic Neue",Chalkboard,Handlee,fantasy', cursive: '"Monotype Corsiva","URW Chancery L","Apple Chancery","Z003",cursive', smallcaps: 'Roboto,Arial,"Liberation Sans",sans-serif' };
export const captionVariant = (f: string) => (f === 'smallcaps' ? 'small-caps' : 'normal');
export const captionScale = (c: Captions) => (c.own.size ? c.size : 100);
export const captionShadow = (e: Edge) => EDGES[e];
export const captionFamily = (f: string) => FAMILIES[f] ?? 'inherit';

/** Caption CSS. The size is not here: YouTube writes each caption's size inline in px, so the page script scales that number (see page-look.ts). */
export function captionCss(c: Captions): string {
  // YouTube's own caption look (white on 75% black, no edge): nothing to override
  // only the settings switched on are written; the rest stay the video's own
  const o = c.own, d: string[] = [];
  const same = (!o.color || c.color === '#ffffff') && (!o.bg || c.bg === '#000000') && (!o.bgOpacity || c.bgOpacity === 75) && (!o.edge || c.edge === 'none') && (!o.font || c.font === 'default');
  if (same) return '';
  if (o.color) d.push(`color:${c.color}!important`);
  if (o.bg || o.bgOpacity) d.push(`background-color:${rgba(o.bg ? c.bg : '#000000', (o.bgOpacity ? c.bgOpacity : 75) / 100)}!important`);
  if (o.edge) d.push(`text-shadow:${EDGES[c.edge]}!important`);
  if (o.font) d.push(`font-family:${captionFamily(c.font)}!important`, `font-variant:${captionVariant(c.font)}!important`);
  if (!d.length) return '';
  return `.ytp-caption-segment,.caption-visual-line .ytp-caption-segment,.captions-text .ytp-caption-segment{${d.join(';')}}`;
}

/**
 * YouTube names its colours as `--yt-spec-*` variables on the root element on both sites (www and m.), light and dark. Overriding them
 * recolours most of the page; buttons and chips also get the theme's corner radius. Best effort: parts that use their own colours stay.
 */
export function pageCss(t: ThemeTokens): string {
  const v: Record<string, string> = {
    'base-background': t.bg, 'raised-background': t.surface, 'menu-background': t.raised, 'brand-background-solid': t.bg,
    'brand-background-primary': rgba(t.bg, 0.98), 'brand-background-secondary': rgba(t.surface, 0.95), 'general-background-a': t.bg,
    'general-background-b': t.surface, 'general-background-c': t.raised, 'additive-background': rgba(t.fg, 0.08), 'badge-chip-background': rgba(t.fg, 0.1),
    'button-chip-background-hover': rgba(t.fg, 0.16), 'touch-response': rgba(t.fg, 0.2), 'outline': t.line, '10-percent-layer': t.line, '5-percent-layer': rgba(t.fg, 0.05),
    'text-primary': t.fg, 'text-secondary': t.muted, 'text-disabled': rgba(t.muted, 0.6), 'text-primary-inverse': t.bg, 'inverted-background': t.fg,
    'icon-active-other': t.fg, 'icon-inactive': t.muted, 'icon-disabled': rgba(t.muted, 0.6), 'call-to-action': t.accent, 'call-to-action-inverse': t.accent,
    'themed-blue': t.accent, 'suggested-action': rgba(t.accent, 0.18), 'static-brand-red': t.accent, 'brand-icon-active': t.accent, 'brand-link-text': t.accent,
    'static-overlay-background-brand': t.accent, 'filled-button-text': t.accentFg, 'error-indicator': t.accent, 'wordmark-text': t.fg, 'mono-filled': t.fg, 'mono-tonal': rgba(t.fg, 0.1),
  };
  const vars = Object.entries(v).map(([k, x]) => `--yt-spec-${k}:${x}!important`).join(';');
  const r = (n: number) => `${Math.round(n)}px`;
  return `html,html[dark],html[darker-dark-theme],:root,body,ytm-app,ytd-app,#app,[dark],[system-icons]{${vars};color-scheme:${t.dark ? 'dark' : 'light'}}`
    + `body,ytm-app,ytd-app,#page-manager,ytm-mobile-topbar-renderer,#masthead-container,ytd-masthead{background-color:${t.bg}!important}`
    + `.yt-spec-button-shape-next,ytm-button-renderer button,.yt-spec-button-shape-next--size-m{border-radius:${r(t.ctlR)}!important}`
    + `.yt-spec-button-shape-next--filled.yt-spec-button-shape-next--call-to-action,.yt-spec-button-shape-next--filled.yt-spec-button-shape-next--overlay-dark{background-color:${t.accent}!important;color:${t.accentFg}!important}`
    + `ytm-chip-cloud-chip-renderer .chip-container,yt-chip-cloud-chip-renderer #chip-container,yt-chip-cloud-chip-renderer .ytChipShapeChip,.ytChipShapeChip{border-radius:${r(t.chipR)}!important}`
    + `ytm-chip-cloud-chip-renderer[aria-selected=true] .chip-container,yt-chip-cloud-chip-renderer[selected] #chip-container,.ytChipShapeActive{background-color:${t.accent}!important;color:${t.accentFg}!important}`
    + `ytm-thumbnail-cover,.media-item-thumbnail-container,ytd-thumbnail,#thumbnail.ytd-thumbnail,yt-thumbnail-view-model{border-radius:${r(t.cardR)}!important;overflow:hidden}`;
}

/** Everything the page script puts in its one style element. */
export function lookCss(l: Look): string {
  return captionCss(l.captions) + (l.page === 'app' && l.theme ? pageCss(l.theme) : '');
}

/** The new inline size of a caption that YouTube drew at `px`, scaled by the setting (100 = YouTube's own size). */
export const scaledCaptionPx = (px: number, size: number) => Math.round(px * clamp(size, CAPTION_SIZES.min, CAPTION_SIZES.max)) / 100;
