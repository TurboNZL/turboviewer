// Home and the video page: on any other page YouTube is left as it is.
(() => {
  const onShorts = /^\/shorts(\/|$)/.test(location.pathname);
  const shortNow = () => location.pathname.split('/')[2] || '';
  let video = onShorts ? shortNow() : location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') || '' : '';
  if (window.top !== window || (location.pathname !== '/' && !video && !onShorts)) return;
  const html = document.documentElement;
  html.setAttribute('data-tv-try', onShorts ? 's:' + video : video);
  const style = document.createElement('style');
  // The painter covers the page; the one thing of YouTube's that stays is its player, above the painter, where the painter left room.
  style.textContent = 'html,body{overflow:hidden!important;background:#0b0b0e!important}body>*{visibility:hidden!important}'
    + 'body>canvas{visibility:visible!important;position:fixed!important;inset:0!important;z-index:2147483000!important;width:100vw!important;height:100vh!important}'
    + '[data-tv-up]{transform:none!important;filter:none!important;contain:none!important;perspective:none!important;will-change:auto!important;z-index:auto!important;opacity:1!important;container-type:normal!important;view-transition-name:none!important}'
    + '#movie_player,#shorts-player{visibility:hidden!important;position:fixed!important;z-index:2147483001!important;left:var(--tvp-l,0)!important;top:var(--tvp-t,-2000px)!important;width:var(--tvp-w,640px)!important;height:var(--tvp-h,360px)!important}'
    + 'html[data-tv-shown] :is(#movie_player,#shorts-player){visibility:visible!important}'
    + ':is(#movie_player,#shorts-player) :is(.html5-video-container,video){width:100%!important;height:100%!important;left:0!important;top:0!important}:is(#movie_player,#shorts-player) video{object-fit:contain!important}';
  html.appendChild(style);

  let home = '', related = [], sent = '', app = null;
  document.addEventListener('tv-home', (e) => { home = String(e.detail || ''); app?.give_home(home); });
  document.addEventListener('tv-feed', (e) => { try { related = JSON.parse(String(e.detail)).cards || []; } catch { /* none */ } });

  // comments: asked for once, then again for each "More comments"
  let talk = { state: 'loading', items: [] }, asking = false;
  const askTalk = (next) => { if (asking) return; asking = true; document.dispatchEvent(new CustomEvent('tv-talk', { detail: JSON.stringify({ video, next }) })); };
  document.addEventListener('tv-talk-done', (e) => {
    const got = JSON.parse(String(e.detail));
    if (got.video !== video) return;
    asking = false;
    talk = got.failed && talk.items.length ? talk : { ...got, count: got.count || talk.count || '', items: talk.items.concat(got.items) };
  });

  const read = (name) => { try { return JSON.parse(html.getAttribute(name) || '{}'); } catch { return {}; } };
  const short = (n) => (n ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n)) : '');
  const day = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const pressed = (sel) => document.querySelector(sel)?.getAttribute('aria-pressed') === 'true';
  function watch() {
    const m = read('data-tv-videos')[video];
    const about = m && {
      id: video, kind: onShorts ? 'short' : 'video', title: m.title, channel: m.channel, channelId: m.channelId, avatar: read('data-tv-avatars')[m.channelId] || '',
      views: m.views ? short(m.views) + ' views' : '', likes: short(m.likes), date: day(m.date), desc: m.desc,
      liked: pressed('like-button-view-model button'), disliked: pressed('dislike-button-view-model button'),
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
      html.toggleAttribute('data-tv-shown', !!next);
      if (next) { next.split(',').forEach((v, i) => html.style.setProperty('--tvp-' + 'ltwh'[i], v + 'px')); window.dispatchEvent(new Event('resize')); }
    }
    requestAnimationFrame(place);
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
    const m = await import(chrome.runtime.getURL('tv-desk-try.js'));
    try { await m.default(); } catch (e) { if (!String(e).includes('Using exceptions for control flow')) throw e; }
    app = m;
    if (home) app.give_home(home);
    if (video && !onShorts) askTalk('');
    if (video || onShorts) { watch(); place(); }
    setInterval(() => {
      for (const url of app.wanted().split('\n')) if (url) void picture(url);
      if (onShorts && shortNow() && shortNow() !== video) {
        video = shortNow();
        talk = { state: 'loading', items: [] };
        asking = false;
      }
      if (onShorts) {
        const by = app.stepped();
        if (by) { steps = Math.max(0, steps + by); document.querySelector(`#navigation-button-${by > 0 ? 'down' : 'up'} button`)?.click(); }
        if (app.reading_talk() && talk.state === 'loading') askTalk('');
      }
      if (video) watch();
      if (app.wants_more()) video ? askTalk(talk.next) : document.dispatchEvent(new CustomEvent('tv-home-more'));
      const to = app.going();
      if (to === '/' || to === '/shorts' || /^\/(watch\?v=|shorts\/)[\w-]{6,20}/.test(to)) location.assign(to);
    }, 100);
  }
  const ready = () => void start().catch((e) => { style.remove(); console.error('TurboViewer test could not start', e); });
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', ready, { once: true }) : ready();
})();
