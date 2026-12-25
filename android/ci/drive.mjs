// Uses the app on a running emulator the way a person would, and writes down what is on screen and what each of its web views is doing.
//   node android/ci/drive.mjs <apk> <folder for the pictures>
// The emulator image is a debug build of Android, so the web views of a released app can be asked too. Nobody is signed in.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const [apk, out] = process.argv.slice(2), APP = 'turbonzl.turboviewer.android';
mkdirSync(out, { recursive: true });
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1 << 28 });
const sh = (c) => { try { return adb('shell', c).toString(); } catch (e) { return String(e.stdout || ''); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const shot = (name) => { const f = `${String(++n).padStart(2, '0')}-${name}.png`; writeFileSync(`${out}/${f}`, adb('exec-out', 'screencap', '-p')); console.log('shot', f); };

let views = [];
async function list() {
  const pid = sh(`pidof ${APP}`).trim().split(' ')[0];
  if (!pid) { console.log('NOT RUNNING'); return []; }
  adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`);
  try { views = await (await fetch('http://127.0.0.1:9333/json')).json(); } catch (e) { console.log('no inspector:', e.message); views = []; }
  return views;
}
function ask(view, js) {
  return new Promise((done) => {
    const ws = new WebSocket(view.webSocketDebuggerUrl.replace(/\/\/[^/]+/, '//127.0.0.1:9333')), t = setTimeout(() => { ws.close(); done('no answer'); }, 8000);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: js, returnByValue: true, awaitPromise: true, userGesture: true } }));
    ws.onmessage = (m) => { const r = JSON.parse(m.data); if (r.id !== 1) return; clearTimeout(t); ws.close(); done(r.result?.exceptionDetails?.exception?.description ?? r.result?.result?.value); };
    ws.onerror = () => { clearTimeout(t); done('failed'); };
  });
}
const YT = `(()=>{const R=e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round).join()},p=document.querySelector('#shorts-player,#movie_player'),t=document.elementFromPoint(innerWidth/2,innerHeight/3);
return JSON.stringify({path:location.pathname+location.search,cls:document.documentElement.className,win:innerWidth+'x'+innerHeight+'@'+devicePixelRatio,vis:document.visibilityState,player:p&&p.id+' '+R(p)+' '+p.className.slice(0,160),
videos:[...document.querySelectorAll('video')].map(v=>R(v)+' paused:'+v.paused+' ready:'+v.readyState+' t:'+v.currentTime.toFixed(1)+' '+v.videoWidth+'x'+v.videoHeight+' vis:'+getComputedStyle(v).visibility+' op:'+getComputedStyle(v).opacity),
top:t&&t.tagName+'#'+t.id+'.'+String(t.className).slice(0,80),err:(document.querySelector('.ytp-error-content-wrap-reason')||{}).textContent,preload:window.__tvPreload,hold:window.__tvHold,own:window.__tvOwnShortsOn,ua:navigator.userAgent.slice(0,130)})})()`;
const OURS = `(()=>{const h=window.__tvUiHosts||{};const o={cls:document.documentElement.className,bg:getComputedStyle(document.body).backgroundColor,vis:document.visibilityState,cards:document.querySelectorAll('a[href*="watch"],[data-id]').length};
for(const k of Object.keys(h)){const r=h[k].root,b=h[k].body,c=getComputedStyle(b);o[k]={hidden:h[k].host.hidden,cls:r.className,bg:c.backgroundColor,img:c.backgroundImage.slice(0,90)}}return JSON.stringify(o)})()`;
async function state(name) {
  shot(name);
  for (const v of await list()) console.log(`  [${name}]`, v.url.slice(0, 80), JSON.parse(v.description || '{}').visible, await ask(v, /youtube\.com/.test(v.url) ? YT : OURS));
  const tree = sh('dumpsys activity top').split('\n').filter((l) => /WebView\{/.test(l)).slice(-12);
  console.log(tree.map((l) => '    ' + l.trim()).join('\n'));
}
const size = () => sh('wm size').match(/(\d+)x(\d+)/).slice(1).map(Number);
const texts = () => { sh('uiautomator dump /sdcard/u.xml'); return [...sh('cat /sdcard/u.xml').matchAll(/<node [^>]*>/g)].map((m) => ({ t: (/ text="([^"]*)"/.exec(m[0]) || [])[1] || (/content-desc="([^"]*)"/.exec(m[0]) || [])[1], b: (/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(m[0]) || []).slice(1).map(Number) })).filter((x) => x.t); };
async function tap(label, fx, fy) {
  const [w, h] = size(), hit = texts().filter((x) => x.t === label).pop();
  const [x, y] = hit ? [(hit.b[0] + hit.b[2]) / 2, (hit.b[1] + hit.b[3]) / 2] : [w * fx, h * fy];
  console.log('tap', label, hit ? 'found' : 'by place', Math.round(x), Math.round(y)); sh(`input tap ${Math.round(x)} ${Math.round(y)}`);
}

adb('install', '-r', apk); sh(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`);
console.log('web view', sh('dumpsys webviewupdate').split('\n').filter((l) => /Current WebView/.test(l)).join());
adb('logcat', '-c');
sh(`monkey -p ${APP} -c android.intent.category.LAUNCHER 1`);
await sleep(25_000); await state('home');
console.log('on screen:', texts().map((x) => `${x.t}@${x.b}`).join(' | ').slice(0, 1500));
await tap('Shorts', 0.3, 0.955);
await sleep(1500); await state('shorts-1s'); await sleep(6000); await state('shorts-7s'); await sleep(5000); await state('shorts-12s');
sh('input keyevent KEYCODE_HOME'); await sleep(3000); await state('shorts-pip');
sh(`monkey -p ${APP} -c android.intent.category.LAUNCHER 1`); await sleep(3000); await state('shorts-back');
const [w, h] = size(); sh(`input swipe ${w / 2} ${h * 0.7} ${w / 2} ${h * 0.25} 180`); await sleep(3000); await state('shorts-next');
await tap('Home', 0.1, 0.955); await sleep(3000); shot('home-again');
sh(`am start -a android.intent.action.VIEW -d "https://www.youtube.com/watch?v=aqz-KE-bpKQ" ${APP}`);
for (let i = 0; i < 9; i++) { await sleep(300); shot(`watch-opening-${i}`); }
await state('watch'); await sleep(8000); await state('watch-later');
await tap('Home', 0.1, 0.955); await sleep(2000);
sh(`am start -a android.intent.action.VIEW -d "https://www.youtube.com/watch?v=jNQXAC9IVRw" ${APP}`);
for (let i = 0; i < 9; i++) { await sleep(300); shot(`second-opening-${i}`); }
await sleep(5000); await state('second-later');
const crash = adb('logcat', '-d', '-b', 'crash').toString(); writeFileSync(`${out}/log.txt`, adb('logcat', '-d'));
if (crash.includes(APP)) { console.log('CRASH\n' + crash.slice(0, 4000)); process.exit(1); }
