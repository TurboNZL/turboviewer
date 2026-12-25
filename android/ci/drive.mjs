// Uses the app on a running emulator the way a person would, and writes down what is on screen and what each of its web views is doing.
//   node android/ci/drive.mjs <apk> <folder for the pictures>
// The emulator image is a debug build of Android, so the web views of a released app can be asked too. Nobody is signed in.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const [apk, out] = process.argv.slice(2), APP = 'turbonzl.turboviewer.android';
mkdirSync(out, { recursive: true });
const once = (...a) => execFileSync('adb', a, { maxBuffer: 1 << 28, timeout: 120_000 });
// a busy runner loses the emulator for a moment ("device offline"); one that is really gone does not come back
const adb = (...a) => { for (let i = 0; ; i++) try { return once(...a); } catch (e) {
  if (i > 3 || !/offline|closed|not found/.test(String(e.stderr))) throw e;
  let up = ''; try { up = execFileSync('sh', ['-c', 'pgrep -a qemu | cut -c1-60; tail -3 /tmp/emulator.log; uptime']).toString(); } catch { /* only for the log */ }
  console.log('LOST the emulator, trying again', up); execFileSync('sleep', ['5']); try { execFileSync('adb', ['reconnect', 'offline'], { timeout: 20_000 }); execFileSync('adb', ['wait-for-device'], { timeout: 60_000 }); } catch { /* next try */ }
} };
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
    const ws = new WebSocket(view.webSocketDebuggerUrl.replace(/\/\/[^/]+/, '//127.0.0.1:9333')), t = setTimeout(() => { ws.close(); done('no answer'); }, 12000);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: js, returnByValue: true, awaitPromise: true, userGesture: true } }));
    ws.onmessage = (m) => { const r = JSON.parse(m.data); if (r.id !== 1) return; clearTimeout(t); ws.close(); done(r.result?.exceptionDetails?.exception?.description ?? r.result?.result?.value); };
    ws.onerror = () => { clearTimeout(t); done('failed'); };
  });
}
const YT = `(()=>{const R=e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round).join()},p=document.querySelector('#shorts-player,#movie_player'),t=document.elementFromPoint(innerWidth/2,innerHeight/3);
return JSON.stringify({path:location.pathname+location.search,cls:document.documentElement.className,css:!!document.querySelector('#tv-desk-phone-css'),in:p&&(()=>{const a=[];for(let x=p;x&&a.length<7;x=x.parentElement)a.push(x.tagName.toLowerCase()+(x.id?'#'+x.id:''));return a.join('<')})(),win:innerWidth+'x'+innerHeight+'@'+devicePixelRatio,vis:document.visibilityState,player:p&&p.id+' '+R(p)+' '+p.className.slice(0,160),
videos:[...document.querySelectorAll('video')].map(v=>R(v)+' paused:'+v.paused+' ready:'+v.readyState+' t:'+v.currentTime.toFixed(1)+' '+v.videoWidth+'x'+v.videoHeight+' vis:'+getComputedStyle(v).visibility+' op:'+getComputedStyle(v).opacity),
top:t&&t.tagName+'#'+t.id+'.'+String(t.className).slice(0,80),err:(document.querySelector('.ytp-error-content-wrap-reason')||{}).textContent,preload:window.__tvPreload,hold:window.__tvHold,own:window.__tvOwnShortsOn,ua:navigator.userAgent.slice(0,130)})})()`;
const OURS = `(()=>{const h=window.__tvUiHosts||{};const o={cls:document.documentElement.className,bg:getComputedStyle(document.body).backgroundColor,vis:document.visibilityState,cards:document.querySelectorAll('a[href*="watch"],[data-id]').length};
for(const k of Object.keys(h)){const r=h[k].root,b=h[k].body,c=getComputedStyle(b);o[k]={hidden:h[k].host.hidden,cls:r.className,bg:c.backgroundColor,img:c.backgroundImage.slice(0,90)}}return JSON.stringify(o)})()`;
// YouTube refuses to play for GitHub's computers ("Sign in to confirm you're not a bot"), so the page records a small clip of its own and YouTube's player plays that:
// red frame, green middle, a moving white bar. What matters here is whether a playing video can be SEEN.
const CLIP = (sel, w, h) => `(async()=>{const c=document.createElement('canvas');c.width=${w};c.height=${h};const x=c.getContext('2d');let i=0;const draw=()=>{x.fillStyle='#d00';x.fillRect(0,0,${w},${h});x.fillStyle='#0a0';x.fillRect(20,20,${w}-40,${h}-40);x.fillStyle='#fff';x.fillRect((i++*7)%${w},${h}/2,30,30)};const t=setInterval(draw,40);draw();
const r=new MediaRecorder(c.captureStream(25)),parts=[];r.ondataavailable=e=>parts.push(e.data);const end=new Promise(k=>r.onstop=k);r.start();await new Promise(k=>setTimeout(k,3000));r.stop();await end;clearInterval(t);
const v=document.querySelector('${sel} video');if(!v)return 'no video element';const u=URL.createObjectURL(new Blob(parts,{type:'video/webm'}));window.__clip=setInterval(()=>{if(v.src!==u){v.src=u}v.loop=true;if(v.paused&&!window.__tvHold)v.play().catch(()=>{})},300);await new Promise(k=>setTimeout(k,1500));return 'clip '+v.readyState+' '+v.videoWidth+'x'+v.videoHeight+' t'+v.currentTime})()`;
async function clip(part, sel, w, h) { for (const v of await list()) if (v.url.includes('youtube.com' + part)) return console.log('CLIP', await ask(v, CLIP(sel, w, h))); console.log('CLIP no view'); }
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

sh('settings put secure immersive_mode_confirmations confirmed');
sh('cmd overlay enable com.android.internal.display.cutout.emulation.tall');
for (let i = 0; i < 60 && !/ 0% packet loss/.test(sh('ping -c 1 -W 2 www.youtube.com')) && !/VALIDATED/.test(sh('dumpsys connectivity | grep -m1 "Active default" -A40')); i++) await sleep(2000);
await sleep(10_000);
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
const crash = adb('logcat', '-d', '-b', 'crash').toString(); writeFileSync(`${out}/log.txt`, adb('logcat', '-d'));
if (crash.includes(APP)) { console.log('CRASH\n' + crash.slice(0, 4000)); process.exit(1); }
