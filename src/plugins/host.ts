/**
 * What TurboViewer hands to the plugins module (turboengine `plugins`, API 2): the built-in plugins, where the featured list
 * lives, the app's name and look, and the shared UI. This file is the app's own and is NOT copied by the engine module.
 *
 * TurboViewer's page is plain DOM, but plugins are React (the contract hands them the app's React), so React is bundled here
 * only for plugin pages and the two shared components below.
 *
 * Packaged plugins: a browser extension may only run code that is inside its own package (Manifest V3 allows `script-src 'self'`
 * and nothing else, so a downloaded plugin's Blob URL `import()` is refused). The plugins TurboViewer offers therefore come
 * inside it: `plugins/packaged/<folder>/` holds the same `plugin.json` and `index.js` a person would download (copied from
 * turboengine-extras by scripts/sync-plugins.mjs), the build puts them in the package, and `loadPackaged()` imports them from
 * the package and lists them as built in. In the Android app downloads also work (its page has no such rule).
 *
 * Downloads in the extension go through the updater helper (helper 5+, installed by the one-command installer): the page
 * downloads the plugin as usual, the helper writes plugin.json and index.js into the extension's own folder
 * (`plugins/dl/<id>/`), and the page imports it from there like any file of the package (`CODE_STORE` below). Release updates
 * leave that folder alone. Only works when the running extension is the copy in the helper's folder.
 */
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { PLUGIN_API, type HostApp, type PluginHost, type PluginManifest, type TurboPlugin } from './api.ts';
import { listenDebug } from './debug.ts';
import { manifestProblems } from './pluginsPure.ts';
import type { PluginCodeStore } from './registry.ts';
import { embed, previewPage } from '../extension/embed.ts';
import { helperInfo, helperPluginDrop, helperPluginPut } from '../extension/updater.ts';

/** Plugins shipped inside the app. Filled by `loadPackaged()` before `startPlugins()`. */
export const BUILT_IN: TurboPlugin[] = [];

/** The featured list. It lives in this app's repository, so new plugins can be listed without an app update. */
export const STORE = { owner: 'TurboNZL', repo: 'turboviewer', path: 'plugins/store.json' };

/** Shown as the example in the downloader. */
export const SOURCE_EXAMPLE = 'Author/Repo/Folder, for example TurboNZL/turboengine-extras/Plugins/feedback-toolbar';

/** The folders under `plugins/packaged/` that the build puts in the app (keep in step with scripts/build.mjs). */
export const PACKAGED: string[] = []; // the feedback toolbar left on 2026-12-14 (owner): it is downloaded and updated like any plugin

const inApp = () => !!(globalThis as unknown as { TVNative?: unknown }).TVNative;
type Ext = { runtime?: { getURL?: (p: string) => string } };
const ext = (): Ext | undefined => (globalThis as unknown as { chrome?: Ext; browser?: Ext }).chrome ?? (globalThis as unknown as { browser?: Ext }).browser;
let helperPlugins = false, helperAsked: Promise<boolean> | null = null;

/** The extension asks the updater helper once whether it can put plugins inside the extension (helper 5 or newer). */
export function checkPluginHelper(): Promise<boolean> {
  if (inApp() || !ext()?.runtime?.getURL) return Promise.resolve(inApp());
  helperAsked ??= helperInfo().then((h) => (helperPlugins = !!h && h.helper >= 5)).catch(() => false);
  return helperAsked;
}

/** Downloads work in the Android app, and in the extension when the updater helper can put them inside it. */
export const downloadsAllowed = (): boolean => inApp() || helperPlugins;

const dlPath = (id: string) => `plugins/dl/${id}/index.js`;
/** In the extension: downloaded plugins live in the extension's own folder, written there by the updater helper. */
export const CODE_STORE: PluginCodeStore = {
  active: () => !inApp() && helperPlugins,
  async keep(manifest, code) {
    const folder = await helperPluginPut(manifest.id, JSON.stringify(manifest), code);
    const r = await fetch(ext()!.runtime!.getURL!(dlPath(manifest.id)), { cache: 'no-store' }).catch(() => null);
    if (!r || !r.ok) throw new Error(`The updater saved it in ${folder}, but this copy of ${APP.name} runs from another folder, so it cannot load it. Install ${APP.name} with the one-command installer (it loads the extension from that folder), then download it again.`);
  },
  url: (id, version) => `${ext()!.runtime!.getURL!(dlPath(id))}?v=${encodeURIComponent(version)}`,
  drop: (id) => helperPluginDrop(id),
};

/** Extra lines for the look (set by the page: the tab on screen and the last jump the scroll guard undid). */
const extra: Record<string, string> = {};
export const setLookExtra = (k: string, v: string | null) => { if (v) extra[k] = v.slice(0, 500); else delete extra[k]; };

function lookNow(): Record<string, string> {
  const root = document.documentElement;
  let saved: Record<string, unknown> = {};
  try { saved = JSON.parse(localStorage.getItem('turboviewer.appearance') ?? '{}') as Record<string, unknown>; } catch { /* nothing saved */ }
  const pick = (k: string, attr: string) => String(saved[k] ?? root.getAttribute(attr) ?? '');
  return {
    look: pick('ui', 'data-ui'),
    colours: pick('theme', 'data-theme'),
    ...(saved.glass ? { glass: String(saved.glass) } : {}),
    'window size': `${innerWidth}x${innerHeight}`,
    app: inApp() ? 'android' : 'extension', // (17 Dec) the helper's downloads made a computer say android
    ...extra,
  };
}

export const APP: HostApp = {
  name: 'TurboViewer',
  slug: 'turboviewer',
  appearance: lookNow,
  /** The page in a small frame, in the look the note was made with (extension/embed.ts). */
  preview(path, look) {
    const l = { ...(look.look ? { ui: look.look } : {}), ...(look.colours ? { theme: look.colours } : {}), ...(look.glass ? { glass: look.glass } : {}) };
    return previewPage(path, l, inApp(), location.href);
  },
  embedded: !!embed,
  version: (globalThis as unknown as { chrome?: { runtime?: { getManifest?: () => { version: string } } } }).chrome?.runtime?.getManifest?.().version ?? (globalThis as unknown as { TVNative?: { version?: () => string } }).TVNative?.version?.(),
  capture: () => (globalThis as unknown as { __tvShot?: () => Promise<string | null> }).__tvShot?.() ?? Promise.resolve(null),
};

const h = React.createElement;

/** The settings card as TurboViewer draws it: a small heading over a `.card`. */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return h(React.Fragment, null, h('h2', null, title), h('div', { className: 'card' }, children));
}

/** The look's input styling on a real <select> (the engine's themed menu is not used inside React, which owns the element). */
function Select({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return h('select', { className: 'input', value, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChange(e.target.value) },
    options.map((o) => h('option', { key: o.value, value: o.value }, o.label)));
}

export const UI: PluginHost['ui'] = { Section, Select };

/** The same host the registry hands a downloaded plugin. */
const hostFor = (): PluginHost => ({ api: PLUGIN_API, React, ReactDOM, app: APP, debug: { listen: listenDebug }, ui: UI });

/** Where the extension's own files are: on youtube.com (the desktop page, src/extension/host.ts) location is YouTube's, so ask the runtime. */
function extBase(): string { return ext()?.runtime?.getURL?.('') ?? location.href; }
let packaged: Promise<void> | null = null;
/** Loads the packaged plugins into BUILT_IN (once). A plugin that fails to load is left out and the reason logged. */
export function loadPackaged(base = extBase()): Promise<void> {
  packaged ??= (async () => {
    for (const dir of PACKAGED) {
      try {
        const at = (f: string) => new URL(`plugins/${dir}/${f}`, base).href; // base: the extension's own address (see the default)
        const m = await (await fetch(at('plugin.json'))).json() as PluginManifest;
        const problems = manifestProblems(m);
        if (problems.length) throw new Error(problems.join('; '));
        const mod = await import(/* @vite-ignore */ at(m.entry ?? 'index.js')) as { default?: (host: PluginHost) => TurboPlugin };
        if (typeof mod.default !== 'function') throw new Error('its module has no default export');
        const p = mod.default(hostFor());
        if (!p || p.id !== m.id) throw new Error(`it says its id is "${p?.id}", but plugin.json says "${m.id}"`);
        if (!BUILT_IN.some((b) => b.id === p.id)) BUILT_IN.push({ ...p, builtIn: true });
      } catch (e) { console.warn(`[TurboViewer] packaged plugin ${dir} not loaded:`, e); }
    }
  })();
  return packaged;
}
