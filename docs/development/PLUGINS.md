# Plugins

TurboViewer uses the turboengine module **`plugins`** (engine `modules/plugins`, taken at 3d76eae, plugin API 2), the same plugin system as TurboMusic, so a plugin written for one TurboNZL app runs in the others. Settings has one **Plugins** tab: the downloader and the **Featured** list at the top (read from `plugins/store.json` in this repository on `main`), then every plugin with an On/Off switch and an **Open** button to its own page (`?tab=plugins&plugin=<id>`). A plugin never gets a Settings tab of its own.

## Files

From the engine module, kept identical except where noted (port fixes back to the engine):
`src/plugins/api.ts`, `pluginsPure.ts`, `github.ts`, `registry.ts`, `debug.ts`, `test/plugins.test.ts`.
- `github.ts`: `GitHubError` assigns `status` in the constructor instead of a parameter property (this repo has `erasableSyntaxOnly`).
- `registry.ts`: the toast also carries its position as inline style, so it sits at the bottom in apps without Tailwind utilities.

This app's own:
- `src/plugins/host.ts`: the app's name and folder (`TurboViewer`, `turboviewer`), its look as readable pairs (look, colours, window size, app, the tab and the last undone scroll jump), `Section` and `Select` for plugin pages, the featured list, and the packaged plugins.
- `src/extension/plugins-tab.ts`: the tab itself. The engine's `PluginsTab.tsx` needs React Router and Tailwind; TurboViewer's Settings are plain DOM, so the tab is drawn without React with the same structure and words, using the engine's hooks (`.card`, `.btn`, `.btn-accent`, `.btn-ghost`, `.input`, the role=switch checkbox). A plugin's page is drawn by the plugin with the app's React into a root of its own.
- `src/extension/plugins-boot.ts` is built as `plugins.js`: the plugin system and React (about 700 KB) are a separate file the stats page loads after it draws, so starting the app does not get slower.

## Packaged plugins (why nothing is downloaded in the extension)

A Manifest V3 extension page may only run scripts from its own package (`script-src 'self'`, and Chrome does not allow loosening it), so the Blob URL `import()` the downloader uses is refused there. Plugins that must work without the helper can ship inside it (none do now, `PACKAGED` is empty): `plugins/packaged/<folder>/` holds the same `plugin.json` and `index.js` a person would download, copied unchanged from TurboNZL/turboengine-extras by `node scripts/sync-plugins.mjs <extras checkout>` (`sources.json` records the commit). The build puts them in `plugins/` of the extension and the app; `loadPackaged()` imports them from there and lists them as built in (they can be switched off, not removed). In the Android app (its page has no such rule) downloads work as in TurboMusic.

**Downloads in the extension go through the updater helper** (helper 5, since 2026-12-14). When the helper answers (`checkPluginHelper()` in host.ts, `hello` with `helper >= 5`), the downloader shows as in the app. A download is checked like any other, then `CODE_STORE.keep` sends `plugin.json` and `index.js` to the helper (`plugin-put`), which writes them into the extension's own folder, `~/.local/share/turboviewer/extension/plugins/dl/<id>/`; the page then imports `plugins/dl/<id>/index.js?v=<installedAt>` from its own package, which the CSP allows. Remove sends `plugin-drop`. Release updates never touch `plugins/dl/`. This only works when the running extension is the copy in the helper's folder (the one-command installer loads it from there); otherwise the download stops with a sentence saying so. Without the helper the downloader is replaced by a sentence pointing to the installer. The hook (`CODE_STORE`, `PluginCodeStore` in registry.ts) is in the engine module too.

## Plugins

- **Feedback toolbar** (`TurboNZL/turboengine-extras/Plugins/feedback-toolbar`, featured; packaged until 2026-12-14, now downloaded so it updates on its own: in the extension through the updater helper v5, `feedbackUnbundled()` in stats.ts downloads it once for anyone who had it on). It also replaces TurboViewer's own diagnostics report (owner, 2026-12-14): its recordings carry a recipe. It replaced the toolbar that was built in (the switch in Diagnostics). On the first start of this version the old settings move to the plugin's storage once (`turbo.plugin.feedback.repo|token|on`, and the plugin is switched on if the old toolbar was), so it comes back as it was. Its pins belong to a page (`location.pathname + location.search`): the page's address follows the tab (`syncUrl`) and a `popstate` is sent on each tab change so the plugin notices. The old draft key (`turboviewer.feedbackDraft`) is not carried over.

## Debug breadcrumbs

`dbg(kind, data)` (`src/plugins/debug.ts`, called through `plugins.js`): `tab` on each tab change, `jump` when the scroll guard undoes a jump to the top. They cost nothing until a recorder plugin listens.

## Not done / not checked
- Previews (`src/extension/embed.ts`): `APP.preview` opens the page with `?tvembed=<look>`; it wears that look and saves nothing. On the phone a video cannot play there (Home shows, with a note).
- Checked in happy-dom with the built `plugins.js` (packaged feedback plugin loads, switch, its page renders with the app's React, the toolbar appears when on, the extension's no-download text). Not run in a real browser or on a phone; the Blob URL download path in the Android WebView is untested.
