/**
 * TurboViewer's default quality inside YouTube's OWN player menu (owner, rounds 14 and 18: "bake this into youtube's actual settings bar for the mobile
 * player"). When YouTube opens its player settings (the gear: a bottom sheet on m.youtube.com, `.ytp-settings-menu` on youtube.com), a row
 * "Default quality (TurboViewer)" is added under YouTube's own Quality row; each tap moves to the next level, applies it to this video at once and
 * keeps it as the default (saved like the setting in TurboViewer's own settings). The menu is found by what it says (a row whose text starts with
 * "Quality"), not by YouTube's tag names, which differ between the two sites and change; a report event `yt-menu` (tag names only) says what was found.
 */
import { QUALITIES } from '../core/look.ts';

const ROW = 'tv-quality-row';
const label = (q: string) => `Default quality (TurboViewer): ${QUALITIES.find(([v]) => v === q)?.[1] ?? 'Auto'}`;
const MENU_SEL = '.ytp-settings-menu, .ytp-panel-menu, ytm-bottom-sheet-renderer, bottom-sheet-container, .bottom-sheet-container, ytm-menu-popup-renderer, ytm-player-settings, [role="dialog"], tp-yt-paper-dialog, ytd-popup-container';

export function startQualityMenu(doc: Document, opts: { quality: () => string; set: (q: string) => void; event?: (o: Record<string, string | number | boolean>) => void }): void {
  let reported = 0;
  const scan = () => {
    const menus = doc.querySelectorAll<HTMLElement>(MENU_SEL);
    for (const menu of menus) {
      if (!menu.isConnected || menu.querySelector('.' + ROW) || !menu.getClientRects().length) continue;
      // YouTube's own "Quality" row: the smallest clickable thing whose text starts with Quality
      let best: HTMLElement | null = null;
      for (const el of menu.querySelectorAll<HTMLElement>('.ytp-menuitem, [role="menuitem"], [role="option"], button, ytm-menu-item, yt-list-item-view-model, .menu-item, li')) {
        const t = (el.textContent || '').trim();
        if (/^(video )?quality\b/i.test(t) && (!best || best.contains(el))) best = el;
      }
      if (reported < 3) { reported++; opts.event?.({ e: 'yt-menu', found: !!best, menu: menu.tagName.toLowerCase().slice(0, 30), cls: (menu.className && typeof menu.className === 'string' ? menu.className.split(/\s+/)[0] : '').replace(/[^\w-]/g, '').slice(0, 30), row: best ? best.tagName.toLowerCase().slice(0, 30) : '' }); }
      if (!best?.parentElement) continue;
      const row = doc.createElement(best.tagName === 'LI' ? 'li' : 'div');
      row.className = `${ROW} ${typeof best.className === 'string' ? best.className.split(/\s+/).filter((c) => /^[\w-]+$/.test(c)).join(' ') : ''}`;
      row.setAttribute('role', 'menuitem'); row.tabIndex = 0;
      row.style.cssText = 'display:flex;align-items:center;min-height:40px;padding:0 15px;cursor:pointer;font-weight:500;gap:8px';
      row.textContent = label(opts.quality());
      const go = (e: Event) => {
        e.preventDefault(); e.stopPropagation();
        const order = QUALITIES.map(([v]) => v), next = order[(order.indexOf(opts.quality()) + 1) % order.length];
        opts.set(next); row.textContent = label(next);
      };
      row.addEventListener('click', go, true);
      row.addEventListener('keydown', (e) => { const k = (e as KeyboardEvent).key; if (k === 'Enter' || k === ' ') go(e); });
      best.insertAdjacentElement('afterend', row);
    }
  };
  let queued = false;
  // YouTube's player changes styles all the time while a video plays: look at most a few times a second, and not while our controls stand in for
  // YouTube's (its menu cannot be opened then)
  new MutationObserver(() => { if (queued || doc.documentElement.classList.contains('tv-own-player')) return; queued = true; setTimeout(() => { queued = false; scan(); }, 300); }).observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'hidden', 'aria-hidden'] });
}
