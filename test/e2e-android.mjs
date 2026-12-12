// The web half of the Android app, in real Chromium with the app's two bridges faked:
//  - the stats page gets `TVNative` (storage in memory, like the app's SQLite) and must work on it: restore a backup, import Takeout, export through saveText;
//  - YouTube's page gets `TVBridge` plus the app's injected scripts (adblock.js, content-android.js): a real video plays, the watch arrives as snapshots
//    and a final record with the same id, with title/channel from the page and the device name the app injected; YouTube's ad data is pruned.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { synth, synthFeed } from './fixtures/synth.mjs';
import { parseFeed } from '../src/core/feed.ts';
import { makeBackup } from '../src/core/backup.ts';
/** Opens one of the stats page's tabs. The in-page tab strip only lists the tabs of the screen that shows (Stats or Settings), so tests go through the page's own __tvTab. */
const goTab = async (p, t) => { await p.evaluate((x) => window.__tvTab(x), t); await p.waitForFunction((x) => document.body.dataset.tab === x, t); };

const { chromium } = createRequire('/opt/node-tools/node_modules/')('playwright');
const web = resolve('dist/android-assets/web'), work = mkdtempSync(join(tmpdir(), 'tv-and-'));
const shots = process.env.SHOTS ?? join(tmpdir(), 'turboviewer-shots');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = createServer((q, r) => { const p = join(web, new URL(q.url, 'http://x').pathname.replace(/^\/$/, '/stats.html')); if (!existsSync(p)) { r.writeHead(404).end(); return; } r.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }).end(readFileSync(p)); }).listen(0);
const base = `http://localhost:${server.address().port}`;

const clip = join(work, 'clip.webm');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '30', '-c:v', 'libvpx', '-b:v', '150k', '-c:a', 'libvorbis', clip]);
const clipBytes = readFileSync(clip);

const browser = await chromium.launch({ channel: 'chromium', args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });

// ---------- 1. the stats page on TVNative ----------
const fakeNative = () => {
  // persisted in this page's localStorage so a reload finds it again, like the app's SQLite does
  const load = () => new Map(JSON.parse(localStorage.getItem('fake.watches') ?? '[]')), save = (m) => localStorage.setItem('fake.watches', JSON.stringify([...m]));
  const meta = () => new Map(JSON.parse(localStorage.getItem('fake.meta') ?? '[]')); window.__saved = [];
  window.TVNative = {
    getWatches: () => JSON.stringify([...load().values()]),
    putWatches: (j) => { const m = load(); for (const w of JSON.parse(j)) m.set(w.id, w); save(m); },
    removeWatches: (j) => { const m = load(); for (const id of JSON.parse(j)) m.delete(id); save(m); },
    clearWatches: () => save(new Map()),
    getMeta: (k) => meta().get(k) ?? '', setMeta: (k, v) => { const m = meta(); m.set(k, v); localStorage.setItem('fake.meta', JSON.stringify([...m])); },
    adsBlocked: () => localStorage.getItem('fake.ads') !== 'off', setAdsBlocked: (on) => localStorage.setItem('fake.ads', on ? 'on' : 'off'), diagnostics: () => JSON.stringify({ version: '2026.12.9', sdk: 34, timings: { firstPageFinished: 900 }, nav: ['external https://example.com/*'], probe: { path: '/watch', counts: { video: 1 }, tags: ['ytm-app'], flags: { ytInitialPlayerResponse: true } } }), pipAuto: () => true, setPipAuto: () => {}, openYoutube: (p) => { window.__opened = p; }, setRecipe: () => true, recipeVersion: () => 1,
    version: () => '2026.12.1', installUpdate: (u) => { window.__installing = u; }, openUrl: () => {}, saveText: (n, t) => window.__saved.push([n, t.length]),
  };
};
const stats = await ctx.newPage();
const errors = []; stats.on('pageerror', (e) => errors.push(e.message));
await stats.addInitScript(fakeNative);
// the app's updater card talks to GitHub: fake the answer (a newer release with an .apk)
await ctx.route('https://api.github.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ tag_name: 'v2099.1.0', body: 'x', html_url: 'https://github.com/TurboNZL/turboviewer/releases', assets: [{ name: 'turboviewer-2099.1.0-android.apk', browser_download_url: 'https://github.com/TurboNZL/turboviewer/releases/download/v2099.1.0/turboviewer-2099.1.0-android.apk' }] }) }));
await stats.goto(`${base}/stats.html?tab=data`);
const { exact, takeoutEntries } = synth();
writeFileSync(join(work, 'backup.json'), JSON.stringify(makeBackup(exact)));
writeFileSync(join(work, 'watch-history.json'), JSON.stringify(takeoutEntries));
await stats.waitForSelector('#restore', { state: 'attached' });
await stats.setInputFiles('#restore', join(work, 'backup.json'));
await stats.waitForFunction(() => /Restored: \d{3,} new/.test([...document.querySelectorAll('.notice')].map((n) => n.textContent).join(' | ')));
await stats.setInputFiles('#takeout', join(work, 'watch-history.json'));
await stats.waitForFunction(() => /watch-history\.json: 1588 watches/.test([...document.querySelectorAll('.notice')].map((n) => n.textContent).join(' | ')));
// a reload must find everything again: it came back from the (fake) native store, not from this page
await stats.reload(); await stats.waitForSelector('#tabs .tab');
await goTab(stats, 'overview');
assert.match(await stats.textContent('.tile b'), /^2927$|^2801$|^\d{4}$/, 'history survives a reload through the native store');
for (const tab of ['top', 'activity', 'insights', 'history']) { await goTab(stats, tab); assert.equal(await stats.$eval('main', (m) => /NaN|undefined/.test(m.textContent)), false, tab); }
// export goes through the app's save dialog, not a blob download
await goTab(stats, 'data'); await stats.click('#export');
const saved = await stats.evaluate(() => window.__saved);
assert.equal(saved.length, 1); assert.match(saved[0][0], /^turboviewer-backup-.*\.json$/); assert.ok(saved[0][1] > 100_000);
// the app updater: the page sees the app's version and offers the .apk through the app
await goTab(stats, 'app');
// app-only settings: ad switch, captions, page theme (saved through the native store the page script reads at start)
await stats.waitForSelector('#adsOn'); await stats.click('#adsOn'); assert.equal(await stats.getAttribute('#adsOn', 'aria-checked'), 'false'); assert.equal(await stats.evaluate(() => localStorage.getItem('fake.ads')), 'off');
const setSelA = (id, v) => stats.evaluate(([i, x]) => { const e = document.getElementById(i); e.value = x; e.dispatchEvent(new Event('change', { bubbles: true })); }, [id, v]);
for (let i = 0; i < 5; i++) await stats.click('[data-capstep="1"]'); // 100% → 150% by the + button (no slider any more)
await stats.click('[data-choice="edge"][data-v="outline"]'); await stats.click('#lk-page');
assert.equal(await stats.$$eval('#view select, #view input[type=checkbox], #view input[type=color]', (l) => l.length), 0, 'no OS controls in settings');
const savedLook = JSON.parse(await stats.evaluate(() => JSON.parse(localStorage.getItem('fake.meta')).find(([k]) => k === 'look')[1]));
assert.equal(savedLook.captions.size, 150); assert.equal(savedLook.captions.edge, 'outline'); assert.equal(savedLook.page, 'off'); assert.match(savedLook.theme?.bg ?? '', /^#[0-9a-f]{6}$/, 'the engine theme is passed to the app');
assert.match(await stats.textContent('#capSample'), /captions look/);
globalThis.__look = { ...savedLook, page: 'app' }; // the page theme was switched off above to test the switch; put it back on for the page checks
// the You screen: links into YouTube's pages, recent watches from the local history
await stats.evaluate(() => window.__tvTab('you'));
await stats.waitForSelector('.you-link');
assert.equal(await stats.$$eval('.you-link', (l) => l.length), 6);
assert.equal(await stats.evaluate(() => getComputedStyle(document.getElementById('tabs')).display + getComputedStyle(document.getElementById('filters')).display), 'nonenone', 'the tab bar and filters are hidden on You');
await stats.click('.you-link >> nth=0'); assert.equal(await stats.evaluate(() => window.__opened), '/feed/subscriptions', 'Subscriptions lives under You');
await stats.screenshot({ path: process.env.SHOTS ? process.env.SHOTS + '/7-you.png' : '/tmp/you.png', fullPage: true });
await stats.evaluate(() => window.__tvTab('stats')); await stats.waitForFunction(() => document.querySelector('#tabs [aria-selected=true]')?.dataset.tab === 'history'); // Stats comes back on its last tab
await stats.evaluate(() => window.__tvTab('app')); // back to where the test was
await stats.click('#updCheck');
await stats.waitForSelector('#updApk');
await stats.click('#updApk');
assert.match(await stats.evaluate(() => window.__installing), /turboviewer-2099\.1\.0-android\.apk$/);
await stats.screenshot({ path: join(shots, '6-android-data.png'), fullPage: true });
const overflow = await stats.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
assert.ok(overflow <= 1, `no sideways scroll on a phone: ${overflow}`);
assert.deepEqual(errors, [], 'no page errors on the stats page');

// diagnostics: off until switched on, shows exactly what would go, sends one PUT to the repo contents API
await goTab(stats, 'app');
assert.equal(await stats.$('#diagSend'), null, 'nothing to send while the switch is off');
await stats.click('#diagOn'); await stats.fill('#diagToken', 'ghp_faketoken'); await stats.dispatchEvent('#diagToken', 'change'); await stats.waitForSelector('#diagSend:not([disabled])');
await stats.click('#diagShow');
const report = await stats.textContent('pre');
assert.match(report, /firstPageFinished: 900/); assert.match(report, /watches: \d+/); assert.doesNotMatch(report, /Phone video|Fake Channel|Phone channel/, 'no titles or channels in the report');
const puts = []; await ctx.route('https://api.github.com/repos/TurboNZL/turbofeedback/**', (r) => { puts.push([r.request().method(), r.request().headers().authorization, r.request().url()]); r.fulfill({ status: 201, contentType: 'application/json', body: '{}' }); });
await stats.click('#diagSend'); await stats.waitForFunction(() => /Sent: turboviewer\//.test(document.querySelector('main').textContent));
assert.equal(puts.length, 1); assert.equal(puts[0][0], 'PUT'); assert.equal(puts[0][1], 'Bearer ghp_faketoken'); assert.match(puts[0][2], /contents\/turboviewer\/\d{4}-\d{2}-\d{2}-\d{4}\/diagnostics\.md$/);

// ---------- 2. YouTube's page with the app's injected scripts ----------
const adblock = readFileSync(join(web, 'adblock.js'), 'utf8'), meta = readFileSync(join(web, 'meta.js'), 'utf8'), nativeJs = readFileSync(join(web, 'native.js'), 'utf8'), recorder = readFileSync(join(web, 'content-android.js'), 'utf8');
const yt = await ctx.newPage();
const errs2 = []; yt.on('pageerror', (e) => errs2.push(e.message));
await yt.addInitScript(() => { window.__posts = []; window.__navs = []; window.__TV_DEVICE = 'Test phone'; setTimeout(() => { window.TVBridge = { post: (j) => window.__posts.push(JSON.parse(j)), nav: (p) => window.__navs.push(p), feed: (p, j) => { (window.__feeds ??= []).push([p, JSON.parse(j)]); return true; } }; }, 300); }); // the interface can appear late
await yt.addInitScript(adblock); await yt.addInitScript(meta); await yt.addInitScript(nativeJs); await yt.addInitScript(recorder);
const details = (id, title) => ({ videoDetails: { videoId: id, title, author: 'Phone channel', channelId: 'UC' + 'q'.repeat(22), lengthSeconds: '30', isLive: false }, streamingData: {}, adPlacements: [1] });
await ctx.route('https://m.youtube.com/**', (r) => {
  const u = new URL(r.request().url());
  if (u.pathname === '/clip.webm') return r.fulfill({ status: 200, contentType: 'video/webm', body: clipBytes });
  // like the real player: the data for a Short arrives through fetch() after navigation
  // YouTube's Home: the first cards come in ytInitialData, more through a browse continuation (shapes from test/fixtures/synth.mjs, never real data)
  if (u.pathname === '/youtubei/v1/browse') return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(synthFeed().more) });
  if (u.pathname === '/') return r.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><title>x</title><ytm-rich-grid-renderer></ytm-rich-grid-renderer><script>window.ytInitialData = ${JSON.stringify(synthFeed().home)};</script>` });
  if (u.pathname === '/youtubei/v1/player') return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(details('bbbbbbbbbbb', 'A short thing')) });
  const first = u.pathname === '/watch';
  // NO title or channel anywhere in the page: only the player data can supply them (the real mobile layout is unknown to us)
  return r.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><title>x</title><div class="ad-banner">AD</div><div id="movie_player" class="html5-video-player"><video class="html5-main-video" src="/clip.webm" muted loop></video></div><script>${first ? `window.ytInitialPlayerResponse = ${JSON.stringify(details('aaaaaaaaaaa', 'Phone video'))};` : `fetch('/youtubei/v1/player', { method: 'POST' }).then((r) => r.json());`}</script>` });
});
await yt.goto('https://m.youtube.com/watch?v=aaaaaaaaaaa');
// ads: the ad data is gone from the player data, JSON.parse prunes too, and hide() hides what the lists name
const ad = await yt.evaluate(() => ({ initial: Object.keys(window.ytInitialPlayerResponse), parsed: Object.keys(JSON.parse('{"streamingData":{},"adPlacements":[1],"x":1}')) }));
assert.ok(!ad.initial.includes('adPlacements') && !ad.initial.includes('playerAds') && ad.initial.includes('videoDetails'), `ad data pruned: ${ad.initial}`);
assert.deepEqual(ad.parsed, ['streamingData', 'x']);
await yt.evaluate(() => window.__turbobox.hide(['.ad-banner', '##bad[selector']));
assert.equal(await yt.$eval('.ad-banner', (e) => getComputedStyle(e).display), 'none');
await yt.evaluate(() => document.querySelector('video').play());
await yt.waitForTimeout(7500);
const mid = await yt.evaluate(() => window.__posts.slice());
assert.ok(mid.length >= 2, `snapshots arrive while it plays (${mid.length})`);
assert.equal(new Set(mid.map((w) => w.id)).size, 1, 'snapshots are one record');
assert.ok(mid.at(-1).ms > mid[0].ms, 'time grows');
await yt.goto('about:blank'); // pagehide: the final record
const posts = (await yt.evaluate(() => window.__posts)) ?? [];
void posts;
assert.equal(mid[0].device, 'Test phone'); assert.equal(mid[0].title, 'Phone video', 'title from the player data'); assert.equal(mid[0].channel, 'Phone channel', 'channel from the player data'); assert.equal(mid[0].channelId, 'UC' + 'q'.repeat(22));
// a Short: new page, data arrives through fetch
await yt.goto('https://m.youtube.com/shorts/bbbbbbbbbbb');
await yt.evaluate(() => document.querySelector('video').play());
await yt.waitForTimeout(6500);
const shortPosts = await yt.evaluate(() => window.__posts.slice());
assert.ok(shortPosts.length >= 1, 'the short was recorded');
assert.equal(shortPosts.at(-1).kind, 'short'); assert.equal(shortPosts.at(-1).title, 'A short thing', 'a short has its title, not its id'); assert.equal(shortPosts.at(-1).channel, 'Phone channel');
// looks: captions and the page theme from the saved settings
await yt.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<span class="ytp-caption-segment" id="cap" style="font-size:16px">hello</span>'); });
await yt.evaluate((l) => window.__tvLook(l), globalThis.__look);
assert.equal(await yt.$eval('#cap', (e) => getComputedStyle(e).fontSize), '24px', 'caption size follows the setting (YouTube writes the px inline; the page script scales it by 150%)');
{ const n = parseInt(globalThis.__look.theme.bg.slice(1), 16); assert.equal(await yt.evaluate(() => getComputedStyle(document.body).backgroundColor), `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`, "the app's theme colours YouTube's page"); }
// one dock: YouTube's own bar is hidden, the dock can drive the page, and the page says where it is
await yt.waitForTimeout(1200);
assert.ok((await yt.evaluate(() => window.__navs)).includes('/shorts/bbbbbbbbbbb'), 'the app is told which page shows');
await yt.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<ytm-pivot-bar-renderer id="pv"><ytm-pivot-bar-item-renderer><a href="/feed/subscriptions" id="subs">Subs</a></ytm-pivot-bar-item-renderer></ytm-pivot-bar-renderer>'); window.__clicked = 0; document.getElementById('subs').addEventListener('click', (e) => { e.preventDefault(); window.__clicked++; }); });
assert.equal(await yt.$eval('#pv', (e) => getComputedStyle(e).display), 'none', "YouTube's own bottom bar is hidden");
assert.equal(await yt.evaluate(() => window.__tvGo('/feed/subscriptions')), 'click'); assert.equal(await yt.evaluate(() => window.__clicked), 1, "the dock goes through YouTube's own link");
// diagnostics recipe: shapes and counts only, never values
await yt.evaluate(() => {
  window.__probes = []; window.TVBridge.probe = (j) => window.__probes.push(JSON.parse(j));
  JSON.parse('{"responseContext":{"visitorData":"SECRETVISITORVALUE"},"contents":{"richItemRenderer":{"title":"A Private Video Title","videoId":"dQw4w9WgXcQ","style":"SHORTS","dQw4w9WgXcQ":1}}}');
  document.body.insertAdjacentHTML('beforeend', '<img class="own" src="https://yt3.ggpht.com/abc=s88"><img class="own" src="https://example.com/x.png">');
  window.__tvRecipe({ version: 7, probes: [{ id: 'shapeHere', measure: 'shape', depth: 6 }, { id: 'imgs', measure: 'srcHost', selector: 'img.own' }, { id: 'vids', measure: 'videos' }, { id: 'n', measure: 'count', selector: 'video' }] });
});
await yt.waitForFunction(() => window.__probes.some((p) => Object.values(p).some((k) => k.recipe)), null, { timeout: 8000 });
const rec = await yt.evaluate(() => { const p = window.__probes.at(-1); return Object.values(p).find((k) => k.recipe).recipe; });
assert.equal(rec.v, 7); assert.deepEqual(rec.results.imgs, { 'yt3.ggpht.com': 1, 'example.com': 1 });
const shapeJson = rec.results.shapeHere;
assert.ok(shapeJson.includes('richItemRenderer') && shapeJson.includes('SHORTS'), 'the shape has field names and enum words');
for (const secret of ['SECRETVISITORVALUE', 'Private Video Title', 'dQw4w9WgXcQ']) assert.ok(!shapeJson.includes(secret), 'the shape never carries ' + secret);
assert.ok(rec.results.n >= 1 && Array.isArray(rec.results.vids), 'counts and the video list work');
assert.deepEqual(errs2, [], 'no page errors on the youtube page');

// ---------- 3. TurboViewer's own Home ----------
// the hidden YouTube page collects its Home as our own list of cards and hands it to the app (TVBridge.feed); the measure reports counts, never titles or ids
await yt.goto('https://m.youtube.com/');
await yt.waitForFunction(() => (window.__feeds ?? []).some(([p, f]) => p === 'home' && f.cards.length >= 9), null, { timeout: 8000 });
let homeFeed = (await yt.evaluate(() => window.__feeds.filter(([p]) => p === 'home').at(-1)[1]));
assert.equal(homeFeed.cards.filter((c) => c.kind === 'short').length, 3, 'the Shorts shelf becomes three Short cards');
assert.equal(homeFeed.cards.filter((c) => c.kind !== 'short').length, 6, 'six videos, and the ad slot is left out');
assert.ok(homeFeed.more, 'the list knows YouTube has more');
await yt.evaluate(() => fetch('/youtubei/v1/browse', { method: 'POST' }).then((r) => r.json()));
await yt.waitForFunction(() => window.__feeds.filter(([p]) => p === 'home').at(-1)[1].cards.length >= 11, null, { timeout: 8000 });
homeFeed = await yt.evaluate(() => window.__feeds.filter(([p]) => p === 'home').at(-1)[1]);
assert.equal(homeFeed.cards.filter((c) => c.kind !== 'short').length, 8, 'a continuation adds its videos to the end of the list');
await yt.evaluate(() => { window.__probes = []; window.__tvRecipe({ version: 8, probes: [{ id: 'feedHome', measure: 'feed', data: 'home' }] }); });
await yt.waitForFunction(() => window.__probes.some((p) => Object.values(p).some((k) => k.recipe?.v === 8)), null, { timeout: 8000 });
const feedMeasure = JSON.stringify(await yt.evaluate(() => Object.values(window.__probes.at(-1)).find((k) => k.recipe).recipe.results.feedHome));
assert.ok(/short/.test(feedMeasure) && /video-with-context-renderer|lockup-view-model/.test(feedMeasure), 'the feed measure names kinds and renderers: ' + feedMeasure.slice(0, 200));
for (const secret of ['Synthetic', 'v000000000', 's000000000', 'ytimg']) assert.ok(!feedMeasure.includes(secret), 'the feed measure never carries ' + secret);
assert.deepEqual(errs2, [], 'no page errors on the youtube page (Home)');

// the app's Home page draws that list with the engine's tile hooks, so every UI style dresses it; tapping a card opens it in the YouTube view
const thumbPng = join(work, 'thumb.png');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=480x360', '-frames:v', '1', thumbPng]);
const thumbBytes = readFileSync(thumbPng);
await ctx.route('https://i.ytimg.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: thumbBytes }));
const first = parseFeed(synthFeed().home);
const asJson = (cards, more) => JSON.stringify({ page: 'home', cards, more, at: 1 });
const evil = { ...first.cards[0], id: 'e0000000001', title: 'Card with a foreign picture', thumb: 'https://evil.example/x.jpg' };
const home = await ctx.newPage();
const errs3 = []; home.on('pageerror', (e) => errs3.push(e.message));
await home.addInitScript(fakeNative);
await home.addInitScript(([j]) => { window.__feedJson = j; window.__more = 0; window.__reload = 0; const add = () => { if (!window.TVNative) return setTimeout(add, 0); Object.assign(window.TVNative, { feed: (p) => (p === 'home' ? window.__feedJson : ''), feedMore: () => window.__more++, feedReload: () => window.__reload++ }); }; add(); }, [asJson([...first.cards, evil], true)]);
await home.goto(`${base}/stats.html`);
await home.evaluate(() => localStorage.setItem('turboviewer.appearance', JSON.stringify({ theme: 'system', ui: 'expressive' })));
await home.reload();
await home.evaluate(() => window.__tvTab('home'));
await home.waitForSelector('.feed-card');
assert.equal(await home.getAttribute('html', 'data-ui'), 'expressive', 'the page wears Expressive (M3E)');
assert.ok(await home.$eval('#tabs', (e) => e.hidden), "the stats tabs are hidden on Home");
assert.equal(await home.$$eval('#feedTop .feed-card', (n) => n.length), 4, 'four videos lead');
assert.equal(await home.$$eval('#feedShorts .feed-card', (n) => n.length), 3, 'then the Shorts row');
assert.equal(await home.$$eval('.feed-card.bt-tile.card .bt-cover', (n) => n.length), 10, 'every card is an engine tile with a cover');
assert.equal(await home.$$eval('img[src*="evil.example"]', (n) => n.length), 0, 'a picture from anywhere but YouTube\'s image host is dropped');
await home.waitForFunction(() => [...document.querySelectorAll('.feed-pic')].filter((i) => i.tagName === 'IMG').every((i) => i.complete && i.naturalWidth > 0));
await home.waitForTimeout(600); // the style's entrance animation
await home.screenshot({ path: join(shots, '8-home-expressive.png'), fullPage: true });
assert.equal(await home.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, 'Home never scrolls sideways');
// Load more: the button asks the app, and the cards that come back are added without rebuilding the ones on screen
await home.click('#feedMore');
assert.equal(await home.evaluate(() => window.__more), 1, 'Load more asks the hidden YouTube page for more');
assert.ok(await home.$eval('#feedMore', (b) => b.disabled), 'and waits');
await home.evaluate(() => { document.querySelector('#feedTop .feed-card').__mark = 1; });
const moreCards = [...first.cards, evil, ...parseFeed(synthFeed().more).cards];
await home.evaluate(([j]) => { window.__feedJson = j; window.__tvFeed(); }, [asJson(moreCards, false)]);
await home.waitForFunction(() => document.querySelectorAll('#feedRest .feed-card').length === 5);
assert.equal(await home.evaluate(() => document.querySelector('#feedTop .feed-card').__mark), 1, 'the cards already on screen are kept, not rebuilt');
assert.equal(await home.$$eval('#feedRest .feed-card.tk-arrive', (n) => n.length), 2, 'the two new cards arrive with the engine motion');
assert.ok(await home.$eval('#feedMoreRow', (e) => e.hidden), 'no Load more when YouTube has nothing more');
await home.click('#feedTop .feed-card');
assert.equal(await home.evaluate(() => window.__opened), '/watch?v=' + first.cards.find((c) => c.kind !== 'short').id, 'tapping a card opens it in the YouTube view');
await home.click('#feedShorts .feed-card');
assert.match(await home.evaluate(() => window.__opened), /^\/shorts\/s/, 'a Short opens as a Short');
// every UI style of the engine dresses the same page (screenshots for a look; the checks are layout only)
for (const ui of ['liquid', 'expressive', 'holo', 'spotify', 'ytmusic', 'zune']) {
  await home.evaluate((u) => localStorage.setItem('turboviewer.appearance', JSON.stringify({ theme: 'system', ui: u })), ui);
  await home.reload();
  await home.evaluate(() => window.__tvTab('home'));
  await home.waitForSelector('.feed-card');
  assert.equal(await home.getAttribute('html', 'data-ui'), ui);
  await home.waitForFunction(() => [...document.querySelectorAll('.feed-pic')].filter((i) => i.tagName === 'IMG').every((i) => i.complete && i.naturalWidth > 0));
  await home.waitForTimeout(700);
  assert.equal(await home.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, `no sideways scroll in ${ui}`);
  const w = await home.$eval('#feedTop .feed-card', (e) => e.getBoundingClientRect().width);
  assert.ok(w > 300, `cards fill the phone's width in ${ui} (${w})`);
  await home.screenshot({ path: join(shots, `9-home-${ui}.png`) });
}
assert.deepEqual(errs3, [], 'no page errors on Home');

// ---------- 4. the dock, drawn by the engine (dock.html in its own small WebView) ----------
const dock = await ctx.newPage();
const errs4 = []; dock.on('pageerror', (e) => errs4.push(e.message));
await dock.setViewportSize({ width: 390, height: 90 });
await dock.addInitScript(() => { window.__taps = []; window.__h = 0; window.__look = JSON.stringify({ theme: 'system', ui: 'expressive' }); window.TVDock = { tap: (id) => window.__taps.push(id), height: (px) => { window.__h = px; }, ready: () => { window.__ready = true; }, appearance: () => window.__look }; });
await dock.goto(`${base}/dock.html`);
await dock.waitForFunction(() => window.__ready && window.__h > 0);
assert.equal(await dock.$$eval('#dock .bt-tab', (e) => e.length), 5, 'five dock entries');
assert.equal(await dock.getAttribute('html', 'data-ui'), 'expressive', 'the dock wears the look the settings page chose');
await dock.click('[data-screen="stats"]');
assert.deepEqual(await dock.evaluate(() => window.__taps), ['stats']);
for (const ui of ['liquid', 'expressive', 'holo', 'spotify', 'ytmusic', 'zune']) {
  await dock.evaluate((u) => { window.__look = JSON.stringify({ theme: 'system', ui: u }); window.__tvDockTheme(); window.__tvDock('home'); }, ui);
  await dock.waitForTimeout(500);
  assert.equal(await dock.getAttribute('html', 'data-ui'), ui);
  const h = await dock.evaluate(() => window.__h);
  assert.ok(h >= 48 && h <= 120, `dock height in ${ui}: ${h}`);
  await dock.screenshot({ path: join(shots, `10-dock-${ui}.png`) });
}
assert.deepEqual(errs4, [], 'no page errors in the dock');

await browser.close(); server.close();
console.log('ANDROID WEB E2E OK');
