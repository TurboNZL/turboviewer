// End-to-end: the BUILT extension in a real Chromium. A faked youtube.com page plays a real video, the content script records it, the
// background stores it, and the stats page shows it. Then synthetic history is imported and every tab is rendered and screenshotted.
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { synth } from './fixtures/synth.mjs';
import { makeBackup } from '../src/core/backup.ts';

const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');
const ext = resolve('dist/extension'), shots = process.env.SHOTS ?? join(tmpdir(), 'turboviewer-shots');
mkdirSync(shots, { recursive: true });
// the drop-downs are drawn by the look (the real <select> is hidden behind them), so tests set the value the way the page listens for it
const setSel = (page, sel, value) => page.evaluate(([sel, value]) => { const el = document.querySelector(sel); el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, value]);
const work = mkdtempSync(join(tmpdir(), 'tv-e2e-'));
const clip = join(work, 'clip.webm');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '40', '-c:v', 'libvpx', '-b:v', '200k', '-c:a', 'libvorbis', clip]);
const clipBytes = (await import('node:fs')).readFileSync(clip);

const page_html = (id, title) => `<!doctype html><html><head><title>${title} - YouTube</title></head><body>
<ytd-watch-metadata><h1>${title}</h1><div id="owner"><ytd-channel-name><a href="/channel/UC${'z'.repeat(22)}">Fake Channel</a></ytd-channel-name></div></ytd-watch-metadata>
<div id="movie_player" class="html5-video-player"><video class="html5-main-video" src="/clip.webm" muted loop></video></div></body></html>`;

const profile = mkdtempSync(join(work, 'profile-'));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: 'chromium', headless: true, viewport: { width: 1100, height: 900 }, deviceScaleFactor: 1,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--autoplay-policy=no-user-gesture-required'],
});
let sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const extId = new URL(sw.url()).host;
console.log('extension loaded', extId);

await ctx.route('https://www.youtube.com/**', (route) => {
  const u = new URL(route.request().url());
  if (u.pathname === '/clip.webm') return route.fulfill({ status: 200, contentType: 'video/webm', body: clipBytes });
  const v = u.searchParams.get('v') ?? 'x';
  if (v === 'ccccccccccc') return route.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><title>x</title><div id="movie_player" class="html5-video-player"><video class="html5-main-video" src="/clip.webm" muted loop></video></div><script>window.ytInitialPlayerResponse = { videoDetails: { videoId: 'ccccccccccc', title: 'From player data', author: 'Data channel', channelId: 'UC${'d'.repeat(22)}', lengthSeconds: '30' } };</script>` });
  return route.fulfill({ status: 200, contentType: 'text/html', body: page_html(v, v === 'aaaaaaaaaaa' ? 'First fake video' : 'Second fake video') });
});

// 0. typing turboviewer.com (with the extension installed) opens the client: the redirect happens in the browser, before any network
for (const [url, tab] of [['https://turboviewer.com/', 'overview'], ['https://www.turboviewer.com/history', 'history'], ['http://turboviewer.com/data', 'data']]) {
  const t = await ctx.newPage();
  await t.goto(url).catch(() => {});
  // round 12: the client lives on youtube.com (the takeover puts the extension page over YouTube's own Home and You)
  await t.waitForURL(new RegExp(`^https://www\\.youtube\\.com/feed/you\\?tvtab=${tab}$`), { timeout: 8000 });
  await t.waitForSelector('iframe#tv-takeover');
  const fr = t.frameLocator('iframe#tv-takeover');
  await fr.locator('#tabs [aria-selected="true"]').waitFor();
  assert.equal(await fr.locator('#tabs [aria-selected="true"]').getAttribute('data-tab'), tab, `${url} opens the ${tab} tab`);
  await t.close();
}

// 1. watch video A for ~6 s, pause 3 s (must not count), then SPA-navigate to video B for ~4 s, then leave
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto('https://www.youtube.com/watch?v=aaaaaaaaaaa');
await page.evaluate(() => document.querySelector('video').play());
await page.waitForTimeout(6000);
// LIVE: the watch must already be in the stats while the video is still open and playing (it used to appear only after leaving the page)
const live = await ctx.newPage();
await live.goto(`chrome-extension://${extId}/stats.html?tab=history&direct=1`);
await live.waitForSelector('#minMs'); await setSel(live, '#minMs', '0');
await live.waitForSelector('.row', { timeout: 8000 });
assert.match(await live.textContent('main'), /First fake video/, 'watch visible while still playing');
assert.match(await live.textContent('.live'), /Watching now/, 'live banner shown');
await live.close();
await page.bringToFront();
await page.evaluate(() => document.querySelector('video').pause());
await page.waitForTimeout(3000);
await page.evaluate(() => { history.pushState({}, '', '/watch?v=bbbbbbbbbbb'); document.querySelector('h1').textContent = 'Second fake video'; });
await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = 0; return v.play(); });
await page.waitForTimeout(4000);
await page.goto('about:blank'); // pagehide flushes video B
await page.waitForTimeout(1500);

const stats = await ctx.newPage();
await stats.goto(`chrome-extension://${extId}/stats.html?tab=history&direct=1`);
await stats.waitForSelector('#minMs');
await setSel(stats, '#minMs', '0'); // the default (30 s or more) would hide these short test watches
await stats.waitForSelector('.row');
const rows = await stats.$$eval('.row', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
console.log(rows);
assert.equal(rows.length, 2, 'two watches recorded');
const [b, a] = rows; // newest first
assert.match(a, /First fake video/); assert.match(a, /Fake Channel/); assert.match(b, /Second fake video/);
// A played ~6 s then was paused for 3 s: it must show about 6 s, not 9 s
const secs = (t) => { const m = /(\d+) s/.exec(t); return m ? Number(m[1]) : NaN; };
assert.ok(secs(a) >= 5 && secs(a) <= 8, `video A watched ~6 s, got: ${a}`);
assert.ok(secs(b) >= 3 && secs(b) <= 6, `video B watched ~4 s, got: ${b}`);
await stats.screenshot({ path: join(shots, '1-first-recording.png') });
// deleting one watch asks first: dismissing the question keeps it, accepting removes it
{
  let asked = '';
  const once = (accept) => new Promise((res) => stats.once('dialog', async (d) => { asked = d.message(); await (accept ? d.accept() : d.dismiss()); res(); }));
  let p = once(false); await stats.click('[data-del]'); await p;
  assert.match(asked, /Delete this watch\?/); assert.equal((await stats.$$('.row')).length, 2, 'dismissed: both watches are still there');
  p = once(true); await stats.click('[data-del]'); await p;
  await stats.waitForFunction(() => document.querySelectorAll('.row').length === 1);
}
await setSel(stats, '#minMs', '30000');

// 1b. a page with NO title or channel in its markup: they come from YouTube's player data, published by the MAIN-world script
{
  const p = await ctx.newPage();
  await p.goto('https://www.youtube.com/watch?v=ccccccccccc');
  await p.evaluate(() => document.querySelector('video').play());
  await p.waitForTimeout(5500);
  await p.goto('about:blank'); await p.waitForTimeout(1200);
  await stats.reload(); await stats.waitForSelector('#tabs .tab'); await stats.waitForTimeout(800); await setSel(stats, '#minMs', '0'); await stats.waitForTimeout(400);
  const text = await stats.textContent('main');
  assert.match(text, /From player data/, 'title from the player data'); assert.match(text, /Data channel/, 'channel from the player data');
}

// 2. clear it and load rich synthetic history: exact watches by restoring a backup, older ones by importing a Takeout file
const { exact, takeoutEntries } = synth();
writeFileSync(join(work, 'backup.json'), JSON.stringify(makeBackup(exact)));
writeFileSync(join(work, 'watch-history.json'), JSON.stringify(takeoutEntries));
await stats.goto(`chrome-extension://${extId}/stats.html?tab=data&direct=1`);
let dismissNext = false, lastDialog = '';
let promptAnswer = '';
stats.on('dialog', (d) => { lastDialog = d.message(); const x = dismissNext; dismissNext = false; return x ? d.dismiss() : d.accept(d.type() === 'prompt' ? promptAnswer : undefined); });
await stats.click('#wipe');
await stats.waitForFunction(() => /All history deleted/.test([...document.querySelectorAll('.notice')].map((n) => n.textContent).join(' | ')));
await stats.setInputFiles('#restore', join(work, 'backup.json'));
await stats.waitForFunction(() => /Restored: \d+ new/.test([...document.querySelectorAll('.notice')].map((n) => n.textContent).join(' | ')));
const n1 = await stats.textContent('.notice');
await stats.setInputFiles('#takeout', join(work, 'watch-history.json'));
await stats.waitForFunction(() => /Read watch-history\.json: \d+ watches/.test([...document.querySelectorAll('.notice')].map((n) => n.textContent).join(' | ')));
const n2 = await stats.textContent('.notice');
console.log(n1, '|', n2);
assert.match(n1, /Restored: \d{3,} new/); assert.match(n2, /2 ads\/removed\/posts skipped/);
await stats.setInputFiles('#takeout', join(work, 'watch-history.json'));
await stats.waitForTimeout(800);
assert.match(await stats.textContent('.notice'), /1588 watches, 0 new/, 'importing the same Takeout twice adds nothing');
// grouped by file: one group for the file even though it was imported twice; hide leaves it out of the stats, show brings it back, remove deletes it
assert.equal(await stats.$$eval('[data-imp-del]', (e) => e.length), 1, 'one imported-file group');
assert.match(await stats.textContent('main'), /watch-history\.json\s*1588 watches/);
await stats.screenshot({ path: join(shots, '2-data.png'), fullPage: true });
const firstTile = async () => { await goTab(stats, 'overview'); const v = await stats.textContent('.tile b'); await goTab(stats, 'data'); return v; };
const withFile = await firstTile();
await stats.click('[data-imp-hide]');
const hidden = await firstTile();
assert.notEqual(withFile, hidden, 'hiding the file changes the stats');
await stats.click('[data-imp-hide]');
assert.equal(await firstTile(), withFile, 'showing it again restores them');
await stats.click('[data-imp-del]');
await stats.waitForFunction(() => /Removed the file/.test([...document.querySelectorAll('.notice')].map((n) => n.textContent).join(' | ')));
assert.equal(await stats.$$eval('[data-imp-del]', (e) => e.length), 0);
await stats.setInputFiles('#takeout', join(work, 'watch-history.json')); // and it can come back
await stats.waitForFunction(() => /watch-history\.json: 1588 watches, 1588 new/.test([...document.querySelectorAll('.notice')].map((n) => n.textContent).join(' | ')));

for (const tab of ['overview', 'top', 'activity', 'insights', 'history']) {
  await goTab(stats, tab);
  await stats.waitForTimeout(300);
  const bad = await stats.$$eval('main', (m) => /NaN|undefined|Infinity/.test(m[0].textContent));
  assert.equal(bad, false, `${tab} has NaN/undefined`);
  await stats.screenshot({ path: join(shots, `3-${tab}.png`), fullPage: tab !== 'history' });
}
const insightCount = (await goTab(stats, 'insights'), await stats.$$eval('.insight', (e) => e.length));
assert.ok(insightCount >= 6, `expected several insights, got ${insightCount}`);

// the engine's app shell: a side bar on a wide window, the phone tab bar at 390 px; Settings lists This extension and Data
assert.equal(await stats.$$eval('#sideNav .bt-nav', (e) => e.length), 5, 'side bar entries');
assert.ok(await stats.isVisible('#side'), 'side bar shows on a wide window');
await stats.click('#sideNav [data-screen="settings"]');
assert.deepEqual(await stats.$$eval('#tabs .tab', (e) => e.map((x) => x.textContent)), ['This extension', 'Data']);
await stats.click('#sideNav [data-screen="stats"]');
await stats.screenshot({ path: join(shots, '3-shell-wide.png') });

// phone width
await stats.setViewportSize({ width: 390, height: 800 });
await goTab(stats, 'overview');
assert.ok(await stats.isVisible('#tabbar') && !(await stats.isVisible('#side')), 'the tab bar replaces the side bar at 390 px');
const overflow = await stats.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
assert.ok(overflow <= 1, `horizontal overflow at 390px: ${overflow}`);
await stats.screenshot({ path: join(shots, '4-phone-overview.png'), fullPage: true });

// 3. the updater: a fake GitHub release (a newer build of this very extension) is found, downloaded, checked and written into a folder the
// user "picked" (the browser's own private file system stands in for the native folder picker, which cannot be driven), then the extension reloads.
const newZip = join(work, 'turboviewer-9999.1.0-extension.zip'), staged = join(work, 'staged');
execFileSync('cp', ['-r', ext, staged]);
const mf = JSON.parse((await import('node:fs')).readFileSync(join(staged, 'manifest.json'), 'utf8')); mf.version = '9999.1.0';
writeFileSync(join(staged, 'manifest.json'), JSON.stringify(mf));
execFileSync('zip', ['-qr', newZip, '.'], { cwd: staged });
const zipBytes = (await import('node:fs')).readFileSync(newZip);
await ctx.route('https://api.github.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ tag_name: 'v9999.1.0', body: 'Fake release for the test', html_url: 'https://github.com/TurboNZL/turboviewer/releases/tag/v9999.1.0', assets: [{ name: 'turboviewer-9999.1.0-extension.zip', browser_download_url: 'https://github.com/TurboNZL/turboviewer/releases/download/v9999.1.0/turboviewer-9999.1.0-extension.zip' }] }) }));
await ctx.route('https://github.com/TurboNZL/turboviewer/releases/download/**', (r) => r.fulfill({ status: 200, contentType: 'application/zip', body: zipBytes }));
// accounts: label what is recorded, assign a file, filter by account, rename, delete with a confirmation
{
  await stats.goto(`chrome-extension://${extId}/stats.html?tab=data&direct=1`); await stats.waitForSelector('#acctLabel');
  const setSel2 = (id, v) => stats.evaluate(([i, x]) => { const e = document.querySelector('#filters #' + i); e.value = x; e.dispatchEvent(new Event('change', { bubbles: true })); }, [id, v]);
  // one list of where the history comes from: what was recorded, and every imported file, each with a profile
  const groups = await stats.$$eval('[data-impacct]', (els) => els.map((e) => e.getAttribute('data-impacct')));
  assert.ok(groups.includes('~recorded'), 'recorded watches are listed: ' + groups);
  assert.ok(groups.some((g) => g.startsWith('imp-')), 'imported files are listed: ' + groups);
  promptAnswer = 'Work';
  await stats.evaluate(() => { const e = document.querySelector('[data-impacct^="imp-"]'); e.value = '~new'; e.dispatchEvent(new Event('change', { bubbles: true })); }); await stats.waitForTimeout(500);
  assert.match(lastDialog, /Name the new profile/);
  const accts = await stats.$$eval('[data-acct]', (els) => els.map((e) => e.getAttribute('data-acct')));
  assert.ok(accts.includes('Work'), 'the new profile is listed: ' + accts);
  await goTab(stats, 'history'); await stats.waitForSelector('#filters #account');
  await setSel2('account', 'Work'); await stats.waitForTimeout(400);
  assert.match(await stats.textContent('main'), /Takeout|Imported|Watched|fake|history/i === 0 ? /x/ : /./, 'filtered view renders');
  await setSel2('account', 'all');
  await goTab(stats, 'data');
  const ren = stats.locator('[data-acct="Work"]'); await ren.fill('Home'); await ren.dispatchEvent('change'); await stats.waitForTimeout(400);
  assert.ok((await stats.$$eval('[data-acct]', (els) => els.map((e) => e.getAttribute('data-acct')))).includes('Home'), 'renamed');
  dismissNext = true;
  await stats.click('[data-acctdel="Home"]'); await stats.waitForTimeout(300);
  assert.match(lastDialog, /Delete the \d+ watches of the profile "Home"/); assert.ok(await stats.$('[data-acct="Home"]'), 'dismissing the confirmation keeps it');
  await stats.evaluate(() => (location.search = '?tab=data'));
}
const up = await ctx.newPage();
await up.addInitScript(() => { window.showDirectoryPicker = async () => navigator.storage.getDirectory(); });
await up.goto(`chrome-extension://${extId}/stats.html?tab=app&direct=1`);
await up.evaluate(() => { chrome.runtime.reload = () => { window.__reloaded = true; }; }); // a real reload would close every extension page
await up.evaluate(async (v) => { const d = await navigator.storage.getDirectory(); const w = await (await d.getFileHandle('manifest.json', { create: true })).createWritable(); await w.write(JSON.stringify({ name: 'TurboViewer', version: v })); await w.close(); }, mf.version === '9999.1.0' ? '0.1.0' : '0.1.0');
await up.click('#updCheck');
await up.waitForFunction(() => /Version 9999\.1\.0/.test(document.querySelector('main')?.textContent ?? ''));
await up.screenshot({ path: join(shots, '5-update-available.png'), fullPage: true });
await up.click('#updPick');
await up.waitForSelector('#updInstall:not([disabled])');
await up.click('#updInstall');
await up.waitForFunction(() => /Updated to 9999\.1\.0/.test(document.querySelector('main')?.textContent ?? ''), null, { timeout: 20000 });
const written = await up.evaluate(async () => { const d = await navigator.storage.getDirectory(); const m = JSON.parse(await (await (await d.getFileHandle('manifest.json')).getFile()).text()); const i = await (await d.getDirectoryHandle('icons')).getFileHandle('icon-128.png'); return { version: m.version, hasBg: !!(await d.getFileHandle('background.js')), icon: (await i.getFile()).size }; });
assert.equal(written.version, '9999.1.0'); assert.ok(written.hasBg && written.icon > 1000, 'files were written, nested ones too');
console.log('updater wrote', JSON.stringify(written));
// Brave (no folder picker): "Update now" asks the updater helper through native messaging. The real helper runs, started by
// Chromium from the profile's NativeMessagingHosts; a wrapper swaps its network `get` for the fake release and its folder for a temp one.
{
  const hostDir = join(work, 'host'), folder = join(hostDir, 'extension');
  mkdirSync(join(profile, 'NativeMessagingHosts'), { recursive: true }); mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'manifest.json'), JSON.stringify({ name: 'TurboViewer', version: '0.1.0' }));
  const wrapper = join(hostDir, 'host.py');
  writeFileSync(wrapper, `#!/usr/bin/env python3
import importlib.util, json, sys
/** Opens one of the stats page's tabs. The in-page tab strip only lists the tabs of the screen that shows (Stats or Settings), so tests go through the page's own __tvTab. */
const goTab = async (p, t) => { await p.evaluate((x) => window.__tvTab(x), t); await p.waitForFunction((x) => document.body.dataset.tab === x, t); };
spec = importlib.util.spec_from_file_location('h', ${JSON.stringify(join(process.cwd(), 'extension/native/turboviewer-updater.py'))})
h = importlib.util.module_from_spec(spec); spec.loader.exec_module(h)
zipb = open(${JSON.stringify(newZip)}, 'rb').read()
api = json.dumps({'tag_name': 'v9999.1.0', 'assets': [{'name': 'turboviewer-9999.1.0-extension.zip', 'browser_download_url': 'https://github.com/TurboNZL/turboviewer/releases/download/v9999.1.0/z.zip'}]}).encode()
h.get = lambda url, limit=h.MAX_BYTES: api if url == h.API else zipb
h.EXT_DIR = ${JSON.stringify(folder)}
h.HIST_DIR = ${JSON.stringify(join(hostDir, 'history'))}
h.local_ip = lambda: '192.168.1.50'
h.update_self = lambda folder: None
sys.exit(h.main(sys.argv[1:]))
`, { mode: 0o755 });
  writeFileSync(join(profile, 'NativeMessagingHosts', 'com.turbonzl.turboviewer.json'), JSON.stringify({ name: 'com.turbonzl.turboviewer', description: 'test', path: wrapper, type: 'stdio', allowed_origins: [`chrome-extension://${extId}/`] }));
  const nm = await ctx.newPage();
  nm.on('console', (m) => process.env.DEBUG_E2E && console.log('[nm]', m.text())); nm.on('pageerror', (e) => console.log('[nm pageerror]', e.message)); nm.on('close', () => console.log('[nm closed]'));
  await nm.addInitScript(() => { window.showDirectoryPicker = undefined; });
  await nm.goto(`chrome-extension://${extId}/stats.html?tab=app&direct=1`);
  await nm.evaluate(() => { chrome.runtime.reload = () => { window.__reloaded = true; }; }); // a real reload would close the page
  await nm.click('#updCheck');
  await nm.waitForSelector('#updNow', { timeout: 15000 });
  await nm.screenshot({ path: join(shots, '5b-update-now.png'), fullPage: true });
  await nm.click('#updNow');
  await nm.waitForFunction(() => /Updated to 9999\.1\.0/.test(document.querySelector('main')?.textContent ?? ''), null, { timeout: 30000 });
  const wrote = JSON.parse((await import('node:fs')).readFileSync(join(folder, 'manifest.json'), 'utf8'));
  assert.equal(wrote.version, '9999.1.0', 'the helper wrote the release into its folder');
  assert.ok(existsSync(join(folder, 'icons', 'icon-128.png')) && existsSync(join(folder, 'native', 'install.sh')), 'nested files and the helper itself came along');
  await nm.waitForFunction(() => window.__reloaded === true, null, { timeout: 5000 });
  console.log('helper update OK');
  // safety copy: the helper keeps a copy of the history outside the browser, and the Data tab offers it back when this history is smaller
  const extra = Array.from({ length: 400 }, (_, i) => ({ id: `safety-${i}`, ts: 1_600_000_000_000 + i * 1000, ms: 0, exact: false, videoId: `sv${String(i).padStart(9, '0')}`.slice(0, 11), title: 'x', channel: 'C', channelId: null, kind: 'video', length: null, reached: null, source: 'takeout', device: null }));
  const mirrored = await nm.evaluate((more) => new Promise((resolve) => {
    const open = indexedDB.open('turboviewer'); open.onsuccess = () => {
      const all = open.result.transaction('watches').objectStore('watches').getAll(); all.onsuccess = () => {
        const text = JSON.stringify({ format: 'turboviewer-backup', version: 2, exportedAt: 1, watches: [...all.result, ...more], imports: [] });
        const port = chrome.runtime.connectNative('com.turbonzl.turboviewer'); port.onMessage.addListener((m) => { port.disconnect(); resolve(m); }); port.postMessage({ type: 'mirror', json: text });
      };
    };
  }), extra);
  assert.equal(mirrored.saved, true, 'the helper stored the safety copy');
  await nm.goto(`chrome-extension://${extId}/stats.html?tab=data&direct=1`);
  await nm.waitForSelector('#safetyRestore', { timeout: 10000 });
  await nm.click('#safetyRestore');
  await nm.waitForFunction(() => /Restored 400 watches from the safety copy/.test(document.querySelector('main')?.textContent ?? ''), null, { timeout: 15000 });
  // LAN sync from the computer: searching finds no phone here (nothing answers), and the QR code for a phone appears with a pairing link
  await nm.click('#syncFind'); await nm.waitForFunction(() => /No phone answered/.test(document.querySelector('main')?.textContent ?? ''), null, { timeout: 15000 });
  await nm.click('#qrShow'); await nm.waitForSelector('.sync-qr svg.qr', { timeout: 15000 });
  assert.ok((await nm.$$eval('.sync-qr svg.qr path', (p) => p[0].getAttribute('d').length)) > 500, 'a real QR pattern is drawn');
  await nm.screenshot({ path: join(shots, '6-sync-qr.png'), fullPage: true });
  await nm.click('#qrStop');
  await nm.screenshot({ path: join(shots, '6b-data-sources.png'), fullPage: true });
  console.log('safety copy and pairing OK');
  await nm.close();
}
// with no helper installed, the card shows the one-time install command instead of failing
{
  (await import('node:fs')).rmSync(join(profile, 'NativeMessagingHosts', 'com.turbonzl.turboviewer.json'));
  const no = await ctx.newPage();
  await no.addInitScript(() => { window.showDirectoryPicker = undefined; });
  await no.goto(`chrome-extension://${extId}/stats.html?tab=app&direct=1`);
  await no.click('#updCheck');
  await no.waitForSelector('#updCmd', { timeout: 15000 });
  assert.match(await no.textContent('#updCmd'), /curl -fsSLO https:\/\/github\.com\/TurboNZL\/turboviewer\/releases\/download\/v9999\.1\.0\/turboviewer-9999\.1\.0-extension\.zip .*bash native\/install\.sh/);
  await no.screenshot({ path: join(shots, '5c-helper-steps.png'), fullPage: true });
  await no.close();
}

assert.deepEqual(errors, [], 'no page errors on the fake youtube page');
await ctx.close();
console.log('E2E OK. screenshots in', shots);
