// Uses the app on a running emulator the way a person would (phone.mjs), nobody signed in.
import { APP, YT, adb, apk, ask, clip, finish, list, ready, sh, shot, sleep, state, tap } from './phone.mjs';
await ready();
adb('install', '-r', apk); sh(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`);
console.log('web view', sh('dumpsys webviewupdate').split('\n').filter((l) => /Current WebView/.test(l)).join());
adb('logcat', '-c');
const open = () => sh(`am start -n ${APP}/app.turboviewer.MainActivity`);
open();
await sleep(25_000); await state('home');
await tap('Shorts', 0.3, 0.955);
await sleep(1500); await state('shorts-1s'); await sleep(4000); await clip('/shorts', '#shorts-player', 360, 640); await state('shorts-clip'); await sleep(3000); shot('shorts-clip-later');
sh('input keyevent KEYCODE_HOME'); await sleep(3000); await state('shorts-pip');
open(); await sleep(3000); await state('shorts-back');
await tap('Home', 0.1, 0.955); await sleep(3000); shot('home-again');
const video = (id) => sh(`am start -a android.intent.action.VIEW -d "https://www.youtube.com/watch?v=${id}" ${APP}`);
video('aqz-KE-bpKQ');
for (let i = 0; i < 9; i++) { await sleep(200); shot(`watch-opening-${i}`); }
await sleep(3000); await state('watch');
for (const v of await list()) if (v.url.includes('youtube.com/watch')) console.log('REFUSAL', await ask(v, `[...document.querySelectorAll('body *')].filter((e)=>!e.children.length&&/not a bot|unavailable/i.test(e.textContent)&&!/SCRIPT|STYLE/.test(e.tagName)).slice(0,4).map((e)=>{const p=[];for(let x=e;x&&p.length<6;x=x.parentElement)p.push(x.tagName.toLowerCase()+(x.id?'#'+x.id:'')+(x.className&&x.className.trim?'.'+x.className.trim().split(/\\s+/)[0]:''));return p.join(' < ')}).join(' || ')`));
await clip('/watch', '#movie_player', 640, 360); await state('watch-clip');
sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1'); await sleep(4000); await state('landscape-full');
console.log(sh('dumpsys window displays').split('\n').filter((l) => /cutout|mCurrentAppOrientation|init=/.test(l)).slice(0, 4).join('\n').slice(0, 900));
sh('settings put system user_rotation 0'); await sleep(3000); await state('upright-again');
sh('input keyevent KEYCODE_HOME'); await sleep(3000); shot('watch-pip');
finish();
