// The history's move out of the browser, for real: the BUILT extension in Chromium with a history of its own, then the Rust helper is installed and the browser
// starts again. Run: pnpm build && (cd native && cargo build -p tv-helper) && node test/helper-e2e.mjs   (SHOTS=dir for pictures; port 8767 must be free)
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { synth } from './fixtures/synth.mjs';

const playwright = ['/opt/node-tools/node_modules/', '/usr/lib/node_modules/'].map((d) => { try { return createRequire(d)('playwright'); } catch { return null; } }).find(Boolean);
const ext = resolve('dist/extension'), program = resolve(process.env.HELPER ?? 'native/target/debug/turboviewer-helper'), work = mkdtempSync(join(tmpdir(), 'tv-move-')), profile = join(work, 'profile'), data = join(work, 'data'), shots = process.env.SHOTS ?? work;
mkdirSync(shots, { recursive: true }); mkdirSync(data);
const clip = join(work, 'clip.webm'); execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=15', '-t', '30', '-c:v', 'libvpx', '-b:v', '200k', clip]);
async function start() {
  const ctx = await playwright.chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, colorScheme: 'dark', viewport: { width: 1600, height: 950 }, env: { ...process.env, XDG_DATA_HOME: data }, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--autoplay-policy=no-user-gesture-required', '--host-resolver-rules=MAP *.youtube.com ~NOTFOUND'] });
  await ctx.route('https://www.youtube.com/**', (r) => (new URL(r.request().url()).pathname === '/clip.webm' ? r.fulfill({ path: clip, contentType: 'video/webm' }) : r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Fake - YouTube</title><ytd-watch-metadata><h1>Recorded after the move</h1><div id="owner"><ytd-channel-name><a href="/channel/UCzzzzzzzzzzzzzzzzzzzzzz">Fake Channel</a></ytd-channel-name></div></ytd-watch-metadata><div id="movie_player" class="html5-video-player"><video class="html5-main-video" src="/clip.webm" muted loop></video></div>' })));
  const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker', { timeout: 15000 }); return { ctx, id: new URL(sw.url()).host, sw };
}
const meta = (sw, k) => sw.evaluate((k) => new Promise((yes) => { const o = indexedDB.open('turboviewer'); o.onsuccess = () => { const g = o.result.transaction('meta').objectStore('meta').get(k); g.onsuccess = () => { o.result.close(); yes(g.result ?? null); }; }; }), k);
const inBrowser = (sw) => sw.evaluate(() => new Promise((yes) => { const o = indexedDB.open('turboviewer'); o.onsuccess = () => { const g = o.result.transaction('watches').objectStore('watches').count(); g.onsuccess = () => { o.result.close(); yes(g.result); }; }; }));
const sql = (q) => execFileSync('python3', ['-I', '-c', 'import sqlite3,sys; print(sqlite3.connect(sys.argv[1]).execute(sys.argv[2]).fetchone()[0])', join(data, 'turboviewer', 'history.db'), q]).toString().trim();
const wait = async (what, f, ms = 30000) => { const end = Date.now() + ms; for (;;) { const v = await f().catch(() => null); if (v) return v; if (Date.now() > end) throw new Error(`did not happen: ${what}`); await new Promise((r) => setTimeout(r, 300)); } };

const figure = (t) => /([\d,]+)\s*watches/.exec(t)?.[1].replaceAll(',', '');

// 1. a browser with a history, no helper
const list = Array.from({ length: Number(process.env.MANY ?? 6) }, (_, i) => synth().exact.map((w) => ({ ...w, id: `${w.id}-${i}`, ts: w.ts - i }))).flat();
let b = await start(); await wait('the database', () => meta(b.sw, 'x').then(() => true)); const p0 = await b.ctx.newPage(); await p0.goto(`chrome-extension://${b.id}/stats.html?tab=overview&direct=1`); await p0.waitForSelector('#tabs');
await b.sw.evaluate((l) => new Promise((yes) => { const o = indexedDB.open('turboviewer'); o.onsuccess = () => { const t = o.result.transaction('watches', 'readwrite'); for (const w of l) t.objectStore('watches').put(w); t.oncomplete = () => { o.result.close(); yes(); }; }; }), list);
assert.equal(await inBrowser(b.sw), list.length); assert.equal(await meta(b.sw, 'historyMoved'), null); await p0.reload(); await p0.waitForFunction(() => /watches/.test(document.querySelector('main')?.textContent ?? '')); const before = figure(await p0.textContent('main')); await b.ctx.close();
// 2. the helper is installed and the browser starts again
mkdirSync(join(profile, 'NativeMessagingHosts'), { recursive: true }); writeFileSync(join(profile, 'NativeMessagingHosts', 'com.turbonzl.turboviewer.json'), JSON.stringify({ name: 'com.turbonzl.turboviewer', description: 'x', path: program, type: 'stdio', allowed_origins: [`chrome-extension://${b.id}/`] }));
b = await start(); const t0 = Date.now(); await wait('the move', () => meta(b.sw, 'historyMoved')); console.log(`moved ${list.length} watches in ${Date.now() - t0} ms`); assert.equal(await meta(b.sw, 'moveProblem'), ''); assert.equal(Number(sql('select count(*) from watches')), list.length); assert.equal(await inBrowser(b.sw), list.length, 'the browser keeps its copy');
const page = await b.ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message)); const t1 = Date.now(); await page.goto(`chrome-extension://${b.id}/stats.html?tab=overview&direct=1`); await page.waitForFunction(() => /watches/.test(document.querySelector('main')?.textContent ?? '')); console.log(`stats page after ${Date.now() - t1} ms`);
assert.equal(figure(await page.textContent('main')), before, 'the same number of watches as before the move'); console.log(before, 'watches shown');
for (const t of ['Top', 'When', 'Insights', 'Overview']) { const at = Date.now(); await page.click(`.dk-tabs button:text-is("${t}")`); await page.waitForSelector(`.dk-tabs button[aria-pressed="true"]:text-is("${t}")`); console.log(t, 'after', Date.now() - at, 'ms'); await page.screenshot({ path: join(shots, `${t}.png`) }); } await page.screenshot({ path: join(shots, 'moved.png') });
// 3. what is recorded now goes to the file, and shows
const yt = await b.ctx.newPage(); await yt.goto('https://www.youtube.com/watch?v=aaaaaaaaaaa'); await yt.evaluate(() => document.querySelector('video').play()); await wait('a recorded watch', async () => sql("select count(*) from watches where json like '%Recorded after the move%'") === '1'); await yt.waitForTimeout(5000); await yt.close(); await page.waitForTimeout(1000);
assert.ok(Number(sql("select ms from watches where json like '%Recorded after the move%'")) > 3000); assert.equal(await inBrowser(b.sw), list.length, 'nothing new in the browser'); const l = (await page.goto(`chrome-extension://${b.id}/stats.html?tab=history&direct=1`), await page.waitForSelector('.dk-tabs'), await page.click('.dk-tabs button:text-is("History")'), await page.waitForSelector('.dk-media'), await page.click('.dk-tools button[aria-label="Filter"]'), await page.waitForSelector('.dk-sheet'), await page.waitForTimeout(400), await page.screenshot({ path: join(shots, 'Filter.png') }), await page.click('.dk-sheet button:text-is("Any length")'), await page.waitForSelector('text=Recorded after the move'), await page.click('.dk-sheet [aria-label="Close"]'), await page.screenshot({ path: join(shots, 'History.png') }), await page.textContent('main')); assert.match(l, /Recorded after the move/);
for (const [t, w] of [['you', '.dk-links'], ['app', '.card'], ['home', '#tvSearch']]) { await page.goto(`chrome-extension://${b.id}/stats.html?tab=${t}&direct=1`); await page.waitForSelector(w); await page.waitForTimeout(700); await page.screenshot({ path: join(shots, `tab-${t}.png`) }); }
// 3b. Settings, drawn from the core: every tab opens, says nothing odd, and stays inside the window
await page.goto(`chrome-extension://${b.id}/stats.html?tab=app&direct=1`); await page.waitForSelector('.dk-tabs');
for (const t of await page.$$eval('.dk-tabs button', (l) => l.map((x) => x.textContent.trim()))) {
  await page.click(`.dk-tabs button:text-is("${t}")`); await page.waitForSelector(`.dk-tabs button[aria-pressed="true"]:text-is("${t}")`); await page.waitForTimeout(600); await page.screenshot({ path: join(shots, `settings-${t}.png`), fullPage: true });
  const text = await page.textContent('main'); assert.doesNotMatch(text, /undefined|NaN|\[object|null/, t); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${t} is too wide`); console.log('settings', t, text.length);
}
// 3c. Google's file comes in through the picker, once; then a backup goes out, the history is deleted, and the backup brings it back
const count = () => Number(sql('select count(*) from watches')), choose = async (path) => { const [c] = await Promise.all([page.waitForEvent('filechooser'), page.click('main button:text-is("Choose a file")')]); await c.setFiles(path); };
const had = count(), file = join(work, 'watch-history.json'); writeFileSync(file, JSON.stringify(synth().takeoutEntries));
await page.click('.dk-tabs button:text-is("Data")'); await choose(file); await page.waitForFunction(() => /watch-history\.json/.test(document.querySelector('main').textContent)); const now = count(); assert.ok(now > had); console.log(now - had, 'brought in');
await page.waitForFunction(() => /not checked yet|left|to check/i.test(document.querySelector('main').textContent), null, { timeout: 8000 }).catch(() => console.log('NOTE nothing says how many videos are left to check'));
await page.waitForTimeout(500); await page.screenshot({ path: join(shots, 'settings-imported.png'), fullPage: true });
await choose(file); await page.waitForTimeout(2500); assert.equal(count(), now, 'the same file twice adds nothing');
await page.fill('main input[placeholder^="Password"], main input[aria-label^="Password"]', 'secret words'); const [saved] = await Promise.all([page.waitForEvent('download'), page.click('main button:text-is("Back up")')]); const backup = join(work, 'backup.json'); await saved.saveAs(backup); assert.doesNotMatch(readFileSync(backup, 'utf8'), /videoId/, 'sealed');
await page.click('main button:text-is("Delete the history on this computer")'); await page.waitForTimeout(400); await page.screenshot({ path: join(shots, 'settings-ask.png') }); await page.locator('button:text-is("Delete")').last().click(); await wait('deleted', async () => count() === 0);
await choose(backup); await page.waitForTimeout(1200); await page.screenshot({ path: join(shots, 'settings-password.png'), fullPage: true });
await page.waitForSelector('[role="alertdialog"] input'); await page.locator('[role="alertdialog"] input').fill('secret words'); await page.click('[role="alertdialog"] button:text-is("Open")'); await wait('the backup is back', async () => count() === now); await page.waitForFunction(() => /watch-history\.json/.test(document.querySelector('main').textContent)); console.log('backup, delete and restore');
// 4. it listens for the phone while the browser runs, and stops with it
const hello = async () => (await fetch('http://127.0.0.1:8767/turboviewer-sync/hello')).json(); const h = await wait('listening', hello); assert.equal(h.tv, 1); assert.equal(h.open, false); console.log('listens as', h.name);
await b.ctx.close(); await wait('the helper stops with the browser', async () => { try { await hello(); return false; } catch { return true; } }, 10000);
assert.deepEqual(errors, []); assert.ok(existsSync(join(data, 'turboviewer', 'history.db'))); console.log('all good');
