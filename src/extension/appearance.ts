import { start, enhanceSelects } from 'turbothemes';
import { hslToHex, luminance, type ThemeTokens } from '../core/look.ts';

/**
 * The stats page wears the engine's themes (turbothemes, from TurboNZL/turboengine). Everything is built into the extension:
 * no online theme updates (an extension must not download code or styles, and it must not go online on its own), no CDN fonts
 * (they would tell a third party that this page was opened), no Liquid Glass refraction (heavy for a page you read).
 * The choice is remembered in the page's localStorage under `turboviewer.appearance`; the default follows the system's light or dark setting.
 * The picker is the engine's stock one with only the Look and Colours sections (its wallpaper and theme-update sections do not apply here).
 */
export const themes = start({
  persist: true,
  picker: true,
  appearance: { theme: 'system', ui: 'liquid' },
  storagePrefix: 'turboviewer',
  fonts: 'none',
  source: false,
  autoUpdate: false,
  lens: () => false,
});

/** Drop-downs are drawn by the look, never by the OS: call after rendering filters. */
export const themeSelects = () => enhanceSelects();

/** The theme's colours as #rrggbb and its corner radii in px, read from what the engine applied to this page. */
export function readThemeTokens(doc: Document = document): ThemeTokens | null {
  const root = doc.documentElement, cs = getComputedStyle(root);
  const get = (n: string) => hslToHex(cs.getPropertyValue(n));
  const bg = get('--bg'), surface = get('--surface'), raised = get('--raised'), fg = get('--fg'), muted = get('--muted'), accent = get('--accent'), accentFg = get('--accent-fg') ?? '#ffffff', line = get('--line');
  if (!bg || !surface || !raised || !fg || !muted || !accent || !line) return null;
  const probe = doc.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;width:0;height:0';
  const radius = (v: string) => { probe.style.borderRadius = v; const px = parseFloat(getComputedStyle(probe).borderTopLeftRadius); return Number.isFinite(px) ? px : 0; };
  doc.body?.appendChild(probe);
  const ctlR = radius('var(--ctl-r, var(--radius, 8px))'), cardR = radius('var(--card-r, var(--radius, 12px))'), chipR = radius('var(--chip-r, 9999px)');
  probe.remove();
  return { bg, surface, raised, fg, muted, accent, accentFg, line, ctlR, cardR, chipR, dark: luminance(bg) < 0.3 };
}

/** Calls `fn` with the theme's tokens now and whenever the look changes (a pick, or the system switching light/dark). */
export function watchThemeTokens(fn: (t: ThemeTokens) => void): void {
  let timer = 0;
  const run = () => { clearTimeout(timer); timer = window.setTimeout(() => { const t = readThemeTokens(); if (t) fn(t); }, 150); };
  run();
  new MutationObserver(run).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-ui', 'data-mode', 'style', 'class'] });
  themes.onAppearance(run);
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', run);
}
