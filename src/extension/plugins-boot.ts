/**
 * The plugin system (turboengine `plugins`) as a module of its own, plugins.js, loaded by the stats page after it has drawn
 * (`import()` of the extension's own file). It carries React for plugin pages, which would otherwise double the size of stats.js
 * and slow every start, also for people who never open a plugin.
 */
export { installPlugin, setPluginOn, startPlugins, usePlugins } from '../plugins/registry.ts';
export { dbg } from '../plugins/debug.ts';
export { checkPluginHelper, downloadsAllowed, loadPackaged, setLookExtra } from '../plugins/host.ts';
export { mountPluginsTab } from './plugins-tab.ts';
