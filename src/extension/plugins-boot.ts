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
  setDebugReplay((fn) => {
    let list: unknown[] = [];
    const take = (e: Event) => { try { list = JSON.parse(String((e as CustomEvent).detail)) as unknown[]; } catch { list = []; } };
    document.addEventListener('tv-yt-calls-list', take);
    document.dispatchEvent(new CustomEvent('tv-yt-calls-ask')); // answered at once by call-trace.ts in the page's world
    document.removeEventListener('tv-yt-calls-list', take);
    if (!Array.isArray(list)) list = [];
    for (const c of list) fn('yt-call', c);
    fn('yt-calls', { kept: list.length });
  });
  document.addEventListener('tv-yt-call', (e) => { try { crumb('yt-call', JSON.parse(String((e as CustomEvent).detail))); } catch { /* ignore */ } });
}
