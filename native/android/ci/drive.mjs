// Uses the native app on a running emulator the way a person would, nobody signed in: APP=turbonzl.turboviewer.next node native/android/ci/drive.mjs <apk> <folder>
import { APP, adb, apk, clip, finish, ready, sh, shot, sleep, state, tap, texts } from '../../../android/ci/phone.mjs';
const said = (name) => console.log(`  [${name}] says:`, texts().map((x) => x.t).filter(Boolean).join(' | ').slice(0, 900));
await ready();
adb('install', '-r', apk); sh(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`); adb('logcat', '-c'); sh('cmd uimode night yes');
const open = (link = '') => sh(`am start -n ${APP}/app.turboviewer.MainActivity ${link && `-a android.intent.action.VIEW -d "${link}"`}`);
open(); await sleep(6000); shot('start'); await sleep(18_000); await state('home'); said('home');
for (const [name, x] of [['You', 0.5], ['Stats', 0.7], ['Settings', 0.9]]) { await tap(name, x, 0.94); await sleep(2500); shot(name.toLowerCase()); said(name); }
for (const s of ['Expressive', 'Groove', 'Jam', 'Play', 'Wired', 'Liquid Glass']) { await tap(s, 0.5, 0.4); await sleep(1500); shot('style-' + s.toLowerCase().replace(' ', '-')); }
sh('input tap 400 337'); await sleep(1500); shot('settings-youtube'); // a hidden page of YouTube's has that name too
for (const s of ['Twitch', 'Data', 'Devices']) { await tap(s, 0.6, 0.15); await sleep(1500); shot('settings-' + s.toLowerCase()); }
// a made-up history (test/fixtures/synth.mjs) through Android's own file picker
const { writeFileSync } = await import('node:fs'); const { synth } = await import('../../../test/fixtures/synth.mjs'); const { makeBackup } = await import('../../../src/core/backup.ts');
writeFileSync('/tmp/made-up-history.json', JSON.stringify(makeBackup(synth({ now: Date.now() }).exact, Date.now(), []))); adb('push', '/tmp/made-up-history.json', '/sdcard/Download/made-up-history.json'); sh('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/made-up-history.json');
await tap('Data', 0.6, 0.15); await sleep(1500); await tap('Choose a file', 0.25, 0.32); await sleep(5000); shot('picker'); await tap('made-up-history.json', 0.5, 0.4); await sleep(9000); shot('imported'); said('imported');
await tap('Change Recorded on this device', 0.94, 0.41); await sleep(1500); shot('file-menu'); await tap('New profile', 0.6, 0.55); await sleep(1500); shot('file-ask'); await tap('Cancel', 0.4, 0.6); await sleep(1000);
await tap('Stats', 0.7, 0.94); await sleep(4000); shot('stats-overview'); said('stats'); sh('input swipe 540 1700 540 500 300'); await sleep(1500); shot('stats-overview-2');
sh('input swipe 540 500 540 1900 200'); await sleep(1200);
for (const s of ['Top', 'When', 'Insights', 'History']) { await tap(s, 0.5, 0.15); await sleep(2500); shot('stats-' + s.toLowerCase()); }
await tap('Filter', 0.92, 0.08); await sleep(2000); shot('stats-filter'); await tap('Videos', 0.4, 0.3); await sleep(1500); shot('stats-filter-videos'); sh('input keyevent KEYCODE_BACK'); await sleep(1500);
await tap('Top', 0.4, 0.15); await sleep(2000); sh('input tap 540 900'); await sleep(2500); shot('channel-own'); sh('input keyevent KEYCODE_BACK'); await sleep(1200);
await tap('You', 0.5, 0.94); await sleep(2500); shot('you-filled'); await tap('Who is live now', 0.7, 0.42); await sleep(6000); shot('twitch'); await tap('Back', 0.08, 0.08); await sleep(1000);
await tap('Search YouTube', 0.4, 0.08); await sleep(1500); sh('input text kosmos'); sh('input keyevent KEYCODE_ENTER'); await sleep(12000); shot('search'); said('search');
await tap('Shorts', 0.3, 0.94); await sleep(1500); await state('shorts-1s'); await sleep(4000); await clip('/shorts', '#shorts-player', 360, 640); await sleep(1000); await state('shorts-clip'); said('shorts');
await tap('Comments', 0.92, 0.75); await sleep(4000); shot('shorts-comments'); sh('input keyevent KEYCODE_BACK'); await sleep(1000);
sh('input swipe 500 1500 500 500 120'); await sleep(2500); await state('shorts-next');
sh('input keyevent KEYCODE_HOME'); await sleep(3000); shot('shorts-pip'); await sleep(4000); shot('shorts-pip-later'); open(); await sleep(2500); shot('shorts-back');
sh('input keyevent KEYCODE_BACK'); await sleep(2000); shot('home-again');
open('https://www.youtube.com/watch?v=aqz-KE-bpKQ'); for (let i = 0; i < 5; i++) { await sleep(300); shot(`watch-opening-${i}`); }
await sleep(6000); await clip('/watch', '#movie_player', 640, 360); await sleep(1000); await state('watch'); said('watch');
sh('input tap 540 420'); await sleep(700); shot('watch-controls');
await tap('Comments', 0.4, 0.5); await sleep(5000); shot('watch-comments'); sh('input keyevent KEYCODE_BACK'); await sleep(1000);
sh('input swipe 540 250 540 1300 250'); await sleep(1500); await state('corner'); await tap('Stats', 0.7, 0.94); await sleep(1500); shot('corner-stats');
await tap('Open the video', 0.75, 0.8); await sleep(1500); await state('expanded');
sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1'); await sleep(4000); await state('landscape-full');
sh('settings put system user_rotation 0'); await sleep(3000); shot('upright-again');
sh('input keyevent KEYCODE_HOME'); await sleep(3000); shot('watch-pip'); await sleep(4000); shot('watch-pip-later');
finish();
