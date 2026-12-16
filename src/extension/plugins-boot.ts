/**
 * The plugin system (turboengine `plugins`) as a module of its own, plugins.js, loaded by the stats page after it has drawn
 * (`import()` of the extension's own file). It carries React for plugin pages, which would otherwise double the size of stats.js
 * and slow every start, also for people who never open a plugin.
 */
export { installPlugin, setPluginOn, startPlugins, usePlugins } from '../plugins/registry.ts';
export { dbg } from '../plugins/debug.ts';
export { checkPluginHelper, downloadsAllowed, loadPackaged, setLookExtra } from '../plugins/host.ts';
export { mountPluginsTab } from './plugins-tab.ts';

// (17 Dec) YouTube's own comment like / reply calls, noted in youtube.com's page world (call-trace.ts), go into recordings as `yt-call` breadcrumbs:
// the ones noted earlier in this tab (on YouTube's own page, where the toolbar does not show) when a recording starts, new ones as they happen
import { dbg as crumb, setDebugReplay } from '../plugins/debug.ts';
if (typeof location !== 'undefined' && location.hostname === 'www.youtube.com') {
  const ask = (): unknown[] => {
    let list: unknown = [];
    const take = (e: Event) => { try { list = JSON.parse(String((e as CustomEvent).detail)); } catch { list = []; } };
    document.addEventListener('tv-yt-calls-list', take);
    document.dispatchEvent(new CustomEvent('tv-yt-calls-ask')); // answered at once by call-trace.ts in the page's world
    document.removeEventListener('tv-yt-calls-list', take);
    return Array.isArray(list) ? list : [];
  };
  const sent = new Set<number>();
  const key = (c: unknown) => Number((c as { at?: unknown } | null)?.at) || 0;
  setDebugReplay((fn) => {
    const list = ask();
    for (const c of list) { sent.add(key(c)); fn('yt-call', c); }
    fn('yt-calls', { kept: list.length });
  });
  // (17 Dec, the owner's second recording: started here, then the calls were made in another tab, so none arrived) calls noted in ANY tab while a
  // recording runs come in as they are stored (the page's storage event) and again whenever this tab shows (in case that event did not reach us)
  const fresh = (list: unknown[]) => { for (const c of list) { const k = key(c); if (!k || sent.has(k)) continue; sent.add(k); crumb('yt-call', c); } };
  window.addEventListener('storage', (e) => { if (e.key !== 'tv-yt-calls' || !e.newValue) return; try { const l = JSON.parse(e.newValue); if (Array.isArray(l)) fresh(l); } catch { /* ignore */ } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') fresh(ask()); });
  document.addEventListener('tv-yt-call', (e) => { try { const c = JSON.parse(String((e as CustomEvent).detail)); if (!sent.has(key(c))) { sent.add(key(c)); crumb('yt-call', c); } } catch { /* ignore */ } });
}
