import { lookCss, normalizeLook, scaledCaptionPx, type Look } from '../core/look.ts';

/**
 * Puts the app's look on YouTube's page (both the Android app's WebViews and youtube.com with the extension): one style element for colours
 * and caption style, and caption SIZE by scaling the px size YouTube writes inline on every caption (a CSS percentage would be relative to the
 * wrong box). Diagnostics read `captionInfo()`.
 */
let current: Look = normalizeLook(null);
let observer: MutationObserver | null = null;
const info = { seen: 0, scaled: 0, lastPx: 0 };

function styleEl(doc: Document): HTMLStyleElement | null {
  const host = doc.head || doc.documentElement;
  if (!host) return null;
  let st = doc.getElementById('tv-look-css') as HTMLStyleElement | null;
  if (!st) { st = doc.createElement('style'); st.id = 'tv-look-css'; host.appendChild(st); }
  return st;
}

function scaleOne(el: HTMLElement): void {
  const own = el.dataset.tvPx ? Number(el.dataset.tvPx) : parseFloat(el.style.fontSize);
  if (!Number.isFinite(own) || own <= 0) return;
  if (!el.dataset.tvPx) { el.dataset.tvPx = String(own); info.seen++; }
  info.lastPx = own;
  const want = `${scaledCaptionPx(own, current.captions.size)}px`;
  if (el.style.fontSize !== want) { el.style.setProperty('font-size', want, 'important'); info.scaled++; }
}

function scaleAll(doc: Document): void {
  for (const el of doc.querySelectorAll<HTMLElement>('.ytp-caption-segment')) {
    // YouTube rewrites the inline size when the player resizes: take that as the new original
    const inline = parseFloat(el.style.fontSize), mine = el.dataset.tvPx ? scaledCaptionPx(Number(el.dataset.tvPx), current.captions.size) : NaN;
    if (el.dataset.tvPx && Number.isFinite(inline) && Math.abs(inline - mine) > 0.5) delete el.dataset.tvPx;
    scaleOne(el);
  }
}

export function applyLook(raw: unknown, doc: Document = document): void {
  current = normalizeLook(raw);
  const st = styleEl(doc);
  if (st) st.textContent = lookCss(current);
  scaleAll(doc);
  if (!observer && typeof MutationObserver !== 'undefined' && doc.documentElement) {
    let queued = false;
    observer = new MutationObserver((muts) => {
      if (queued) return;
      if (!muts.some((m) => (m.target as Element).closest?.('.ytp-caption-window-container,.caption-window,.ytp-caption-segment,.captions-text'))) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; scaleAll(doc); });
    });
    observer.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
  }
  if (!doc.getElementById('tv-look-css') && doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', () => applyLook(current, doc), { once: true });
}

/** For the diagnostics probe: is the theme on the page, and are captions being scaled. Numbers only. */
export function captionInfo(doc: Document = document): Record<string, number | boolean> {
  const body = doc.body ? getComputedStyle(doc.body).backgroundColor : '';
  const want = current.page === 'app' && current.theme ? current.theme.bg : '';
  const n = want ? parseInt(want.slice(1), 16) : 0;
  return {
    captionSegments: doc.querySelectorAll('.ytp-caption-segment').length, captionsSeen: info.seen, captionsScaled: info.scaled, captionPx: info.lastPx,
    captionSize: current.captions.size, themeOn: !!want, themeOnBody: !!want && body.replace(/\s/g, '') === `rgb(${n >> 16},${(n >> 8) & 255},${n & 255})`,
  };
}
