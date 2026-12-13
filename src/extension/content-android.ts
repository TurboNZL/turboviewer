import { start } from './content.ts';
import { applyLook, captionInfo } from './page-look.ts';
import { lookDefaults, normalizeLook } from '../core/look.ts';

lookDefaults.ownPlayer = true; // the app's player is TurboViewer's unless the person switched it off
import { startShorts } from './shorts.ts';
import { startFeeds } from './feed-collect.ts';
import { startShortsPage } from './shorts-page.ts';
import type { Watch } from '../core/model.ts';

/**
 * The same recorder as the extension's content script, for the TurboViewer Android app: the app injects this bundle at document start
 * into its YouTube WebView. Watches go to the app through the `TVBridge` JavaScript interface (it may appear a moment after the page
 * starts, so sending retries), and the app stores them. The device name and the look are put in front of this script by the app.
 * It also puts the app's look on the page (`__tvLook`) and smooths out Shorts (shorts.ts), reporting what it did through `TVBridge.event`,
 * and collects the feed pages' cards for the app's own Home (feed-collect.ts, `TVBridge.feed`).
 */
declare global { interface Window { TVBridge?: { post(json: string): void; event?(json: string): void; feed?(page: string, json: string): void }; __TV_DEVICE?: string; __TV_ACCOUNT?: string; __TV_LOOK?: unknown; __tvStarted?: boolean; __tvLook?: (l: unknown) => void; __tvLookInfo?: () => Record<string, number | boolean> } }

if (!window.__tvStarted) {
  window.__tvStarted = true;
  const queue: Watch[] = [];
  const flush = () => {
    while (queue.length && window.TVBridge) {
      try { window.TVBridge.post(JSON.stringify(queue[0])); queue.shift(); } catch { return; }
    }
  };
  setInterval(flush, 2000);
  start(document, (w) => { queue.push(window.__TV_ACCOUNT ? { ...w, account: window.__TV_ACCOUNT } : w); flush(); }, window.__TV_DEVICE ?? 'Phone');

  // the quality row in YouTube's own player menu (quality-menu.ts): the app keeps it as the default quality
  (window as unknown as { __tvSaveQuality?: (q: string) => void }).__tvSaveQuality = (q) => { try { (window.TVBridge as unknown as { setQuality?: (q: string) => void } | undefined)?.setQuality?.(q); } catch { /* an older app */ } };
  window.__tvLook = (l) => { (window as unknown as { __tvLookData: unknown }).__tvLookData = normalizeLook(l); applyLook(l); };
  window.__tvLookInfo = () => captionInfo();
  window.__tvLook(window.__TV_LOOK ?? null);

  const events: string[] = [];
  const sendEvents = () => { while (events.length && window.TVBridge?.event) { try { window.TVBridge.event(events[0]!); events.shift(); } catch { return; } } };
  setInterval(sendEvents, 2000);
  const ev = (e: Record<string, string | number | boolean>) => { if (events.length < 50) events.push(JSON.stringify(e)); sendEvents(); };
  startShorts(window, ev);
  // the YouTube half of the app's own Shorts screen (the app's page draws the controls; this hides YouTube's and does what that page asks)
  startShortsPage(window as never, ev);

  startFeeds(window, (page, json) => {
    if (!window.TVBridge?.feed) return false;
    try { window.TVBridge.feed(page, json); return true; } catch { return false; }
  });
}
