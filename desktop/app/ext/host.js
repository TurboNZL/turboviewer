// The new viewer on youtube.com: Home, the video page, Shorts and You. On any other page YouTube is left as it is.
import { embed } from '../../../src/extension/embed.ts';
import { tvOff } from '../../../src/extension/tv-off.ts';
import * as store from './store.js';

(() => {
  if (window.top !== window || location.hostname !== 'www.youtube.com' || embed) return;
  // Which viewer: the new one unless the old one was chosen. The choice is the extension's (`desk`); the page's copy is there to be read at once.
  const page = window.localStorage;
  const classic = page.getItem('tv-classic') === '1' || sessionStorage.getItem('tv-desk-failed') === '1';
  const follows = (desk) => {
    const want = desk === 'classic';
    if (want === (page.getItem('tv-classic') === '1')) return;
    page.setItem('tv-classic', want ? '1' : '');
    location.reload();
  };
  void chrome.storage.local.get('desk').then((got) => follows(got.desk));
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.desk) { sessionStorage.removeItem('tv-desk-failed'); follows(changes.desk.newValue); } });
  window.addEventListener('keydown', (e) => {
    if (!e.altKey || !e.shiftKey || e.code !== 'KeyC') return;
    sessionStorage.removeItem('tv-desk-failed');
    void chrome.storage.local.set({ desk: classic ? '' : 'classic' });
  }, true);
  if (classic || tvOff) return;
  globalThis.__tvNew = true; // content.js and host.js stand aside
  void chrome.runtime.sendMessage({ type: 'cover', on: false }).catch(() => {});

  // which of our screens this address is: Home, You, a video or a Short; null where YouTube's page is left as it is
  const routeNow = () => {
    const path = location.pathname;
    if (/^\/shorts(\/|$)/.test(path)) return { shorts: true, video: path.split('/')[2] || '' };
    const v = path === '/watch' ? new URLSearchParams(location.search).get('v') || '' : '';
    return v || path === '/' || path === '/feed/you' ? { shorts: false, video: v } : null;
  };
  const first = routeNow();
  if (!first) {
    // from YouTube's own page to one of ours: loaded again, so that it starts as ours
    document.addEventListener('yt-navigate-finish', () => { if (routeNow()) location.reload(); });
    return;
  }
  // the address the extension's button and menu use for its own screens
  const tvtab = new URLSearchParams(location.search).get('tvtab') || '';
  const tab = location.pathname !== '/feed/you' ? '' : ['stats', 'settings'].includes(tvtab) ? tvtab : ['app', 'data'].includes(tvtab) ? 'settings' : 'you';
  let onShorts = first.shorts, video = first.video;
  // what the recorder saw before the painter was up
  const early = [];
  let seen = (w) => early.push(w);
  globalThis.__tvDeskWatched = (w) => seen(w);
  const html = document.documentElement;
  const mark = () => html.setAttribute('data-tv-try', onShorts ? 's:' + video : video);
  mark();
  const style = document.createElement('style');
  // The painter covers the page; the one thing of YouTube's that stays is its player, above the painter, where the painter left room.
  style.textContent = 'html,body{overflow:hidden!important;background:#0b0b0e!important}body>*{visibility:hidden!important}'
    + 'body>canvas{visibility:visible!important;position:fixed!important;inset:0!important;z-index:2147483000!important;width:100vw!important;height:100vh!important}'
    + '[data-tv-up]{transform:none!important;filter:none!important;contain:none!important;perspective:none!important;will-change:auto!important;z-index:auto!important;opacity:1!important;container-type:normal!important;view-transition-name:none!important}'
    + '#movie_player,#shorts-player{visibility:hidden!important;position:fixed!important;z-index:2147483001!important;left:var(--tvp-l,0)!important;top:var(--tvp-t,-2000px)!important;width:var(--tvp-w,640px)!important;height:var(--tvp-h,360px)!important}'
    + 'html[data-tv-shown=m] #movie_player,html[data-tv-shown=s] #shorts-player{visibility:visible!important}'
    + ':is(#movie_player,#shorts-player) :is(.html5-video-container,video){width:100%!important;height:100%!important;left:0!important;top:0!important}:is(#movie_player,#shorts-player) video{object-fit:contain!important}';
  html.appendChild(style);

  // How fast each screen draws while it is in use (the 1.5 s after a wheel, press or key). Kept here; Alt+Shift+M shows it.
  let speed = {}, used = 0, last = 0, meter = null, dirty = false;
  // only this version's figures: an old version's longest pause would stay on show for good
  const { version } = chrome.runtime.getManifest();
  chrome.storage.local.get(['speed', 'speedOf']).then((got) => { if (got.speedOf === version) speed = { ...got.speed, ...speed }; });
  for (const type of ['wheel', 'pointerdown', 'pointermove', 'keydown']) window.addEventListener(type, () => { used = performance.now(); }, { capture: true, passive: true });
  const frame = (at) => {
    const gap = at - last;
    last = at;
    const name = app?.here();
    if (name && !document.hidden && at - used < 1500 && gap > 0 && gap < 5000) {
      const s = speed[name] || (speed[name] = { frames: 0, ms: 0, longest: 0 });
      s.frames += 1;
      s.ms += gap;
      s.longest = Math.max(s.longest, gap);
      dirty = true;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  setInterval(() => { if (dirty) { dirty = false; chrome.storage.local.set({ speed, speedOf: version }); } }, 5000);
  const lines = () => 'Screen: pictures a second, longest pause\n' + Object.entries(speed).map(([k, s]) => `${k}: ${Math.round(1000 * s.frames / s.ms)}, ${Math.round(s.longest)} ms`).join('\n');
  window.addEventListener('keydown', (e) => {
    if (!e.altKey || !e.shiftKey || e.code !== 'KeyM') return;
    if (meter) { meter.remove(); meter = null; return; }
    meter = document.createElement('pre');
    meter.style.cssText = 'position:fixed;top:12px;right:12px;z-index:2147483647;visibility:visible;margin:0;padding:12px 16px;border-radius:12px;background:#000d;color:#eee;font:13px/1.6 monospace';
    meter.textContent = lines();
    html.appendChild(meter);
  }, true);

  let home = '', related = [], sent = '', app = null;
  document.addEventListener('tv-home', (e) => { home = String(e.detail || ''); app?.give_home(home); });
  // Up next stays as it is while you are on a video: what YouTube sends again (after a like, say) only adds to its end
  let feedAt = 0, navAt = 0;
  document.addEventListener('tv-feed', (e) => {
    let cards = [];
    try { cards = JSON.parse(String(e.detail)).cards || []; } catch { return; }
    if (feedAt < navAt) related = [];
    feedAt = performance.now();
    const had = new Set(related.map((c) => c.id));
    related = related.concat(cards.filter((c) => !had.has(c.id)));
  });
  const starting = () => { navAt = performance.now(); };
  document.addEventListener('yt-navigate-start', starting);
  window.addEventListener('popstate', starting);

  // comments: asked for once, then again for each "More comments"
  let talk = { state: 'loading', items: [], threads: {} }, asking = false;
  // `rt`: a comment's replies, kept beside the list under that name
  const askTalk = (next, rt = '') => {
    if (rt) talk.threads[rt] = { items: [], ...talk.threads[rt], busy: true };
    else { if (asking) return; asking = true; }
    document.dispatchEvent(new CustomEvent('tv-talk', { detail: JSON.stringify({ video, next, rt }) }));
  };
  document.addEventListener('tv-talk-done', (e) => {
    const got = JSON.parse(String(e.detail));
    if (got.video !== video) return;
    const t = talk.threads[got.rt];
    if (got.rt) {
      if (t) talk.threads[got.rt] = { items: t.items.concat(got.items), next: got.failed ? t.next : got.next, busy: false };
      return;
    }
    asking = false;
    talk = got.failed && talk.items.length ? talk : { ...got, count: got.count || talk.count || '', items: talk.items.concat(got.items), threads: talk.threads };
  });

  // comment likes, replies and new comments: YouTube's own buttons, pressed by acts.ts
  const wanted = new Map();
  const no = { signin: 'Sign in to YouTube first', gone: 'YouTube no longer shows that comment', off: 'YouTube does not allow that here' };
  document.addEventListener('tv-comment-done', (e) => {
    const got = JSON.parse(String(e.detail)), a = wanted.get(got.n);
    if (!a) return;
    wanted.delete(got.n);
    if (!got.ok) {
      // YouTube offers an account with no channel a link to make one where the button would be
      const bare = got.why === 'off' && document.querySelector('ytd-comments a[href^="/create_channel"]');
      app.give_say(bare ? 'Make a YouTube channel first' : no[got.why] || 'YouTube did not take that');
      return;
    }
    if (a.act !== 'like') { app.give_sent(); app.give_say('Sent'); return; }
    for (const c of talk.items.concat(...Object.values(talk.threads).map((t) => t.items))) {
      if (c.cid === a.cid) { c.liked = !!got.liked; if (got.likes !== undefined) c.likes = got.likes || '0'; }
    }
  });
  function comment(a) {
    const n = ++acts;
    wanted.set(n, a);
    document.dispatchEvent(new CustomEvent('tv-comment', { detail: JSON.stringify({ ...a, n }) }));
  }

  const read = (name) => { try { return JSON.parse(html.getAttribute(name) || '{}'); } catch { return {}; } };
  const short = (n) => (n ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n)) : '');
  const day = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  // the buttons of what is on screen: the video's own, or those of the Short that plays
  const own = () => (onShorts
    ? document.querySelector('ytd-reel-video-renderer[is-active]') || document.getElementById('shorts-player')?.closest('ytd-reel-video-renderer')
    : document.querySelector('ytd-watch-metadata'));
  const thumb = (dis) => own()?.querySelector((dis ? 'dis' : '') + 'like-button-view-model button');
  const pressed = (b) => b?.getAttribute('aria-pressed') === 'true';
  // Subscribing goes by YouTube's own call (yt-acts.ts), after which its button still shows the old answer: ours is remembered
  const subSaid = {};
  function subscribed(channel) {
    if (channel in subSaid) return subSaid[channel];
    const old = own()?.querySelector('ytd-subscribe-button-renderer');
    if (old) return old.hasAttribute('subscribed');
    const look = own()?.querySelector('yt-subscribe-button-view-model button')?.className || '';
    return look.includes('ShapeNextTonal') ? true : look.includes('ShapeNextFilled') ? false : null;
  }
  let acts = 0, subbing = null;
  document.addEventListener('tv-act-done', (e) => {
    const got = JSON.parse(String(e.detail));
    if (!subbing || got.n !== subbing.n) return;
    if (got.ok) subSaid[subbing.channel] = subbing.on;
    else app.give_say(got.why === 'signin' ? 'Sign in to YouTube first' : 'YouTube did not take that');
    subbing = null;
  });
  function act({ what, id }) {
    if (what === 'replies' || what === 'moreReplies') {
      const t = talk.threads[id];
      if (!t) askTalk(id, id); else if (what === 'moreReplies' && !t.busy && t.next) askTalk(t.next, id);
      return;
    }
    if (document.querySelector('ytd-masthead a[href*="ServiceLogin"]')) { app.give_say('Sign in to YouTube first'); return; }
    if (what === 'likeComment') { comment({ act: 'like', cid: id }); return; }
    if (what === 'post') { const { cid, text } = JSON.parse(id); app.give_say('Sending…'); comment({ act: cid ? 'reply' : 'new', cid, text }); return; }
    if (what !== 'subscribe') {
      const b = thumb(what === 'dislike');
      if (b) b.click(); else app.give_say('YouTube shows no such button here');
      return;
    }
    const channel = read('data-tv-videos')[video]?.channelId;
    const now = channel ? subscribed(channel) : null;
    if (now === null || subbing) return;
    subbing = { n: ++acts, channel, on: !now };
    document.dispatchEvent(new CustomEvent('tv-act', { detail: JSON.stringify({ a: 'sub', id: channel, on: !now, n: acts }) }));
  }
  function watch() {
    const m = read('data-tv-videos')[video];
    const about = m && {
      id: video, kind: onShorts ? 'short' : 'video', title: m.title, channel: m.channel, channelId: m.channelId, avatar: read('data-tv-avatars')[m.channelId] || '',
      views: m.views ? short(m.views) + ' views' : '', likes: short(m.likes), date: day(m.date), desc: m.desc,
      liked: pressed(thumb(false)), disliked: pressed(thumb(true)), sub: subscribed(m.channelId),
    };
    const j = JSON.stringify({ back: steps > 0, opening: { id: video }, about: about || {}, related: related.filter((c) => c.kind !== 'playlist').slice(0, 40), talk });
    if (j !== sent) { sent = j; app.give_watch(j); }
  }
  let put = '', steps = 0;
  function place() {
    const p = document.getElementById(onShorts ? 'shorts-player' : 'movie_player');
    const at = p ? app.player_at() : [];
    const next = at.length ? Array.from(at, Math.round).join(',') : '';
    // YouTube moves the player between Shorts, wrapper and all, so the whole way up is looked at
    for (let e = p?.parentElement; e && e !== document.body; e = e.parentElement) if (!e.hasAttribute('data-tv-up')) { e.setAttribute('data-tv-up', ''); put = '?'; }
    if (next !== put) {
      put = next;
      if (!next) html.removeAttribute('data-tv-shown');
      if (next) { html.setAttribute('data-tv-shown', onShorts ? 's' : 'm'); next.split(',').forEach((v, i) => html.style.setProperty('--tvp-' + 'ltwh'[i], v + 'px')); window.dispatchEvent(new Event('resize')); }
    }
    requestAnimationFrame(place);
  }

  // Takeout's zip: the watch history inside it, found by the zip's own list of files
  async function history(file) {
    const b = new DataView(await file.arrayBuffer());
    const text = (at, n) => new TextDecoder().decode(new Uint8Array(b.buffer, at, n));
    let end = b.byteLength - 22;
    while (end >= 0 && b.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) return '';
    for (let at = b.getUint32(end + 16, true), i = b.getUint16(end + 10, true); i > 0; i--) {
      const how = b.getUint16(at + 10, true), size = b.getUint32(at + 20, true), long = b.getUint16(at + 28, true), head = b.getUint32(at + 42, true);
      if (/watch-history\.json$/i.test(text(at + 46, long))) {
        const data = new Blob([new Uint8Array(b.buffer, head + 30 + b.getUint16(head + 26, true) + b.getUint16(head + 28, true), size)]);
        return new Response(how ? data.stream().pipeThrough(new DecompressionStream('deflate-raw')) : data.stream()).text();
      }
      at += 46 + long + b.getUint16(at + 30, true) + b.getUint16(at + 32, true);
    }
    return '';
  }

  async function picture(url) {
    if (!/^https:\/\/(i\.ytimg\.com|yt3\.ggpht\.com|yt3\.googleusercontent\.com)\//.test(url)) return;
    try {
      const b = await createImageBitmap(await (await fetch(url, { credentials: 'omit' })).blob());
      const w = Math.min(b.width, 480), h = Math.round(b.height * w / b.width);
      const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
      c.drawImage(b, 0, 0, w, h);
      app.give_picture(url, w, h, new Uint8Array(c.getImageData(0, 0, w, h).data.buffer));
    } catch { /* the card stays without its picture */ }
  }
  async function start() {
    const m = await import(chrome.runtime.getURL('desk/desk-view.js'));
    try { await m.default(); } catch (e) { if (!String(e).includes('Using exceptions for control flow')) throw e; }
    // the time zone's changes over the history's years, as the core takes them
    const tz = [];
    for (let t = Date.UTC(2005, 0, 1), had; t < Date.now() + 86400000 * 400; t += 86400000) {
      const by = -new Date(t).getTimezoneOffset() * 60000;
      if (by !== had) { tz.push([tz.length ? t : 0, by]); had = by; }
    }
    const read = await store.read();
    app = m;
    app.give_stored(JSON.stringify({ ...read, tz, tab, version: chrome.runtime.getManifest().version, signedIn: /(^|; )(__Secure-3P)?SAPISID=/.test(document.cookie) }));
    const open = (what) => (what === 'classic' ? chrome.storage.local.set({ desk: 'classic' }) : chrome.runtime.sendMessage({ type: 'open-ext', tab: 'app' }));
    // what the recorder saw waits until the history is in (the painter says so by handing back what it read)
    let loaded = false;
    const add = (w) => {
      if (store.recordOff()) return;
      if (!loaded) { early.push(w); return; }
      store.known(w.id);
      app.give_watched(JSON.stringify(w));
    };
    seen = add;
    for (const w of early.splice(0)) add(w);
    const flush = () => {
      const text = app.storing();
      if (!text) return;
      store.keep(text, open, (e) => { console.error('TurboViewer could not save', e); app.give_say('Could not save that'); });
      if (!loaded && text.includes('{"loaded"')) { loaded = true; for (const w of early.splice(0)) add(w); }
    };
    // a chooser may only be opened soon after a press, so it is asked about often
    setInterval(() => {
      if (app.wants_file()) {
        const pick = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,.zip,application/json,application/zip' });
        pick.onchange = async () => { const f = pick.files[0]; if (f) app.give_file(f.name, /\.zip$/i.test(f.name) ? await history(f) : await f.text()); };
        pick.click();
      }
      const out = app.saving();
      if (out) {
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([out], { type: 'application/json' })), download: 'turboviewer-backup.json' });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      }
      flush();
    }, 200);
    if (home) app.give_home(home);
    if (video && !onShorts) askTalk('');
    if (video || onShorts) watch();
    place();
    setInterval(() => {
      for (const url of app.wanted().split('\n')) if (url) void picture(url);
      follow();
      skipAd();
      wantList();
      if (onShorts) {
        const by = app.stepped();
        if (by) { steps = Math.max(0, steps + by); document.querySelector(`#navigation-button-${by > 0 ? 'down' : 'up'} button`)?.click(); }
        if (app.reading_talk() && talk.state === 'loading') askTalk('');
      }
      const press = app.acting();
      if (press && video) act(JSON.parse(press));
      if (video) watch();
      if (app.wants_more()) video ? askTalk(talk.next) : asked ? moreList() : document.dispatchEvent(new CustomEvent('tv-home-more'));
      const to = app.going();
      if (to === '/' || to === '/shorts' || /^\/(watch\?v=|shorts\/)[\w-]{6,20}/.test(to)) go(to);
    }, 100);
  }
  // YouTube's own lists, asked of it with the released code (acts.js)
  let asked = '', listN = 0, list = null;
  const tell = () => app.give_list(JSON.stringify(list));
  const ask4 = (c) => document.dispatchEvent(new CustomEvent('tv-act', { detail: JSON.stringify({ ...c, n: ++listN }) }));
  function wantList() {
    const path = app.listing();
    if (path === asked) return;
    asked = path;
    if (!path) return;
    if (list?.path === path && !list.busy && !list.failed) return tell(); // coming back to it: as it was left
    list = { path, cards: [], busy: true, more: false, failed: '' };
    tell();
    ask4(path.startsWith('search:') ? { a: 'search', q: path.slice(7) } : path === '/feed/history' ? { a: 'yhist' }
      : path.startsWith('/playlist?list=') ? { a: 'list', id: path.slice(15) } : { a: 'page', id: path });
  }
  function moreList() {
    if (!list?.more || list.busy) return;
    list.busy = true;
    tell();
    ask4({ a: 'more', id: list.path.replace('/playlist?list=', '') });
  }
  document.addEventListener('tv-act-done', (e) => {
    const r = JSON.parse(String(e.detail));
    if (r.n !== listN || !list) return;
    const seen = new Set(list.cards.map((c) => c.id));
    list = { ...list, busy: false, more: !!r.more, failed: r.ok ? '' : r.why || 'no', cards: [...list.cards, ...(r.cards || []).filter((c) => !seen.has(c.id))] };
    tell();
  });
  // an ad that got past the blocking: silent, run to its end, and skipped as soon as it can be (as the released version does)
  let hushed = null; // the video we muted for an ad: its sound comes back after it
  function skipAd() {
    const ad = document.querySelector('.html5-video-player.ad-showing'), v = ad?.querySelector('video');
    if (!v) { if (hushed) { hushed.muted = false; hushed = null; } return; }
    if (!v.muted) { hushed = v; v.muted = true; }
    if (isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.3) v.currentTime = v.duration - 0.1;
    ad.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button')?.click();
  }
  // YouTube's own move to another page, so nothing is loaded again; the ordinary way only if that did not take
  const ask = (c) => { document.dispatchEvent(new CustomEvent('tv-main', { detail: JSON.stringify(c) })); return read('data-tv-player'); };
  function go(to) {
    const here = () => location.pathname + location.search;
    if (here() === to) return;
    const from = here();
    navAt = performance.now();
    if (!ask({ a: 'nav', url: to }).nav) { location.assign(to); return; }
    setTimeout(() => { if (here() === from) location.assign(to); }, 2500);
  }
  function follow() {
    const r = routeNow();
    if (!r) { location.reload(); return; } // somewhere we have no screen for
    // an empty id is YouTube still on its way to the first Short
    if (r.shorts === onShorts && (r.video === video || (r.shorts && !r.video))) return;
    const between = onShorts && r.shorts, left = video && !between ? document.getElementById(onShorts ? 'shorts-player' : 'movie_player') : null;
    // YouTube would carry on in its own corner player, which is hidden here: heard and not seen
    if (left && !r.video) ask({ a: 'call', m: 'pauseVideo' });
    onShorts = r.shorts;
    video = r.video;
    mark();
    if (!between) { steps = 0; if (feedAt < navAt) related = []; }
    talk = { state: 'loading', items: [], threads: {} };
    asking = false;
    wanted.clear();
    sent = '';
    put = '?';
    if (video && !onShorts) askTalk('');
    if (video) watch();
  }
  // if the new viewer cannot start, this tab gets the old one
  const ready = () => void start().catch((e) => {
    console.error('TurboViewer\'s new viewer could not start; showing the old one', e);
    sessionStorage.setItem('tv-desk-failed', '1');
    location.reload();
  });
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', ready, { once: true }) : ready();
})();
