// Bundles the extension (dist/extension, Chromium browsers: Chrome, Brave, Edge, Helium) and zips it for releases. No Firefox build (owner, 2026-12-14).
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  await build({ ...common, entryPoints: { 'comment-acts': 'src/extension/comment-acts.ts' }, outdir: out, format: 'iife' }); // for the app's hidden comment page
  await build({ ...common, entryPoints: { 'twitch-android': 'src/extension/twitch-android.ts' }, outdir: out, format: 'iife' }); // the Twitch recorder for the app's Twitch view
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
  await build({ ...common, minify: true, entryPoints: { 'qr-scan': 'src/extension/qr-scan.ts' }, outdir: out, format: 'iife' }); // the camera and jsQR, loaded by stats.js when a code is scanned
  // (2026-12-16, the phone rebuild) the player and Shorts screens inside the app's own page (the stats page loads app-android.js), over a YouTube view that
  // shows only its video; the overlay pages above stay as the fallback while these never say ready.
  {
    const bodyOf = (f) => { const h = readFileSync(f, 'utf8'); const b = h.slice(h.indexOf('>', h.indexOf('<body')) + 1, h.lastIndexOf('</body>')); return b.replace(/<script\b[^>]*>\s*<\/script>/g, '').trim(); };
    const base = readFileSync('node_modules/turbothemes/dist/base.css', 'utf8');
    await build({ ...common, entryPoints: { 'app-android': 'src/extension/app-android.ts' }, outdir: out, format: 'iife',
      banner: { js: "if (window.TVNative && !window.__tvAppAndroidRan) { window.__tvAppAndroidRan = true;" }, footer: { js: '}' },
      define: { ...common.define, __WATCH_BODY__: JSON.stringify(bodyOf('src/extension/watch-ui.html')), __SHORTS_BODY__: JSON.stringify(bodyOf('src/extension/shorts-ui.html')),
        __WATCH_CSS__: JSON.stringify(`${base}\n${readFileSync('src/extension/watch-ui-page.css', 'utf8')}`), __SHORTS_CSS__: JSON.stringify(`${base}\n${readFileSync('src/extension/shorts-ui-page.css', 'utf8')}`) } });
  }
  cpSync('src/extension/stats.html', `${out}/stats.html`);
  cpSync('plugins/packaged', `${out}/plugins`, { recursive: true, filter: (p) => !p.endsWith('sources.json') }); // plugins that ship inside the app (src/plugins/host.ts)
  await build({ ...common, entryPoints: { plugins: 'src/extension/plugins-boot.ts' }, outdir: out, format: 'esm' }); // the plugin system and React, loaded by stats.js after it draws
  writeFileSync(`${out}/stats.css`, `${readFileSync('node_modules/turbothemes/dist/base.css', 'utf8')}\n${readFileSync('src/extension/motion.css', 'utf8')}\n${readFileSync('src/extension/stats.css', 'utf8')}`);
  cpSync('extension/icons', `${out}/icons`, { recursive: true });
  cpSync('android/app/src/main/assets/adblock.js', `${out}/adblock.js`);
  cpSync('extension/meta.js', `${out}/meta.js`);
  cpSync('extension/native.js', `${out}/native.js`);
}

/** The manifest with this build's version (a service worker background: Chromium only). */
function manifestFor() {
  const m = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
  m.version = version;
  m.background = { service_worker: 'background.js' };
  return m;
}

/** The new viewer's place in the manifest: its script before host.js, its reading of comments in YouTube's own world, and leave to run WebAssembly. */
function withDesk(m) {
  const mine = m.content_scripts.find((c) => c.js.includes('host.js'));
  mine.js.unshift('desk.js');
  m.content_scripts.find((c) => c.js.includes('main-desk.js')).js.push('desk-talk.js');
  m.content_security_policy.extension_pages = m.content_security_policy.extension_pages.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'");
  m.web_accessible_resources.push({ resources: ['desk/*'], matches: ['https://www.youtube.com/*'] });
  return m;
}

for (const [target, out] of [['chrome', 'dist/extension']]) {
  mkdirSync(out, { recursive: true });
  await build({ ...common, entryPoints: { background: 'src/extension/background.ts', stats: 'src/extension/stats.ts' }, outdir: out, format: 'iife' });
  await build({ ...common, entryPoints: { content: 'src/extension/content.ts' }, outdir: out, format: 'iife', define: { ...common.define, __TV_EMBLEM__: JSON.stringify(readFileSync('extension/icons/icon-mono.svg', 'utf8')) } });
  await build({ ...common, entryPoints: { 'twitch-content': 'src/extension/twitch-content.ts' }, outdir: out, format: 'iife' }); // the Twitch recorder (twitch.tv)
  // (2026-12-15, the desktop rebuild) TurboViewer's page lives in youtube.com's own document: host.js (document_start) hides YouTube's page, makes our
  // <body> and loads app.js into the same isolated world: the stats page and the player and Shorts screens (shadow roots), with their markup and sheets
  // built in. YouTube's real <video> is moved into those screens (desktop-own.ts in content.js). No iframes.
  await build({ ...common, entryPoints: { host: 'src/extension/host.ts', ls: 'src/extension/ls.ts' }, outdir: out, format: 'iife' });
  const bodyOf = (f) => { const h = readFileSync(f, 'utf8'); const b = h.slice(h.indexOf('>', h.indexOf('<body')) + 1, h.lastIndexOf('</body>')); return b.replace(/<script\b[^>]*>\s*<\/script>/g, '').trim(); };
  const base = readFileSync('node_modules/turbothemes/dist/base.css', 'utf8');
  await build({ ...common, entryPoints: { app: 'src/extension/app.ts' }, outdir: out, format: 'esm', define: { ...common.define,
    __STATS_BODY__: JSON.stringify(bodyOf('src/extension/stats.html')),
    __WATCH_BODY__: JSON.stringify(bodyOf('src/extension/watch-ui.html')), __SHORTS_BODY__: JSON.stringify(bodyOf('src/extension/shorts-ui.html')),
    __WATCH_CSS__: JSON.stringify(`${base}\n${readFileSync('src/extension/watch-ui-page.css', 'utf8')}`), __SHORTS_CSS__: JSON.stringify(`${base}\n${readFileSync('src/extension/shorts-ui-page.css', 'utf8')}`) } });
  cpSync('src/extension/ls.html', `${out}/ls.html`);
  await build({ ...common, entryPoints: { 'main-desk': 'src/extension/main-desk.ts' }, outdir: out, format: 'iife' }); // youtube.com's own world (manifest: world MAIN)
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
  // the computer's new viewer (desktop/): Rust, so only a release builds it (the Android job runs this script too, without --zip); `--desk` for a local one
  const desk = process.argv.includes('--zip') || process.argv.includes('--desk');
  if (desk) {
    execFileSync('sh', ['desktop/app/build.sh', `${process.cwd()}/${out}/desk`], { stdio: 'inherit' });
    await build({ ...common, entryPoints: { desk: 'desktop/app/ext/desk.ts', 'desk-talk': 'desktop/app/ext/talk.ts' }, outdir: out, format: 'iife' });
  }
  writeFileSync(`${out}/manifest.json`, JSON.stringify(desk ? withDesk(manifestFor()) : manifestFor(), null, 2));
  // the install script and the updater helper (Linux, Chromium browsers): see extension/native/install.sh
  if (target === 'chrome') cpSync('extension/native', `${out}/native`, { recursive: true, filter: (p) => !p.includes('__pycache__') });
  // the Rust helper (native/helper), built by helper.yml for Linux and Windows; a build without it ships the older helpers alone
  if (target === 'chrome' && existsSync('native/helper-bin')) cpSync('native/helper-bin', `${out}/native`, { recursive: true });
  if (process.argv.includes('--zip')) {
    const name = `turboviewer-${version}-extension.zip`;
    execFileSync('zip', ['-qr', `../${name}`, '.'], { cwd: out });
    console.log(`dist/${name}`);
  }
}
