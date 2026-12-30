import { applyPlayerSkin } from './player-skin.ts';
import { applyWatchPage, stopWatchPage } from './watch-page.ts';
import { playerCall, playerInfo } from './player-api.ts';
import { applySponsor } from './sponsor.ts';
import { startQualityMenu } from './quality-menu.ts';
import { captionScale, lookCss, normalizeLook, pickQuality, rememberedQuality, scaledCaptionPx, type Look } from '../core/look.ts';

/**
 * Puts the app's look on YouTube's page (both the Android app's WebViews and youtube.com with the extension): one style element for colours
 * and caption style, and caption SIZE by scaling the px size YouTube writes inline on every caption (a CSS percentage would be relative to the
 * wrong box). Diagnostics read `captionInfo()`.
 */
let current: Look = normalizeLook(null);
let observer: MutationObserver | null = null;
const info = { seen: 0, scaled: 0, lastPx: 0, qualityTried: 0, qualitySet: 0, qualityLevels: 0, qualityNoApi: 0 };

/**
 * Applies the chosen video quality through the player's own API (the same calls YouTube's quality menu makes). Mobile YouTube hides the
 * menu, so this is the only control. Tried when a video starts playing and when the setting changes; does nothing on 'auto'.
 * Diagnostics count tries, successes, levels offered and "no API found", so a device report shows whether the player answers.
 */
export function applyQuality(doc: Document = document): void {
  if (current.quality === 'auto') return;
  const pi = playerInfo(doc); // through the page's own world on youtube.com (a content script cannot see the player's functions)
  if (!pi.api) { info.qualityNoApi++; return; }
  info.qualityTried++;
  info.qualityLevels = pi.qs.length;
  const q = pickQuality(current.quality, pi.qs);
  if (!q) return;
  playerCall(doc, 'setPlaybackQualityRange', q, q); playerCall(doc, 'setPlaybackQuality', q); info.qualitySet++;
}
let qualityHooked = false;
/** Tells YouTube's player the chosen quality before it loads anything; back on 'auto', only what we wrote ourselves is taken away. */
function rememberQuality(doc: Document): void {
  try {
    const store = doc.defaultView?.localStorage; if (!store) return;
    const value = rememberedQuality(current.quality, Date.now());
    if (value) { store.setItem('yt-player-quality', value); store.setItem('tv-quality-set', '1'); }
    else if (store.getItem('tv-quality-set')) { store.removeItem('yt-player-quality'); store.removeItem('tv-quality-set'); }
  } catch { /* storage refused: the player is still told when the video plays */ }
}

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
  const want = `${scaledCaptionPx(own, captionScale(current.captions))}px`;
  if (el.style.fontSize !== want) { el.style.setProperty('font-size', want, 'important'); info.scaled++; }
}

function scaleAll(doc: Document): void {
  for (const el of doc.querySelectorAll<HTMLElement>('.ytp-caption-segment')) {
    // YouTube rewrites the inline size when the player resizes: take that as the new original
    const inline = parseFloat(el.style.fontSize), mine = el.dataset.tvPx ? scaledCaptionPx(Number(el.dataset.tvPx), captionScale(current.captions)) : NaN;
    if (el.dataset.tvPx && Number.isFinite(inline) && Math.abs(inline - mine) > 0.5) delete el.dataset.tvPx;
    scaleOne(el);
  }
}

export function applyLook(raw: unknown, doc: Document = document): void {
  current = normalizeLook(raw);
  const st = styleEl(doc);
  if (st) st.textContent = lookCss(current);
  scaleAll(doc);
  rememberQuality(doc);
  applyQuality(doc);
  applySponsor(current.sponsor === true, doc);
  // the app has the player controls as its own screen over the video (watch-ui.ts); the extension, and the app when that screen fails to load, draw them in the page
  if ((doc.defaultView as (Window & { __TV_OWN_WATCH?: boolean }) | null)?.__TV_OWN_WATCH) { applyPlayerSkin({ ...current, ownPlayer: false }, doc); applyWatchPage(current, doc); }
  else { stopWatchPage(doc); applyPlayerSkin(current, doc); }
  if (!qualityHooked && doc.addEventListener) {
    // TurboViewer's default quality as a row in YouTube's own player menu; the page's host (extension or app) keeps the choice (__tvSaveQuality)
    const hw = doc.defaultView as (Window & { __tvSaveQuality?: (q: string) => void; TVBridge?: { event?: (j: string) => void } }) | null;
    if (doc.documentElement) startQualityMenu(doc, {
      quality: () => current.quality,
      set: (q) => { current = { ...current, quality: q }; if (q === 'auto') playerCall(doc, 'setPlaybackQualityRange', 'auto'); else applyQuality(doc); try { hw?.__tvSaveQuality?.(q); } catch { /* kept for this page only */ } },
      event: (o) => { try { hw?.TVBridge?.event?.(JSON.stringify(o)); } catch { /* no report here */ } },
    });
    qualityHooked = true; for (const ev of ['playing', 'loadeddata']) doc.addEventListener(ev, () => { applyQuality(doc); setTimeout(() => applyQuality(doc), 1500); }, true); }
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
  const yb = doc.querySelector('body'), body = yb ? getComputedStyle(yb).backgroundColor : '';
  const want = current.page === 'app' && current.theme ? current.theme.bg : '';
  const n = want ? parseInt(want.slice(1), 16) : 0;
  return {
    captionSegments: doc.querySelectorAll('.ytp-caption-segment').length, captionsSeen: info.seen, captionsScaled: info.scaled, captionPx: info.lastPx,
    captionSize: captionScale(current.captions), qualityWanted: current.quality !== 'auto', qualityTried: info.qualityTried, qualitySet: info.qualitySet, qualityLevels: info.qualityLevels, qualityNoApi: info.qualityNoApi, themeOn: !!want, themeOnBody: !!want && body.replace(/\s/g, '') === `rgb(${n >> 16},${(n >> 8) & 255},${n & 255})`,
  };
}
