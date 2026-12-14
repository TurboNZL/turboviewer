// Bundles the extension for each browser: dist/extension (Chrome, Brave, Edge) and dist/firefox (desktop and Android), and zips them for releases.
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const version = process.env.TV_VERSION ?? pkg.version;
// NODE_ENV: React (plugin pages, turboengine `plugins`) picks its production build from it, and a browser has no `process`
const common = { bundle: true, minify: false, target: 'es2022', sourcemap: false, legalComments: 'none', logLevel: 'warning', define: { 'process.env.NODE_ENV': '"production"' } };
rmSync('dist', { recursive: true, force: true });

// The Android app's web part: the stats page (same bundle, the app gives it `TVNative`), the recorder for YouTube's WebView, and the ad-blocking script.
{
  const out = 'dist/android-assets/web';
  mkdirSync(out, { recursive: true });
  await build({ ...common, entryPoints: { stats: 'src/extension/stats.ts' }, outdir: out, format: 'iife' });
  await build({ ...common, entryPoints: { 'content-android': 'src/extension/content-android.ts' }, outdir: out, format: 'iife' });
  // the dock: the engine's tab bar in a small WebView of its own (dock.ts), so the bar is drawn by the chosen UI style like the rest of the app
  await build({ ...common, entryPoints: { dock: 'src/extension/dock.ts' }, outdir: out, format: 'iife' });
  cpSync('src/extension/dock.html', `${out}/dock.html`);
  writeFileSync(`${out}/dock.css`, `${readFileSync('node_modules/turbothemes/dist/base.css', 'utf8')}\n${readFileSync('src/extension/dock-page.css', 'utf8')}`);
  // the app's own Shorts screen: an engine page laid over the YouTube view, which shows only the video (shorts-ui.ts, shorts-page.ts)
  await build({ ...common, entryPoints: { 'shorts-ui': 'src/extension/shorts-ui.ts' }, outdir: out, format: 'iife' });
  cpSync('src/extension/shorts-ui.html', `${out}/shorts-ui.html`);
  writeFileSync(`${out}/shorts-ui.css`, `${readFileSync('node_modules/turbothemes/dist/base.css', 'utf8')}\n${readFileSync('src/extension/shorts-ui-page.css', 'utf8')}`);
  // the app's own video player controls: the same kind of page, laid over the video (watch-ui.ts; watch-page.ts feeds it)
  await build({ ...common, entryPoints: { 'watch-ui': 'src/extension/watch-ui.ts' }, outdir: out, format: 'iife' });
  cpSync('src/extension/watch-ui.html', `${out}/watch-ui.html`);
  writeFileSync(`${out}/watch-ui.css`, `${readFileSync('node_modules/turbothemes/dist/base.css', 'utf8')}\n${readFileSync('src/extension/watch-ui-page.css', 'utf8')}`);
  cpSync('src/extension/stats.html', `${out}/stats.html`);
  cpSync('plugins/packaged', `${out}/plugins`, { recursive: true, filter: (p) => !p.endsWith('sources.json') }); // plugins that ship inside the app (src/plugins/host.ts)
  await build({ ...common, entryPoints: { plugins: 'src/extension/plugins-boot.ts' }, outdir: out, format: 'esm' }); // the plugin system and React, loaded by stats.js after it draws
  writeFileSync(`${out}/stats.css`, `${readFileSync('node_modules/turbothemes/dist/base.css', 'utf8')}\n${readFileSync('src/extension/motion.css', 'utf8')}\n${readFileSync('src/extension/stats.css', 'utf8')}`);
  cpSync('extension/icons', `${out}/icons`, { recursive: true });
  cpSync('android/app/src/main/assets/adblock.js', `${out}/adblock.js`);
  cpSync('extension/meta.js', `${out}/meta.js`);
  cpSync('extension/native.js', `${out}/native.js`);
}

/** The two browsers differ only in the manifest: Chrome wants a service worker and ignores Firefox's keys; Firefox wants background scripts (no service workers), its own id, and says it collects no data. */
function manifestFor(target) {
  const selfHosted = target === 'firefox-selfhosted';
  const m = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
  m.version = version;
  const gecko = m.browser_specific_settings; delete m.browser_specific_settings;
  if (target.startsWith('firefox')) {
    m.permissions = m.permissions.filter((p) => p !== 'nativeMessaging'); // Firefox updates a signed install itself
    delete m.key; // the fixed Chromium ID; Firefox uses its gecko id
    m.background = { scripts: ['background.js'] };
    m.browser_specific_settings = { gecko: { ...gecko.gecko, strict_min_version: '128.0', data_collection_permissions: { required: ['none'] }, ...(selfHosted ? { update_url: 'https://github.com/TurboNZL/turboviewer/releases/latest/download/updates.json' } : {}) }, gecko_android: { strict_min_version: '128.0' } };
  } else m.background = { service_worker: 'background.js' };
  return m;
}

// firefox: what AMO validates (no update_url is allowed there). firefox-selfhosted: the same plus the update feed, for the signed .xpi a phone installs from a file and then updates itself.
for (const [target, out] of [['chrome', 'dist/extension'], ['firefox', 'dist/firefox'], ['firefox-selfhosted', 'dist/firefox-selfhosted']]) {
  mkdirSync(out, { recursive: true });
  await build({ ...common, entryPoints: { background: 'src/extension/background.ts', stats: 'src/extension/stats.ts' }, outdir: out, format: 'iife' });
  await build({ ...common, entryPoints: { content: 'src/extension/content.ts' }, outdir: out, format: 'iife' });
  await build({ ...common, entryPoints: { 'twitch-content': 'src/extension/twitch-content.ts' }, outdir: out, format: 'iife' }); // the Twitch recorder (twitch.tv)
  await build({ ...common, entryPoints: { takeover: 'src/extension/takeover.ts' }, outdir: out, format: 'iife' });
  await build({ ...common, entryPoints: { 'main-desk': 'src/extension/main-desk.ts' }, outdir: out, format: 'iife' }); // youtube.com's own world (manifest: world MAIN)
  // the own player and Shorts screens, laid over youtube.com's player in an iframe (desktop-own.ts)
  await build({ ...common, entryPoints: { 'watch-ui': 'src/extension/watch-ui.ts', 'shorts-ui': 'src/extension/shorts-ui.ts' }, outdir: out, format: 'iife' });
  for (const n of ['watch-ui', 'shorts-ui']) {
    cpSync(`src/extension/${n}.html`, `${out}/${n}.html`);
    writeFileSync(`${out}/${n}.css`, `${readFileSync('node_modules/turbothemes/dist/base.css', 'utf8')}\n${readFileSync(`src/extension/${n}-page.css`, 'utf8')}`);
  }
  cpSync('src/extension/stats.html', `${out}/stats.html`);
  cpSync('plugins/packaged', `${out}/plugins`, { recursive: true, filter: (p) => !p.endsWith('sources.json') }); // plugins that ship inside the app (src/plugins/host.ts)
  await build({ ...common, entryPoints: { plugins: 'src/extension/plugins-boot.ts' }, outdir: out, format: 'esm' }); // the plugin system and React, loaded by stats.js after it draws
  // the engine's base.css and its motion classes (modules/motion) go in FRONT of ours so our layout wins ties and the themes' component rules stay weaker
  writeFileSync(`${out}/stats.css`, `${readFileSync('node_modules/turbothemes/dist/base.css', 'utf8')}\n${readFileSync('src/extension/motion.css', 'utf8')}\n${readFileSync('src/extension/stats.css', 'utf8')}`);
  cpSync('extension/rules.json', `${out}/rules.json`);
  cpSync('extension/ads-rules.json', `${out}/ads-rules.json`);
  // (round 24) the ad data pruning the app has always had (TurboBox's), in youtube.com's own world before any of YouTube's scripts
  cpSync('android/app/src/main/assets/adblock.js', `${out}/adblock.js`);
  cpSync('extension/meta.js', `${out}/meta.js`);
  cpSync('extension/icons', `${out}/icons`, { recursive: true });
  writeFileSync(`${out}/manifest.json`, JSON.stringify(manifestFor(target), null, 2));
  // the install script and the updater helper (Linux, Chromium browsers): see extension/native/install.sh
  if (target === 'chrome') cpSync('extension/native', `${out}/native`, { recursive: true, filter: (p) => !p.includes('__pycache__') });
  if (process.argv.includes('--zip')) {
    const name = `turboviewer-${version}-${{ chrome: 'extension', firefox: 'firefox', 'firefox-selfhosted': 'firefox-selfhosted' }[target]}.zip`;
    execFileSync('zip', ['-qr', `../${name}`, '.'], { cwd: out });
    console.log(`dist/${name}`);
  }
}
