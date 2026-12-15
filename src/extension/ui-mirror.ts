/**
 * The engine's look in the player and Shorts screens when they are shadow roots inside YouTube's own document (the desktop rebuild, app-prep.ts, and
 * the Android app's YouTube view, own-android.ts). The engine puts its tokens and data-* attributes on <html> and its style sheets in <head>. Inside a
 * shadow root `html` is `.tv-root`, so the attributes and tokens are copied onto each `.tv-root` and the sheets are copied in, scoped. The document's
 * own copy of the sheets is switched off; on a computer (`docCopy`) a copy scoped to TurboViewer's body takes its place, so YouTube's own pages look as
 * YouTube made them when they show.
 */
import { scopeCss, scopeDocCss } from './css-scope.ts';
import type { UiHost } from './ui-root.ts';

const THEME_IDS = ['turbothemes-css', 'turbothemes-packs-css'];

/** `keepDoc` (the Android app's stats page, 2026-12-16): the document's own sheets stay on, the page itself wears them. */
export function mirrorEngine(hosts: UiHost[], docCopy: boolean, keepDoc = false): void {
  const d = document, html = d.documentElement;
  const mirrorRoot = (): void => {
    const tokens = Array.from({ length: html.style.length }, (_x, i) => html.style.item(i)).filter((p) => p.startsWith('--')).map((p) => `${p}:${html.style.getPropertyValue(p)}`).join(';');
    for (const h of hosts) {
      for (const a of [...h.root.attributes]) if (a.name.startsWith('data-') && !a.name.startsWith('data-tv-') && !html.hasAttribute(a.name)) h.root.removeAttribute(a.name);
      for (const a of [...html.attributes]) if (a.name.startsWith('data-') && !a.name.startsWith('data-tv-')) h.root.setAttribute(a.name, a.value);
      if (h.root.dataset.tvTokens !== tokens) { h.root.dataset.tvTokens = tokens; h.root.style.cssText = tokens; }
    }
  };
  new MutationObserver(mirrorRoot).observe(html, { attributes: true });
  mirrorRoot();

  const copies = new Map<string, string>();
  const mirrorSheets = (): void => {
    for (const id of THEME_IDS) {
      const el = d.head?.querySelector<HTMLStyleElement>(`style#${id}`) ?? d.querySelector<HTMLStyleElement>(`style#${id}`);
      const raw = el?.textContent ?? '';
      if (el && !keepDoc && el.media !== 'not all') el.media = 'not all';
      if (copies.get(id) === raw) continue;
      copies.set(id, raw);
      if (docCopy) {
        let doc = d.getElementById(`${id}-doc`) as HTMLStyleElement | null;
        if (!doc) { doc = d.createElement('style'); doc.id = `${id}-doc`; (d.head ?? html).appendChild(doc); }
        doc.textContent = raw ? scopeDocCss(raw) : '';
      }
      for (const h of hosts) {
        let s = h.shadow.querySelector<HTMLStyleElement>(`style[data-tv-sheet="${id}"]`);
        if (!s) { s = d.createElement('style'); s.dataset.tvSheet = id; h.shadow.insertBefore(s, h.shadow.firstChild!.nextSibling); }
        s.textContent = raw ? scopeCss(raw) : '';
      }
    }
  };
  new MutationObserver(mirrorSheets).observe(d.head ?? html, { childList: true, subtree: true, characterData: true });
  mirrorSheets();
}
