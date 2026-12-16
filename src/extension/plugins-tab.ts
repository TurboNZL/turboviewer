/**
 * Settings > Plugins, drawn as plain DOM: the same tab as the engine module's PluginsTab.tsx (turboengine `plugins`), with its
 * structure and words, because TurboViewer's Settings are not React. Top: the downloader (Author/Repo/Folder) and the featured
 * list from this app's repository; below: every plugin with its switch and an Open button. A plugin's page replaces the list
 * (`?tab=plugins&plugin=<id>`), drawn by the plugin with the app's React into a root of its own.
 *
 * In the browser extension only code inside the extension may run: downloads work there through the updater helper, which puts the
 * plugin inside the extension's folder (src/plugins/host.ts `CODE_STORE`). Without the helper the downloader explains that, and the
 * plugins come inside TurboViewer (`loadPackaged`).
 */
import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { contextFor, ensureLoaded, installPlugin, pluginById, pluginRows, removePlugin, setPluginOn, usePlugins, type PluginRow } from '../plugins/registry.ts';
import { parseSource, parseStore, trustedSource, type StoreEntry } from '../plugins/pluginsPure.ts';
import { getText } from '../plugins/github.ts';
import { APP, SOURCE_EXAMPLE, STORE, checkPluginHelper, downloadsAllowed, loadPackaged } from '../plugins/host.ts';
import { esc } from './charts.ts';

const TOKEN_KEY = 'turbo.plugins.token';

const tokenNow = () => { try { return localStorage.getItem(TOKEN_KEY) ?? ''; } catch { return ''; } };

/** The plugin whose page is open, from the address (`?plugin=<id>`). */
export function pluginFromUrl(): string | null { return onYoutube() ? null : new URLSearchParams(location.search).get('plugin'); }
/** (16 Dec) on youtube.com the address is YouTube's own (a /watch page under the corner player): the open plugin is never written there (owner: the
 * feedback plugin's page showed up empty in the corner player, with a Back button that did nothing) */
const onYoutube = (): boolean => /(^|\.)youtube\.com$/.test(location.hostname);

function setPluginUrl(id: string | null): void {
  if (onYoutube()) return;
  try { const u = new URL(location.href); if (id) u.searchParams.set('plugin', id); else u.searchParams.delete('plugin'); history.replaceState(history.state, '', u); } catch { /* no address to change */ }
}

const swHtml = (r: PluginRow) => `<input type="checkbox" class="switch" role="switch" data-plugin-on="${esc(r.id)}"${r.on && !r.blocked ? ' checked' : ''}${r.blocked ? ' disabled' : ''} aria-label="${esc(r.name)} on or off">`;

function rowsHtml(rows: PluginRow[]): string {
  if (!rows.length) return '<p class="muted">No plugins yet.</p>';
  return rows.map((r) => `<div class="row tv-plugin">
    <div class="grow"><div class="t"><b>${esc(r.name)}</b> <span class="muted">${esc(r.version)}${r.builtIn ? ' · built in' : r.source ? ` · ${esc(r.source)}` : ''}</span></div>
      <div class="tv-plugin-d muted">${esc(r.description)}</div>${r.blocked || r.error ? `<div class="tv-plugin-d bad">${esc(r.error ?? r.blocked ?? '')}</div>` : ''}</div>
    ${swHtml(r)}
    ${!r.builtIn ? `<button type="button" class="btn btn-ghost" data-plugin-remove="${esc(r.id)}" aria-label="Remove ${esc(r.name)}" title="Remove">Remove</button>` : ''}
    ${r.hasPage ? `<button type="button" class="btn" data-plugin-open="${esc(r.id)}" aria-label="Open the ${esc(r.name)} page">Open ›</button>` : ''}
  </div>`).join('');
}

/** Draws the tab into `el`; returns the clean-up (stops listening, unmounts a plugin page). */
export function mountPluginsTab(el: HTMLElement): () => void {
  let open = pluginFromUrl();
  let root: Root | null = null;
  let store: StoreEntry[] | 'loading' | string = 'loading';
  let askTrust: string | null = null, msg = '', busy = false;
  const unmountPage = () => { root?.unmount(); root = null; };

  const featuredHtml = () => {
    if (store === 'loading') return '<p class="muted">Reading the list…</p>';
    if (typeof store === 'string') return `<p class="muted">${esc(store)}</p>`;
    if (!store.length) return '<p class="muted">No featured plugins yet.</p>';
    const have = new Set(pluginRows().map((r) => r.id));
    return store.map((e) => `<div class="row"><div class="grow"><div class="t">${esc(e.name)}</div><div class="tv-plugin-d muted">${esc(e.description)}</div></div>${
      have.has(e.id) ? '<span class="muted">Installed</span>'
        : downloadsAllowed() ? `<button type="button" class="btn" data-plugin-get="${esc(e.source)}"${busy ? ' disabled' : ''}>Download</button>`
        : '<span class="muted">Not in this version</span>'}</div>`).join('');
  };

  function drawList(): void {
    unmountPage();
    const allowed = downloadsAllowed(), token = tokenNow();
    el.innerHTML = `<h2>Get plugins</h2><div class="card">
      ${allowed ? `<p class="muted">Paste a plugin as <span class="mono">Author/Repo/Folder</span>, the same way as a theme pack. Downloaded plugins start switched off.</p>
      <form class="form tv-plugin-get" data-plugin-form><input class="input grow mono" name="src" placeholder="Author/Repo/Folder" aria-label="Plugin, as Author/Repo/Folder" spellcheck="false" autocapitalize="off"><button type="submit" class="btn btn-accent">Download</button></form>
      <div data-plugin-trust></div><p class="muted" data-plugin-msg aria-live="polite"></p>
      <details><summary class="muted">GitHub token for private plugin repositories${token ? ' (set)' : ''}</summary>
        <label class="tv-plugin-token"><input class="input mono" type="password" autocomplete="off" data-plugin-token value="${esc(token)}" placeholder="fine-grained token, Contents: read" aria-label="GitHub token for plugins">
        <span class="muted">Only used to download plugins and the featured list. It stays on this device.</span></label></details>`
      : `<p class="muted">Browsers only let an extension run code that is inside the extension. To download plugins here, install ${APP.name} with the one-command installer: its updater puts a plugin inside the extension, the same way it installs updates.</p>`}
      <h3 class="tv-plugin-h">Featured</h3><div data-plugin-store>${featuredHtml()}</div>
    </div>
    <h2>Plugins</h2><div class="card" data-plugin-rows>${rowsHtml(pluginRows())}</div>`;
    drawTrust(); drawMsg();
  }
  const drawRows = () => { const box = el.querySelector('[data-plugin-rows]'); if (box) box.innerHTML = rowsHtml(pluginRows()); const s = el.querySelector('[data-plugin-store]'); if (s) s.innerHTML = featuredHtml(); };
  const drawMsg = () => { const m = el.querySelector('[data-plugin-msg]'); if (m) m.textContent = msg; };
  function drawTrust(): void {
    const box = el.querySelector('[data-plugin-trust]'); if (!box) return;
    box.innerHTML = askTrust ? `<div class="notice" role="alert"><p><span class="mono">${esc(askTrust)}</span> is not from TurboNZL. A plugin runs code inside ${APP.name} with the same access as the app (your history, your settings and tokens on this device). Only download it if you trust whoever wrote it.</p>
      <div class="form"><button type="button" class="btn" data-plugin-anyway>Download anyway</button><button type="button" class="btn btn-ghost" data-plugin-cancel>Cancel</button></div></div>` : '';
  }

  function drawPage(id: string): void {
    unmountPage();
    const row = pluginRows().find((r) => r.id === id);
    el.innerHTML = `<div class="form tv-plugin-top"><button type="button" class="btn btn-ghost" data-plugin-back>‹ Plugins</button><div class="grow tv-plugin-title" role="heading" aria-level="2">${esc(row?.name ?? id)}</div>${row ? swHtml(row) : ''}</div><div data-plugin-page></div>`;
    const box = el.querySelector<HTMLElement>('[data-plugin-page]')!;
    const say = (t: string, bad = false) => { box.innerHTML = `<div class="card"><p class="${bad ? 'bad' : 'muted'}">${esc(t)}</p></div>`; };
    if (!row) { say('This plugin is not installed on this device.'); return; }
    if (row.blocked) { say(row.blocked, true); return; }
    if (row.error) { say(row.error, true); return; }
    const show = () => {
      const p = pluginById(id);
      if (!p) { say(usePlugins.getState().errors[id] ?? 'It could not be loaded.', true); return; }
      if (!p.Page) { say('This plugin has no settings.'); return; }
      root = createRoot(box);
      root.render(React.createElement(p.Page, { ctx: contextFor(id) }));
    };
    if (!row.loaded) { say('Loading…'); void ensureLoaded(id).then(() => { if (open === id) show(); }); } else show();
  }

  const draw = () => { if (open) drawPage(open); else drawList(); };
  const go = (id: string | null) => { open = id; setPluginUrl(id); draw(); scrollTo(0, 0); };

  async function install(src: string, trusted = false): Promise<void> {
    const s = parseSource(src);
    if (!s) { msg = `Write it as ${SOURCE_EXAMPLE}.`; drawMsg(); return; }
    if (!trusted && !trustedSource(s)) { askTrust = src; msg = ''; drawTrust(); drawMsg(); return; }
    askTrust = null; busy = true; msg = 'Downloading…'; drawTrust(); drawMsg();
    try {
      const r = await installPlugin(src, { token: tokenNow(), trusted: true });
      msg = r.message;
      if (r.ok) { const i = el.querySelector<HTMLInputElement>('[data-plugin-form] input'); if (i) i.value = ''; }
    } finally { busy = false; drawMsg(); drawRows(); }
  }

  const onClick = (e: Event) => {
    const t = e.target as HTMLElement;
    const b = t.closest<HTMLElement>('[data-plugin-open],[data-plugin-back],[data-plugin-remove],[data-plugin-get],[data-plugin-anyway],[data-plugin-cancel]');
    if (!b) return;
    e.stopPropagation();
    if (b.dataset.pluginOpen) go(b.dataset.pluginOpen);
    else if (b.hasAttribute('data-plugin-back')) go(null);
    else if (b.dataset.pluginRemove) removePlugin(b.dataset.pluginRemove);
    else if (b.dataset.pluginGet) void install(b.dataset.pluginGet);
    else if (b.hasAttribute('data-plugin-anyway') && askTrust) void install(askTrust, true);
    else if (b.hasAttribute('data-plugin-cancel')) { askTrust = null; drawTrust(); }
  };
  const onChange = (e: Event) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.pluginOn) { e.stopPropagation(); void setPluginOn(t.dataset.pluginOn, t.checked); }
    else if (t.hasAttribute('data-plugin-token')) { const v = t.value.trim(); try { if (v) localStorage.setItem(TOKEN_KEY, v); else localStorage.removeItem(TOKEN_KEY); } catch { /* not kept */ } readStore(); }
  };
  const onSubmit = (e: Event) => {
    const f = (e.target as HTMLElement).closest('[data-plugin-form]'); if (!f) return;
    e.preventDefault();
    const v = (f.querySelector('input') as HTMLInputElement).value.trim(); if (v) void install(v);
  };
  const onInput = (e: Event) => { if ((e.target as HTMLElement).closest('[data-plugin-form]') && askTrust) { askTrust = null; drawTrust(); } };
  el.addEventListener('click', onClick); el.addEventListener('change', onChange); el.addEventListener('submit', onSubmit); el.addEventListener('input', onInput);

  let live = true;
  function readStore(): void {
    getText(STORE.owner, STORE.repo, STORE.path, tokenNow() || undefined)
      .then((f) => { if (live) { store = parseStore(JSON.parse(f.text)); drawRows(); } })
      .catch((e: unknown) => { if (live) { store = `Could not read the featured list: ${(e as Error).message}`; drawRows(); } });
  }
  readStore();
  // the list follows the registry (a switch, a download, a load error); an open page is left alone so the plugin's own page keeps its state
  const unsub = usePlugins.subscribe(() => { if (!open) drawRows(); });
  draw();
  // packaged plugins may still be loading on a cold start
  void loadPackaged().then(() => { if (live && !open) drawRows(); else if (live && open && !root) draw(); });
  // the updater helper may allow downloads (the answer takes a moment)
  void checkPluginHelper().then((ok) => { if (ok && live && !open) drawList(); });

  return () => { live = false; unsub(); unmountPage(); el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); el.removeEventListener('submit', onSubmit); el.removeEventListener('input', onInput); };
}
