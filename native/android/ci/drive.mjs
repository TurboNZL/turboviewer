// Uses the native app on a running emulator the way a person would, nobody signed in: APP=turbonzl.turboviewer.android OLD=<the web app's apk> node native/android/ci/drive.mjs <apk> <folder>
import { APP, adb, apk, ask, clip, finish, list, ready, sh, shot, sleep, state, tap, texts } from '../../../android/ci/phone.mjs';
const said = (name) => console.log(`  [${name}] says:`, texts().map((x) => x.t).filter(Boolean).join(' | ').slice(0, 900));
// what the first try-out got wrong; each prints CHECK ok or CHECK WRONG
const check = (name, ok, more = '') => { console.log(ok ? 'CHECK ok   ' : 'CHECK WRONG', name, more); if (!ok) shot('wrong-' + name.replace(/\W+/g, '-').slice(0, 40)); };
const page = async (part) => (await list()).find((v) => v.url.includes('youtube.com' + part));
const short = async () => /shorts\/([\w-]+)/.exec((await page('/shorts'))?.url || '')?.[1] || '';
const playing = async (part) => { const v = await page(part); return v ? await ask(v, `[...document.querySelectorAll('video')].filter(x=>!x.paused).length`) : 'no view'; };
/** A finger that stays down: every point is a step, `stop` is where it waits for a picture. */
const finger = async (points, stop, name) => { const [x0, y0] = points[0]; sh(`input motionevent DOWN ${x0} ${y0}`); for (const [i, [x, y]] of points.slice(1).entries()) { sh(`input motionevent MOVE ${x} ${y}`); if (i + 1 === stop) { await sleep(400); shot(name); } } const [x, y] = points.at(-1); sh(`input motionevent UP ${x} ${y}`); };
/** The thin line at the bottom of a Short: it grows under the finger, and the Short goes where it is let go. */
const line = async () => { const was = await short(), b = texts().filter((x) => x.t === 'Seek').at(-1)?.b; const sought = () => sh('logcat -d -s TurboViewer').split('shorts: seek').length; const n = sought(); let early = 0;
  if (b) { const y = b[3] - 12; sh(`input motionevent DOWN 300 ${y}`); for (const x of [360, 480, 600]) { sh(`input motionevent MOVE ${x} ${y}`); await sleep(500); shot('shorts-seek-' + x); } early = sought(); sh(`input motionevent MOVE 760 ${y}`); sh(`input motionevent UP 760 ${y}`); await sleep(1500); shot('shorts-seek-done'); }
  check('the line at the bottom seeks, once let go', !!b && early === n && sought() === n + 1 && await short() === was, `${b} ${n} ${early} ${sought()}`); };
/** Waits until the screen says it: the emulator is slow, and not always equally so. */
const seen = async (is, ms = 12_000) => { const end = Date.now() + ms; do { if (texts().some((x) => is instanceof RegExp ? is.test(x.t) : x.t === is)) return true; await sleep(300); } while (Date.now() < end); return false; };
/** To the top of a page. */
const top = async () => { for (let i = 0; i < 3; i++) { sh('input swipe 540 600 540 2000 250'); await sleep(500); } await sleep(700); };
const wide = () => { const b = adb('exec-out', 'screencap', '-p'); return b.readUInt32BE(16) > b.readUInt32BE(20); };
const tilt = async (side) => { adb('emu', 'sensor', 'set', 'acceleration', side ? '9.81:0:0' : '0:9.81:0'); await sleep(4000); };
await ready();
let brought = 0;
if (process.env.OLD && !process.env.ONLY) {
  adb('install', process.env.OLD); sh(`am start -n ${APP}/app.turboviewer.MainActivity`); await sleep(25_000); shot('web-app');
  const { synth } = await import('../../../test/fixtures/synth.mjs'); const all = synth({ now: Date.now() }).exact; let v;
  for (const x of await list()) if (await ask(x, 'typeof TVNative') === 'object') v = x;
  if (v) { for (let i = 0; i < all.length; i += 200) await ask(v, `TVNative.putWatches(${JSON.stringify(JSON.stringify(all.slice(i, i + 200)))})`); await ask(v, `TVNative.setMeta('appearance','{"theme":"blue","ui":"groove","follow":false}');TVNative.setMeta('device','"Test phone"')`); brought = all.length; await sleep(1500); }
  console.log('put into the web app:', brought); sh(`am force-stop ${APP}`);
}
adb('install', '-r', apk); sh(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`); adb('logcat', '-c'); sh('cmd uimode night yes');
const open = (link = '') => sh(`am start -n ${APP}/app.turboviewer.MainActivity ${link && `-a android.intent.action.VIEW -d "${link}"`}`);
/** ONLY=leave: a long history being sorted while the app is left, killed and opened again. */
if (process.env.ONLY === 'leave') {
  const { writeFileSync } = await import('node:fs'), many = 1500; const id = (i) => 'zz' + String(i).padStart(9, '0');
  writeFileSync('/tmp/watch-history.json', JSON.stringify(Array.from({ length: many }, (_, i) => ({ header: 'YouTube', title: `Watched Made-up title ${i}`, titleUrl: `https://www.youtube.com/watch?v=${id(i)}`, subtitles: [{ name: 'Made-up channel', url: 'https://www.youtube.com/channel/UCSMOQeBJ2RAnuFungnQOxLg' }], time: new Date(Date.now() - (i + 1) * 3_600_000).toISOString(), products: ['YouTube'] }))));
  adb('push', '/tmp/watch-history.json', '/sdcard/Download/watch-history.json'); sh('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/watch-history.json');
  const db = (q) => { try { return Number(adb('shell', `su 0 sqlite3 /data/data/${APP}/databases/turboviewer.db "${q}"`).toString().trim()); } catch (e) { return String(e.message).slice(0, 80); } };
  const sorted = () => db(`select count(*) from watches where json like '%\"\"asked\"\"%'`.replaceAll('""', '\\"')), held = () => db('select count(*) from watches');
  const process_ = () => { const pid = sh(`pidof ${APP} || true`).trim(); return pid ? `alive ${pid}${/isFrozen=true|frozen=true/.test(sh(`dumpsys activity processes ${APP}`)) ? ' frozen' : ''}` : 'gone'; };
  const watch_ = async (name, marks) => { let was = 0; const out = []; for (const s of marks) { await sleep((s - was) * 1000); was = s; out.push(`${s}s ${sorted()} ${process_()}`); } console.log('LEAVE', name, out.join(' | ')); return sorted(); };
  const says = async (name) => { await tap('Settings', 0.9, 0.94); await sleep(1500); await tap('Data', 0.6, 0.15); await sleep(1500); for (let i = 0; i < 4 && !texts().some((x) => x.t === 'Get channel pictures'); i++) { sh('input swipe 540 1700 540 900 300'); await sleep(900); } sh('input swipe 540 1500 540 1100 300'); await sleep(900); shot('leave-' + name); const t = texts().map((x) => x.t).filter((x) => / left|sorted|pause|reached|Go on/.test(x)); console.log('LEAVE', name, 'says', t.join(' | ')); return t.join(' '); };
  open(); await sleep(15_000); await tap('Settings', 0.9, 0.94); await sleep(2000); await tap('Data', 0.6, 0.15); await sleep(1500); // Android lists a new file when it feels like it: asked again until it is there
  for (let i = 0; i < 6; i++) { await tap('Choose a file', 0.25, 0.32); if (await seen('watch-history.json', 6000)) break; sh('input keyevent KEYCODE_BACK'); await sleep(1500); sh('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/watch-history.json'); await sleep(4000); }
  await tap('watch-history.json', 0.5, 0.4); await sleep(6000);
  const all = held(); console.log('LEAVE brought in', all); await watch_('open', [1, 20]); await says('first'); const before = sorted();
  sh('input keyevent KEYCODE_HOME'); const away = await watch_('left with Home', [2, 10, 30, 60, 120]); open(); const back = await watch_('opened again', [2, 5, 10, 20, 40]); await says('again'); check('sorting goes on after coming back', back > away, `${before} ${away} ${back}`);
  sh('input keyevent KEYCODE_HOME'); await sleep(3000); sh(`am kill ${APP}`); await sleep(2000); const k = sorted(); console.log('LEAVE killed by the system', k, process_()); open(); const k2 = await watch_('after the kill', [10, 20, 40]); check('and after Android closed it', k >= back && k2 > k, `${k} ${k2}`); await says('killed');
  sh(`am force-stop ${APP}`); await sleep(2000); const f = sorted(); open(); const f2 = await watch_('after a full stop', [10, 20, 40]); check('and after it was closed for good', f >= k2 && f2 > f, `${f} ${f2}`); check('no watch is lost', all > 0 && held() === all, `${held()} of ${all}`); await says('stopped');
  console.log(sh('logcat -d -s TurboViewer').split('\n').filter((l) => /sorting:/.test(l)).map((l) => 'LEAVE log ' + l.slice(6, 18) + l.split('TurboViewer')[1]).join('\n'));
  finish(); process.exit();
}
/** One video after another: the address changes at once, the player keeps the last one for a while. The pictures show whether the last one is still seen then. */
const after = async () => { open('https://www.youtube.com/watch?v=aqz-KE-bpKQ'); await sleep(9000); await clip('/watch', '#movie_player', 640, 360); await sleep(1500); shot('next-before'); open('https://www.youtube.com/watch?v=WhWc3b3KhnY');
  for (let i = 0; i < 8; i++) { await sleep(350); shot(`next-${i}`); const v = await page('/watch'); console.log('NEXT', i, v ? await ask(v, "location.search+' '+(document.querySelector('#movie_player video')?.currentSrc||'none').slice(0,24)") : 'no page'); } };
console.log('DNS', sh('ping -c 1 -W 2 api.github.com | head -1')); open(); if (process.env.ONLY === 'next') { await sleep(20_000); await after(); finish(); process.exit(); } if (process.env.ONLY === 'line') { await sleep(20_000); await tap('Shorts', 0.3, 0.94); await sleep(8000); await clip('/shorts', '#shorts-player', 360, 640); for (const look of ['Liquid Glass', 'Expressive', 'Groove']) { await tap('Settings', 0.9, 0.94); await sleep(2500); await tap(look, 0.5, 0.4); await sleep(1500); await tap('Shorts', 0.3, 0.94); await sleep(3000); await line(); } finish(); process.exit(); }
await sleep(6000); shot('start'); await sleep(18_000); await state('home'); said('home');
if (brought) { await tap('Settings', 0.9, 0.94); await sleep(2000); shot('taken-over'); sh('input swipe 540 1900 540 300 300'); sh('input swipe 540 1900 540 300 300'); await sleep(1500); shot('taken-over-about'); const t = texts().map((x) => x.t).join(' '); check('the web app\'s history is here', t.replace(/,/g, '').includes(`${brought} watches`), (/It holds [^.]*/.exec(t) || [])[0]);
  const look = (() => { try { return adb('shell', `su 0 sqlite3 /data/data/${APP}/databases/turboviewer.db "select v from meta where k='nativeLook'"`).toString().trim(); } catch { return 'not readable'; } })(); check('and its look', /groove/.test(look) && /blue/.test(look), look); sh('input swipe 540 500 540 2100 200'); sh('input swipe 540 500 540 2100 200'); await sleep(800); }
for (const [name, x] of [['You', 0.5], ['Stats', 0.7], ['Settings', 0.9]]) { await tap(name, x, 0.94); await sleep(2500); shot(name.toLowerCase()); said(name); }
for (const s of ['Expressive', 'Groove', 'Jam', 'Play', 'Wired', 'Liquid Glass']) { await tap(s, 0.5, 0.4); await sleep(1500); shot('style-' + s.toLowerCase().replace(' ', '-')); }
sh('input swipe 540 1800 540 500 400'); await sleep(1500); shot('settings-more'); await top();
await tap('Light', 0.5, 0.78); await sleep(2000); shot('light'); await tap('Dark', 0.44, 0.78); await sleep(1500); await top();
sh('input tap 400 337'); await sleep(1500); shot('settings-youtube'); // a hidden page of YouTube's has that name too
for (const s of ['Data', 'Devices']) { await tap(s, 0.6, 0.15); await sleep(1500); shot('settings-' + s.toLowerCase()); }
// a made-up history (test/fixtures/synth.mjs) through Android's own file picker
const { writeFileSync } = await import('node:fs'); const { synth } = await import('../../../test/fixtures/synth.mjs'); const { makeBackup } = await import('../../../src/core/backup.ts');
writeFileSync('/tmp/made-up-history.json', JSON.stringify(makeBackup(synth({ now: Date.now() }).exact, Date.now(), []))); adb('push', '/tmp/made-up-history.json', '/sdcard/Download/made-up-history.json'); sh('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/made-up-history.json');
await tap('Data', 0.6, 0.15); await sleep(1500); await tap('Choose a file', 0.25, 0.32); await sleep(5000); shot('picker'); await tap('made-up-history.json', 0.5, 0.4); await sleep(9000); shot('imported'); said('imported');
await tap('Change Recorded on this device', 0.94, 0.41); await sleep(1500); shot('file-menu'); await tap('New profile', 0.6, 0.55); await sleep(1500); shot('file-ask'); await tap('Cancel', 0.4, 0.6); await sleep(1000);
// a file like Google's, of public videos: two videos, a stream, two Shorts and one that is not there. What they were is asked by itself
writeFileSync('/tmp/watch-history.json', JSON.stringify(['aqz-KE-bpKQ', 'dQw4w9WgXcQ', 'jfKfPfyJRdk', 'JLWNwCMxe6M', 'q_OFtzg8S7M', 'aaaaaaaaaaa'].map((id, i) => ({ header: 'YouTube', title: `Watched Made-up title ${i}`, titleUrl: `https://www.youtube.com/watch?v=${id}`, subtitles: [{ name: 'Made-up channel', url: 'https://www.youtube.com/channel/UCSMOQeBJ2RAnuFungnQOxLg' }], time: new Date(Date.now() - (i + 1) * 36e5).toISOString(), products: ['YouTube'] }))));
adb('push', '/tmp/watch-history.json', '/sdcard/Download/watch-history.json'); sh('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/watch-history.json'); await sleep(2000); await tap('Choose a file', 0.25, 0.32); check('the file is in the picker', await seen('watch-history.json')); await tap('watch-history.json', 0.5, 0.4); await sleep(9000);
for (let i = 0; i < 3 && !texts().some((x) => x.t === 'Get channel pictures'); i++) { sh('input swipe 540 1700 540 900 300'); await sleep(1200); } shot('imported-asking');
{ const t = texts().map((x) => x.t), left = t.find((x) => /\d (videos? )?left/.test(x)); check('YouTube is asked what the file does not say', !!left || t.includes('Get channel pictures'), left || 'all answered'); }
await top(); await tap('Stats', 0.7, 0.94); await sleep(4000); shot('stats-overview'); said('stats'); sh('input swipe 540 1700 540 500 300'); await sleep(1500); shot('stats-overview-2');
sh('input swipe 540 500 540 1900 200'); await sleep(1200);
for (const s of ['Top', 'When', 'Insights', 'History']) { await tap(s, 0.5, 0.15); await sleep(2500); shot('stats-' + s.toLowerCase()); }
await tap('Filter', 0.92, 0.08); await sleep(2000); shot('stats-filter'); console.log('KINDS', texts().map((x) => x.t).filter((x) => ['Videos', 'Shorts', 'Live', 'Not checked yet', 'No longer there'].includes(x)).join(', ')); await tap('Videos', 0.4, 0.3); await sleep(1500); shot('stats-filter-videos'); sh('input keyevent KEYCODE_BACK'); await sleep(1500);
await tap('Top', 0.4, 0.15); await sleep(2000); sh('input tap 540 900'); await sleep(2500); shot('channel-own'); sh('input keyevent KEYCODE_BACK'); await sleep(1200);
await tap('You', 0.5, 0.94); await sleep(2500); shot('you-filled'); 
{ const was = texts().map((x) => x.t); check('no Twitch on You', !was.includes('Twitch') && !was.includes('Who is live now'));
  const icon = (n) => sh(`am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${APP}/app.turboviewer.${n}`); icon('TwitchEntry'); await sleep(6000); shot('twitch'); said('twitch'); check('Twitch has its own dock', ['Live', 'Twitch', 'Settings'].every((x) => texts().some((t) => t.t === x)) && !texts().some((t) => t.t === 'Shorts'));
  await tap('Settings', 0.83, 0.94); await sleep(2000); shot('twitch-settings'); await tap('Twitch', 0.5, 0.94); await sleep(9000); shot('twitch-site');
  icon('YouTubeEntry'); await sleep(2500); shot('back-on-youtube'); check('and YouTube is as it was', texts().some((t) => t.t === 'Shorts')); }
await tap('Search YouTube', 0.4, 0.08); await sleep(1500); sh('input text kosmos'); sh('input keyevent KEYCODE_ENTER'); await sleep(12000); shot('search'); said('search');
await tap('Shorts', 0.3, 0.94); await sleep(80); shot('shorts-coming'); await sleep(1400); await state('shorts-1s'); { const t = texts().map((x) => x.t); check('the dock stays with the Shorts', ['Home', 'Stats', 'Settings'].every((x) => t.includes(x))); } await sleep(4000); await clip('/shorts', '#shorts-player', 360, 640); await sleep(1000); await state('shorts-clip'); said('shorts');
{ await tap('Speed and quality', 0.92, 0.07); const open = await seen('Speed: Normal'); shot('shorts-menu'); check('the Short has its menu', open); if (open) { await tap('Speed: Normal', 0.7, 0.2); const list = await seen('1.5×'); shot('shorts-menu-speed'); check('and its speeds', list); if (list) sh('input keyevent KEYCODE_BACK'); await sleep(1500); } }
const replies = async (name) => { const all = texts(), n = all.length, before = all.map((x) => x.t).join(), hit = all.find((x) => /repl(y|ies)$/i.test(x.t) && x.t !== 'Reply'); if (!hit) return console.log(name, 'no replies to open:', texts().map((x) => x.t).slice(-12).join(' | ')); await tap(hit.t, 0.3, 0.6); await sleep(5000); shot(name + '-replies'); const now = texts(); check(name + ': replies open', now.map((x) => x.t).join() !== before, `${n} -> ${now.length}`); };
check('a Short has Subscribe', await seen('Subscribe')); await tap('Comments', 0.92, 0.75); await sleep(5000); shot('shorts-comments'); await replies('shorts'); sh('input keyevent KEYCODE_BACK'); await sleep(1000);
const frames = (name) => console.log('FRAMES', name, sh(`dumpsys gfxinfo ${APP}`).split('\n').filter((l) => /Total frames|Janky frames:|(50|90)th percentile/.test(l)).map((l) => l.trim()).join(', '));
sh(`dumpsys gfxinfo ${APP} reset`); await sleep(4000); frames('a Short playing'); sh(`dumpsys gfxinfo ${APP} reset`);
{ const was = await short(); await finger([[540, 1500], [540, 1450], [540, 1300], [540, 1100], [540, 950], [540, 1100], [540, 1300], [540, 1480]], 4, 'shorts-mid'); await sleep(1500); shot('shorts-let-back'); check('a Short let go half way stays', await short() === was);
  sh('input tap 540 900 & sleep 0.08; input tap 540 900'); await sleep(60); shot('shorts-heart'); await sleep(1500); }
frames('a Short under the finger'); await line();
sh('input swipe 500 1500 500 500 120'); shot('shorts-landing'); await sleep(2500); await state('shorts-next');
{ const was = await short(); sh('input swipe 500 500 500 1500 120'); await sleep(3500); shot('shorts-prev'); const now = await short(); check('the Short before comes back', now !== was, `${was} ${now}`); sh('input swipe 500 1500 500 500 120; input swipe 500 1500 500 500 120'); await sleep(6000); const two = await short(); check('two quick swipes go two on', two !== now && two !== was, two); shot('shorts-two-on'); }
{ const was = await short(); { const v = await page('/shorts'); if (v) await ask(v, 'clearInterval(window.__clip)'); } // the made-up clip restarts itself
  sh('input keyevent KEYCODE_BACK'); await sleep(2000); await tap('Settings', 0.9, 0.94); await sleep(2500); shot('shorts-left'); check('Shorts silent behind Settings', await playing('/shorts') === 0, await playing('/shorts'));
  await tap('Appearance', 0.15, 0.14); await sleep(2000); for (const s of ['Groove', 'Liquid Glass']) { await tap(s, 0.5, 0.4); await sleep(2500); shot('shorts-left-' + s.slice(0, 6).toLowerCase()); } check('a new look starts no Short', await playing('/shorts') === 0, await playing('/shorts'));
  await tap('Shorts', 0.3, 0.94); await sleep(3000); shot('shorts-returned'); const now = await short(); check('the same Short after coming back', !!was && was === now, `${was} ${now}`); }
sh('input keyevent KEYCODE_HOME'); await sleep(3000); shot('shorts-pip'); await sleep(4000); shot('shorts-pip-later'); open(); await sleep(2500); shot('shorts-back');
sh('input keyevent KEYCODE_BACK'); await sleep(2000); shot('home-again');
open('https://www.youtube.com/watch?v=aqz-KE-bpKQ'); for (let i = 0; i < 5; i++) { await sleep(300); shot(`watch-opening-${i}`); }
await sleep(6000); await clip('/watch', '#movie_player', 640, 360); await sleep(1000); await state('watch'); said('watch');
{ const v = await page('/watch'); const wide = v && await ask(v, 'innerWidth+" of "+screen.width'); check('the video page is as wide as the phone', !!wide && wide.split(' of ')[0] === wide.split(' of ')[1], wide); }
{ const v = await page('/watch'); if (v) await ask(v, `(()=>{for(const u of ['/RotateCookiesPage','/robots.txt','about:blank']){const f=document.createElement('iframe');f.src=u;f.style.display='none';document.body.append(f)}return 1})()`);
  await sleep(4000); shot('watch-after-frames'); const on = sh('dumpsys activity activities').split('\n').find((l) => /topResumedActivity/.test(l)) || ''; check('YouTube frames leave the video open', !!(await page('/watch')) && on.includes(APP) && texts().some((x) => x.t.startsWith('Comments')), on.trim()); }
sh('input tap 540 420'); await sleep(700); shot('watch-controls'); console.log('PRELOAD', sh('logcat -d -s TurboViewer').split('\n').filter((l) => /shorts-(preload|ready)/.test(l)).map((l) => l.slice(-60)).join(' | '));
check('the dock stays with a video', ['Home', 'Stats', 'Settings'].every((x) => texts().some((t) => t.t === x)));
await sleep(3500); const menuOpen = () => texts().some((x) => /^Speed: /.test(x.t));
sh('input tap 540 420; sleep 0.4; input tap 989 204'); await sleep(1500); if (!menuOpen()) { sh('input tap 989 204'); await sleep(1500); } shot('watch-menu'); { const open = menuOpen(); check('the video has its menu', open); if (open) sh('input keyevent KEYCODE_BACK'); await sleep(800); check('and it closes alone', texts().some((x) => x.t.startsWith('Comments'))); } sh('input tap 950 420 & sleep 0.08; input tap 950 420'); await sleep(60); shot('watch-hop');
// YouTube tells GitHub's computers nothing about a video it will not play: its answer, as it is elsewhere, put where the page reads answers
{ const v = await page('/watch'); if (v) await ask(v, `JSON.parse(${JSON.stringify(JSON.stringify({ videoDetails: { videoId: 'aqz-KE-bpKQ', title: 'Big Buck Bunny', author: 'Blender', channelId: 'UCSMOQeBJ2RAnuFungnQOxLg', lengthSeconds: '635', viewCount: '1000000', shortDescription: 'A made-up answer', isLiveContent: false } }))}) && 1`); await sleep(2500); shot('watch-known'); }
check('the video page has Subscribe', texts().some((x) => x.t === 'Subscribe')); await tap('Subscribe', 0.85, 0.42); { const told = await seen('Sign in to YouTube to subscribe', 6000); shot('watch-subscribe'); if (told) check('and says to sign in', true); else console.log('NOT SEEN the words about signing in; look at watch-subscribe'); } await sleep(3500);
await tap('Comments', 0.4, 0.5); await sleep(5000); shot('watch-comments'); await replies('watch');
{ const at = (t) => texts().find((x) => x.t === t)?.b, close = at('Close'), dock = at('Stats'); const last = Math.max(...texts().filter((x) => x.b && /^(Reply|\d+ repl(y|ies))$/.test(x.t)).map((x) => x.b[1])); check('the comments stand between the video and the dock', !!close && close[1] > 700 && last <= dock[1], `${close} ${last} ${dock}`);
  sh('input tap 540 420'); await sleep(500); shot('watch-comments-controls'); sh('input tap 989 204'); await sleep(1500); { const open = menuOpen(); check('and the video keeps its buttons', open); if (open) sh('input keyevent KEYCODE_BACK'); } await sleep(3500);
  if (close) { const y = close[1] + 40; await finger([[400, y], [400, y - 60], [400, y - 200], [400, y - 350], [400, y - 500], [400, 200]], 99, ''); await sleep(1500); shot('watch-comments-page'); const up = at('Close'); check('pulled up they are a page', !!up && up[1] < 400, `${up}`); if (up) sh(`input swipe 400 ${up[1] + 40} 400 1200 200`); await sleep(1500); shot('watch-comments-again'); } }
sh('input keyevent KEYCODE_BACK'); await sleep(1500); check('Back puts the comments away', !texts().some((x) => x.t === 'Close') && texts().some((x) => x.t.startsWith('Comments')));
check('the video page is open before it is folded', texts().some((x) => x.t.startsWith('Comments')) && !texts().some((x) => x.t === 'Open the video'));
await finger([[540, 400], [540, 440], [540, 600], [540, 800], [540, 1000], [540, 1150], [540, 1000], [540, 700], [540, 440]], 5, 'fold-mid'); await sleep(1200); shot('fold-let-back'); check('a video let go half way back stays', texts().some((x) => x.t.startsWith('Comments') && x.b[2] > x.b[0]));
await finger([[540, 400], [540, 440], [540, 700], [540, 1000], [540, 1400], [540, 1700]], 5, 'fold-far'); await sleep(1200); shot('fold-done'); check('and one let go further goes to its corner', texts().some((x) => x.t === 'Open the video')); await tap('Open the video', 0.75, 0.8); await sleep(40); shot('unfolding'); await sleep(1500); shot('unfolded');
sh('input swipe 540 250 540 1300 250'); await sleep(1500); await state('corner'); await tap('Stats', 0.7, 0.94); await sleep(1500); shot('corner-stats');
{ const where = () => texts().find((x) => x.t === 'Open the video')?.b || [];
  const was = where(), move = (x, y) => { const b = where(); sh(`input swipe ${(b[0] + b[2]) >> 1} ${(b[1] + b[3]) >> 1} ${x} ${y} 900`); };
  move(200, 500); await sleep(1200); shot('corner-moved'); await tap('You', 0.5, 0.94); await sleep(1500); shot('corner-top-you'); await tap('Stats', 0.7, 0.94); await sleep(1200); const now = where(); check('the little player goes to another corner', now[0] < was[0] && now[1] < was[1], `${was} -> ${now}`);
  // the stand-in clip can be found stopped (YouTube puts its own refusal back into the player), and then there is nothing to carry on: start it first
  if (!await playing('/watch')) { await tap('Play', 0.1, 0.2); await sleep(2000); }
  check('the video plays before Shorts', await playing('/watch') === 1);
  await tap('Shorts', 0.3, 0.94); await sleep(2500); shot('corner-under-shorts'); check('no little player over a Short', !where().length); await tap('Stats', 0.7, 0.94); await sleep(2000); shot('corner-after-shorts');
  check('the video is back in its corner after a Short', where()[0] === now[0] && where()[1] === now[1] && await playing('/watch') === 1, `${where()} ${await playing('/watch')}`);
  await tap('Pause', 0.1, 0.2); console.log('paused', await seen('Play')); await tap('Shorts', 0.3, 0.94); await sleep(2500); await tap('Stats', 0.7, 0.94); await sleep(2500); { const on = await playing('/watch'), at = where(); check('a paused one stays paused', on === 0 && !!at.length, `playing ${on}, corner ${at}`); } await tap('Play', 0.1, 0.2); await sleep(1500);
  move(900, 2000); await sleep(1200); }
await tap('Open the video', 0.75, 0.8); await sleep(1500); await state('expanded');
{ await tap('Shorts', 0.3, 0.94); await sleep(3000); check('the video is still while a Short shows', await playing('/watch') === 0); sh('input keyevent KEYCODE_BACK'); await sleep(2500); shot('watch-after-shorts');
  check('back from Shorts leads to the video, playing', await playing('/watch') === 1 && texts().some((x) => x.t.startsWith('Comments')) && !texts().some((x) => x.t === 'Open the video'), await playing('/watch')); }
// held still on the video it plays twice as fast, and as before once let go
{ const { spawn } = await import('node:child_process'); const rate = async () => { const v = await page('/watch'); return v ? await ask(v, `document.querySelector('video')?.playbackRate`) : 0; };
  if (!await playing('/watch')) { await tap('Play', 0.1, 0.2); await sleep(2000); }
  // YouTube can have put its refusal back over the stand-in clip, and a stopped video is not sped up: make it again
  // the old stand-in's timer goes first: two of them take the video from each other, so it never plays (and each new source puts the speed back to 1)
  { const v = await page('/watch'); if (v) await ask(v, 'clearInterval(window.__clip)'); } await clip('/watch', '#movie_player', 640, 360); await sleep(3500);
  const playsNow = async () => { const v = await page('/watch'); return v ? await ask(v, `(x=>x?'ready '+x.readyState+' paused '+x.paused:'no video')(document.querySelector('video'))`) : 'no view'; };
  console.log('before the hold', await playsNow()); const held = spawn('adb', ['shell', 'input swipe 250 430 250 430 4000']); await sleep(2000); const during = await rate(); shot('held-fast'); await new Promise((r) => held.on('close', r)); await sleep(1500); check('held, the video plays at 2x, then as before', during === 2 && await rate() === 1, `${during} ${await rate()}`); }
sh('settings put system accelerometer_rotation 1');
await tilt(true); check('a video turned on its side is full', wide()); await state('landscape-full'); sh('input tap 1200 540'); await sleep(500); shot('landscape-controls');
await tilt(false); check('and upright again', !wide()); shot('upright-again');
await finger([[540, 400], [540, 350], [540, 280], [540, 200], [540, 150]], 4, 'pull-up'); await sleep(3000); check('pulled up it is full', wide()); shot('pulled-up'); await tilt(true); await tilt(false); check('held upright it ends', !wide()); await sleep(1000);
sh('input swipe 540 250 540 1300 250'); await sleep(1500); await tilt(true); check('any other page stays upright', !wide()); shot('sideways-stats'); await tap('Open the video', 0.75, 0.8); await sleep(4000); check('a video opened on a phone already tilted stays upright', !wide()); shot('tilted-open'); await tilt(false);
// each look's own seek bar, at rest and under a finger
{ const { spawn } = await import('node:child_process');
  for (const s of ['Expressive', 'Groove', 'Jam', 'Play', 'Wired', 'Liquid Glass']) {
    sh('input swipe 540 250 540 1300 250'); await sleep(1200); await tap('Settings', 0.9, 0.94); await sleep(1200); await tap('Appearance', 0.15, 0.14); await sleep(600); await tap(s, 0.5, 0.4); await sleep(1200); await tap('Open the video', 0.75, 0.8); await sleep(1500);
    const n = s.slice(0, 6).toLowerCase(), y = 660; // asking for the texts takes longer than the controls stay
    sh('input tap 200 420'); await sleep(600); shot('seek-' + n);
    await sleep(3500); sh('input tap 200 420'); await sleep(300); const held = spawn('adb', ['shell', `input swipe 300 ${y} 700 ${y} 3500`]); await sleep(1800); shot('seek-' + n + '-held'); await new Promise((r) => held.on('close', r)); await sleep(3500); } }
sh('input keyevent KEYCODE_HOME'); await sleep(3000); shot('watch-pip'); await sleep(4000); shot('watch-pip-later');
await after();
finish();
