import './flag.ts';
import { start } from '../../../src/extension/content.ts';
import type { Watch } from '../../../src/core/model.ts';

/** Records what is watched with the released extension's own recorder, one stored record per watch; host.js tells the app. */
declare const chrome: { storage: { local: { get: (k: string) => Promise<Record<string, unknown>>; set: (v: Record<string, unknown>) => Promise<void> } } };

start(document, (w: Watch) => {
  void chrome.storage.local.get('kept').then((s) => {
    const kept = (s.kept ?? {}) as { recordOff?: boolean; device?: string; account?: string };
    if (kept.recordOff) return;
    const account = kept.account?.trim();
    return chrome.storage.local.set({ [`w:${w.id}`]: { ...w, device: kept.device?.trim() || 'This computer', ...(account ? { account } : {}) } });
  });
}, 'desk');
