/**
 * The Twitch recorder in the Android app (docs/twitch-plan.md, Android entry): the same `startTwitch` the extension runs on twitch.tv, put into the
 * app's Twitch view at document start. Watches go to the app through `TVBridge.post` (retried until the bridge exists), like content-android.ts.
 */
import { startTwitch } from './twitch-content.ts';
import type { Watch } from '../core/model.ts';

declare global { interface Window { __tvTwStarted?: boolean } }
const w = window as unknown as Window & { TVBridge?: { post(json: string): void }; __TV_DEVICE?: string; __TV_ACCOUNT?: string };
if (!w.__tvTwStarted) {
  w.__tvTwStarted = true;
  const queue: Watch[] = [];
  const flush = () => {
    while (queue.length && w.TVBridge) {
      try { w.TVBridge.post(JSON.stringify(queue[0])); queue.shift(); } catch { return; }
    }
  };
  setInterval(flush, 2000);
  const account = w.__TV_ACCOUNT || '';
  const go = () => startTwitch(document, (x) => { queue.push(account ? { ...x, account } : x); flush(); }, w.__TV_DEVICE || null);
  if (document.documentElement) go(); else document.addEventListener('DOMContentLoaded', go, { once: true });
}
