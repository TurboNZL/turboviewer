/**
 * (2026-12-15, the desktop rebuild) Run once, hidden, by host.ts on youtube.com: TurboViewer's page used to be an extension page with its own
 * localStorage (the look, the plugins and their settings, the feedback toolbar). Now it runs inside youtube.com, where localStorage would be YouTube's,
 * so host.ts keeps those keys in chrome.storage.local (`tvls`). This page copies the old keys there, once.
 */
type Local = { get: (k: string[]) => Promise<Record<string, unknown>>; set: (o: Record<string, unknown>) => Promise<void> };
const local = (globalThis as unknown as { chrome?: { storage?: { local?: Local } } }).chrome?.storage?.local;
void (async () => {
  try {
    if (local) {
      const had = await local.get(['tvls', 'tvlsMigrated']);
      if (!had.tvlsMigrated) {
        const out: Record<string, string> = { ...((had.tvls as Record<string, string> | undefined) ?? {}) };
        for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && !(k in out)) out[k] = localStorage.getItem(k) ?? ''; }
        await local.set({ tvls: out, tvlsMigrated: true });
      }
    }
  } catch (e) { console.warn('[TurboViewer] storage copy', e); }
  parent.postMessage('tvls-ok', 'https://www.youtube.com');
})();
