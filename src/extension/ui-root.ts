/**
 * Where the player and Shorts screens (watch-ui.ts, shorts-ui.ts) find their elements. In the Android app each is a page of its own in a WebView; on a
 * computer (2026-12-15) each is a shadow root inside youtube.com's own document, made by app.ts (`window.__tvUiHosts`), next to TurboViewer's page.
 */
export interface UiHost { host: HTMLElement; shadow: ShadowRoot; root: HTMLElement; body: HTMLElement }
export interface UiRoot {
  hosted: boolean;
  byId: <T extends HTMLElement = HTMLElement>(id: string) => T;
  /** what stands for <html> (classes like tw-desk, tw-mini-doc, the --vbot property) */
  root: HTMLElement;
  /** what stands for <body> */
  body: HTMLElement;
  /** an address of one of the extension's own files (icons) */
  url: (p: string) => string;
  /** in the app always; on a computer only while this screen is shown */
  active: () => boolean;
}
type Rt = { runtime?: { getURL?: (p: string) => string } };
export function uiRoot(kind: 'watch' | 'shorts'): UiRoot {
  const h = (window as unknown as { __tvUiHosts?: Partial<Record<'watch' | 'shorts', UiHost>> }).__tvUiHosts?.[kind];
  if (!h) return { hosted: false, byId: <T extends HTMLElement>(id: string) => document.getElementById(id) as T, root: document.documentElement, body: document.body, url: (p) => p, active: () => true };
  const rt = ((globalThis as unknown as { chrome?: Rt }).chrome ?? (globalThis as unknown as { browser?: Rt }).browser)?.runtime;
  return { hosted: true, byId: <T extends HTMLElement>(id: string) => h.shadow.getElementById(id) as T, root: h.root, body: h.body, url: (p) => rt?.getURL?.(p) ?? p, active: () => !h.host.hidden };
}
