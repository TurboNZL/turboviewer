import { start } from './content.ts';
import type { Watch } from '../core/model.ts';

/**
 * The same recorder as the extension's content script, for the TurboViewer Android app: the app injects this bundle at document start
 * into its YouTube WebView. Watches go to the app through the `TVBridge` JavaScript interface (it may appear a moment after the page
 * starts, so sending retries), and the app stores them. The device name is put in front of this script by the app.
 */
declare global { interface Window { TVBridge?: { post(json: string): void }; __TV_DEVICE?: string; __TV_ACCOUNT?: string; __tvStarted?: boolean } }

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
}
