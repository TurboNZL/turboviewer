/*
 * TurboViewer app only: makes the YouTube page feel like part of the app. It hides YouTube's own bottom bar (the app has one dock),
 * lets the dock ask the page to go somewhere without a full reload (`__tvGo`), and tells the app which page is showing so the dock can
 * highlight it. It reads nothing but the address bar's path.
 */
(function () {
  if (window.__tvNative) return;
  window.__tvNative = true;
  var css = 'ytm-pivot-bar-renderer{display:none!important}body{padding-bottom:0!important}';
  function addCss() {
    var host = document.head || document.documentElement;
    if (!host || document.getElementById('tv-native-css')) return;
    var st = document.createElement('style'); st.id = 'tv-native-css'; st.textContent = css;
    host.appendChild(st);
  }
  addCss();
  document.addEventListener('DOMContentLoaded', addCss);
  new MutationObserver(function (_m, o) { if (document.head) { addCss(); o.disconnect(); } }).observe(document, { childList: true, subtree: true });

  window.__tvGo = function (path) {
    try {
      var links = document.querySelectorAll('ytm-pivot-bar-item-renderer a[href], a.pivot-bar-item-tab[href]');
      for (var i = 0; i < links.length; i++) {
        var h = links[i].getAttribute('href') || '';
        if (h === path || (path !== '/' && h.indexOf(path) === 0)) { links[i].click(); return 'click'; }
      }
    } catch (e) { /* fall through */ }
    // a video or a Short (a card on our Home): YouTube's own navigation first (meta.js __tvSpaNav), so the view does not load a new document; if the address
    // has not moved a moment later, the ordinary way. Which one worked goes in the report ('nav' events): m.youtube.com's answer to this is not known yet.
    if (/^\/(shorts\/[\w-]{6,20}|watch\?v=[\w-]{6,20})$/.test(path) && window.__tvSpaNav && window.__tvSpaNav(path)) {
      var t0 = Date.now();
      var here = function () { return path.indexOf('/shorts/') === 0 ? location.pathname === path : location.pathname + location.search.replace(/&.*$/, '') === path; };
      var say = function (how) { try { window.TVBridge && TVBridge.event && TVBridge.event(JSON.stringify({ e: 'nav', how: how, ms: Date.now() - t0, kind: path.indexOf('/shorts/') === 0 ? 'short' : 'video' })); } catch (x) { /* ignore */ } };
      var check = function () { if (here()) { say('spa'); return; } if (Date.now() - t0 > 1200) { say('spa-failed'); location.assign(path); return; } setTimeout(check, 100); };
      setTimeout(check, 100);
      return 'spa';
    }
    location.assign(path);
    return 'assign';
  };

  // The Shorts view is loaded at start, behind everything (MainActivity.preloadShorts): no Short may play until it is shown
  document.addEventListener('play', function (e) { var v = e.target; if (window.__tvPreload && v && v.tagName === 'VIDEO') { try { v.pause(); } catch (x) { /* ignore */ } } }, true);

  // Picture in picture: the app asks the page to show only the video while its window is small.
  // the PiP window's height/width: the page stays portrait and only the player takes this shape (see MainActivity.fitPip)
  window.__tvPipAr = function (ar) { if (ar > 0.2 && ar < 5) document.documentElement.style.setProperty('--tv-pip-ar', String(ar)); };
  function ensurePipCss() {
    var root = document.documentElement;
    if (!document.getElementById('tv-pip-css')) {
      var st = document.createElement('style'); st.id = 'tv-pip-css';
      // Round 15: long videos no longer hide <body> (a page that is not visible, with the video pulled out of its player, is the likeliest reason YouTube paused them in PiP while Shorts, whose layout is untouched, kept playing). YouTube's own player is stretched over the window instead and the page stays laid out underneath.
      // On a Short nothing else changes: YouTube already lays the Short out to fill the window, and the window is the small PiP one; its own controls
      // are hidden the way the app's Shorts screen hides them (html.tv-own-shorts, shorts-page.ts), never by hiding <body> (round 12: the Short then sat paused).
      // Only on other pages (the player sits at the top of the page) is the video moved, and only the one video marked below.
      // An earlier version moved EVERY <video> to the same full-window box, including the neighbouring Shorts YouTube keeps loaded;
      // its "which Short is in view" logic then paused and played them in turn, every half second.
      var css = 'html.tv-pip,html.tv-pip body{background:#000!important;overflow:hidden!important}html.tv-pip.tv-pip-fill #movie_player,html.tv-pip.tv-pip-fill .html5-video-player{position:fixed!important;left:0!important;top:0!important;width:100vw!important;height:calc(100vw*var(--tv-pip-ar,1.7778))!important;max-width:none!important;z-index:2147482000!important;background:#000!important;transform:none!important}html.tv-pip.tv-pip-fill video{left:0!important;top:0!important;width:100vw!important;height:calc(100vw*var(--tv-pip-ar,1.7778))!important;object-fit:contain!important;transform:none!important}html.tv-pip.tv-pip-fill .ytp-chrome-bottom,html.tv-pip.tv-pip-fill .ytp-chrome-top,html.tv-pip.tv-pip-fill .ytp-gradient-bottom,html.tv-pip.tv-pip-fill .ytp-gradient-top,html.tv-pip.tv-pip-fill .ytp-large-play-button,html.tv-pip.tv-pip-fill .player-controls-content,html.tv-pip.tv-pip-fill ytm-mobile-top-bar-renderer,html.tv-pip.tv-pip-fill header,html.tv-pip.tv-pip-fill #header-bar,html.tv-pip.tv-pip-fill tv-player-skin{opacity:0!important;pointer-events:none!important}';
      // the themed corner player (round 15, __tvMini) uses the same player layout as PiP, but keeps TurboViewer's own bar
      css = css.replace(/html\.tv-pip\.tv-pip-fill ([^,{]+)/g, function (all, sel) { return sel === 'tv-player-skin' ? all : all + ',html.tv-mini ' + sel; }) + 'html.tv-mini,html.tv-mini body{overflow:hidden!important;background:#000!important}';
      // everything YouTube draws over its own video in the player (gradients, big play ring, pause overlay, spinner, unmute button...) goes; only the picture and the captions stay
      css += 'html.tv-mini .html5-video-player>:not(.html5-video-container):not(.ytp-caption-window-container):not(video),html.tv-pip.tv-pip-fill .html5-video-player>:not(.html5-video-container):not(.ytp-caption-window-container):not(video){opacity:0!important;pointer-events:none!important}';
      st.textContent = css;
      (document.head || root).appendChild(st);
    }
  }
  // The corner player: the app shrinks this page into a small themed window (MainActivity.enterMini); the page shows only the video strip, with its own mini controls.
  setInterval(function () { var r = document.documentElement; if (r && window.__tvMiniOn && !r.classList.contains('tv-mini')) { r.classList.add('tv-mini'); } }, 400);
  window.__tvMini = function (on) {
    ensurePipCss();
    var root = document.documentElement;
    if (on) { root.style.setProperty('--tv-pip-ar', '0.5625'); try { window.scrollTo(0, 0); } catch (e) { /* ignore */ } } // the corner window shows the top strip, never a scrolled page
    window.__tvMiniOn = !!on;
    root.classList.toggle('tv-mini', !!on);
    try { window.dispatchEvent(new Event('resize')); } catch (e) { /* ignore */ }
  };
  // TurboViewer's own full screen (round 23): the app hides the system bars and turns the phone; the player fills the page (a page's own request for full screen is refused without a touch on it)
  window.__tvFull = function (on) {
    var root = document.documentElement;
    if (!document.getElementById('tv-full-css')) {
      var fs = document.createElement('style'); fs.id = 'tv-full-css';
      fs.textContent = 'html.tv-full,html.tv-full body{overflow:hidden!important;background:#000!important}html.tv-full #movie_player,html.tv-full .html5-video-player{position:fixed!important;left:0!important;top:0!important;width:100vw!important;height:100vh!important;max-width:none!important;z-index:2147482000!important;background:#000!important;transform:none!important}html.tv-full video{left:0!important;top:0!important;width:100vw!important;height:100vh!important;object-fit:contain!important;transform:none!important}html.tv-full .html5-video-player>:not(.html5-video-container):not(.ytp-caption-window-container):not(video),html.tv-full ytm-mobile-topbar-renderer,html.tv-full header,html.tv-full #header-bar{opacity:0!important;pointer-events:none!important}';
      (document.head || root).appendChild(fs);
    }
    root.classList.toggle('tv-full', !!on);
    if (on) { try { window.scrollTo(0, 0); } catch (e) { /* ignore */ } }
    var nudge = function () { try { window.dispatchEvent(new Event('resize')); } catch (e) { /* ignore */ } };
    nudge(); setTimeout(nudge, 250); setTimeout(nudge, 700);
  };
  window.__tvPip = function (on) {
    var root = document.documentElement;
    ensurePipCss();
    var prev = document.querySelectorAll('video[data-tv-pip]');
    for (var i = 0; i < prev.length; i++) prev[i].removeAttribute('data-tv-pip');
    if (on) {
      var v = activeVideo();
      if (v) v.setAttribute('data-tv-pip', '');
      root.classList.toggle('tv-pip-fill', location.pathname.indexOf('/shorts') !== 0);
    }
    if (!on) root.classList.remove('tv-pip-fill');
    root.classList.toggle('tv-pip', !!on);
    if (location.pathname.indexOf('/shorts') === 0) root.classList.toggle('tv-own-shorts', !!on || !!window.__tvOwnShortsOn);
    pipWatch(!!on);
    if (!on) {
      // leaving PiP: YouTube fitted its player to the small window and does not look again when the full size comes back
      var nudge = function () { try { window.dispatchEvent(new Event('resize')); } catch (e) { /* ignore */ } };
      nudge(); setTimeout(nudge, 200); setTimeout(nudge, 700);
      if (window.__TV_LOOK && window.__tvLook) setTimeout(function () { window.__tvLook(window.__TV_LOOK); }, 300);
    }
  };
  // What happens to the video in picture in picture, for the diagnostics report (round 12: Shorts and long videos sat paused there). Numbers and
  // states only. A pause in the first two seconds that the person did not make, while the page still counts as visible, is undone once (the window change, not a
  // choice); later pauses stay, and a page that counts as hidden is left alone (YouTube decides what plays in the background, not the app).
  var pipAt = 0, pipResumed = false;
  function pipEvent(e, extra) {
    var v = activeVideo(), r = v ? v.getBoundingClientRect() : null, o = { e: e, shorts: location.pathname.indexOf('/shorts') === 0, paused: v ? v.paused : true, ready: v ? v.readyState : -1, vis: document.visibilityState, focus: document.hasFocus(), iw: innerWidth, ih: innerHeight, vw: r ? Math.round(r.width) : 0, vh: r ? Math.round(r.height) : 0, vx: r ? Math.round(r.left) : 0, vy: r ? Math.round(r.top) : 0 };
    for (var k in extra) o[k] = extra[k];
    try { if (window.TVBridge && window.TVBridge.event) window.TVBridge.event(JSON.stringify(o)); } catch (err) { /* ignore */ }
  }
  function onPipPause(ev) {
    if (!pipAt || ev.target !== activeVideo()) return;
    var byApp = Date.now() - (window.__tvPlayPauseAt || 0) < 1500, early = Date.now() - pipAt < 2000;
    pipEvent('pip-paused', { byApp: byApp, sinceEnter: Date.now() - pipAt });
    if (!byApp && early && !pipResumed && document.visibilityState === 'visible') { pipResumed = true; var v = activeVideo(); if (v) { var p = v.play(); if (p && p.catch) p.catch(function () {}); } pipEvent('pip-resumed', {}); }
  }
  document.addEventListener('pause', onPipPause, true);
  // the pause may come just BEFORE the app says it is in PiP (leaving the app hides or resizes the page first): remember the last pause
  // of the playing video and the last time the page was hidden, report both on entering PiP, and resume a video that was playing a moment ago
  var lastPauseAt = 0, lastHiddenAt = 0, lastResizeAt = 0;
  document.addEventListener('pause', function (ev) { if (!pipAt && ev.target === activeVideo() && Date.now() - (window.__tvPlayPauseAt || 0) > 1500) lastPauseAt = Date.now(); }, true);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState !== 'visible') lastHiddenAt = Date.now(); if (pipAt) pipEvent('pip-visibility', {}); }, true);
  window.addEventListener('resize', function () { lastResizeAt = Date.now(); if (pipAt && Date.now() - pipAt < 5000) pipEvent('pip-resize', {}); });
  // Who stops the video in PiP, and does the page ask for full screen: function and script file names only (never page text), kept for the report.
  function frames() {
    try { return String(new Error().stack || '').split('\n').slice(3, 7).map(function (l) { var m = /at\s+([\w$.<>\[\] ]{1,40})\s+\(?[^)]*?\/([\w.-]{1,40})(?:\?[^:)]*)?:(\d+)/.exec(l); return m ? m[1].trim() + '@' + m[2] + ':' + m[3] : ''; }).filter(Boolean).join(' < '); } catch (e) { return ''; }
  }
  try {
    var origPause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.pause = function () { if (pipAt && this === activeVideo()) pipEvent('pip-pause-call', { by: frames() }); return origPause.apply(this, arguments); };
    ['requestFullscreen', 'webkitRequestFullscreen', 'webkitEnterFullscreen'].forEach(function (n) {
      [Element.prototype, HTMLVideoElement.prototype].forEach(function (pr) { var f = pr[n]; if (typeof f !== 'function' || f.__tv) return; var w = function () { if (pipAt) pipEvent('pip-fullscreen-call', { api: n }); return f.apply(this, arguments); }; w.__tv = 1; pr[n] = w; });
    });
    document.addEventListener('fullscreenchange', function () { if (pipAt) pipEvent('pip-fullscreenchange', { on: !!document.fullscreenElement }); }, true);
  } catch (e) { /* diagnostics only */ }
  function pipWatch(on) {
    if (on && !pipAt) {
      var now = Date.now(), pausedAgo = lastPauseAt ? now - lastPauseAt : -1;
      pipAt = now; pipResumed = false;
      pipEvent('pip-enter', { pausedAgo: pausedAgo, hiddenAgo: lastHiddenAt ? now - lastHiddenAt : -1, resizedAgo: lastResizeAt ? now - lastResizeAt : -1 });
      var v0 = activeVideo();
      if (v0 && v0.paused && !v0.ended && pausedAgo >= 0 && pausedAgo < 3000) { pipResumed = true; var p0 = v0.play(); if (p0 && p0.catch) p0.catch(function () {}); pipEvent('pip-resumed', { before: true }); }
      setTimeout(function () { if (pipAt) pipEvent('pip-check', {}); }, 1500);
    }
    if (!on && pipAt) { pipEvent('pip-leave', { secs: Math.round((Date.now() - pipAt) / 1000) }); pipAt = 0; }
  }
  // the Short on screen: Shorts keep their neighbours loaded as extra <video>s, and the first one in the page is often not the visible one
  function activeVideo() {
    var all = document.querySelectorAll('video');
    if (all.length < 2) return all[0] || null;
    var best = null, bs = -1;
    for (var i = 0; i < all.length; i++) {
      var r = all[i].getBoundingClientRect();
      var a = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
      var sc = a + (!all[i].paused && !all[i].ended ? 1 : 0);
      if (sc > bs) { best = all[i]; bs = sc; }
    }
    return best;
  }
  window.__tvPlayPause = function () {
    var v = activeVideo();
    window.__tvPlayPauseAt = Date.now(); // tells the Shorts script this pause is the person's
    if (v) { if (v.paused) v.play(); else v.pause(); }
  };
  // The previous/next buttons of picture in picture on a Short: scroll YouTube's Shorts list by one Short, as a swipe does. The list is the nearest
  // scrolling box around the Short that plays (its tag names are YouTube's and change, so it is found by what it does, not by name); the page itself
  // is the fallback. Reported as an event (how it scrolled, never what) so a diagnostics report can say whether it works on the real page.
  window.__tvShortsStep = function (dir) {
    // the app's Shorts module knows YouTube's own ways to change Short (keyboard, swipe, the lined-up next id); scrolling is the old fallback
    if (window.__tvShortsGo && location.pathname.indexOf('/shorts') === 0) return window.__tvShortsGo(dir);
    var v = activeVideo(), how = 'none';
    try {
      var el = v ? v.parentElement : null;
      while (el && el !== document.body) {
        var cs = getComputedStyle(el);
        if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 10) break;
        el = el.parentElement;
      }
      window.__tvPlayPauseAt = Date.now(); // a step is the person's doing: the Shorts script must not fight it
      if (el && el !== document.body) { el.scrollBy({ top: dir * el.clientHeight, behavior: 'smooth' }); how = 'box'; }
      else { window.scrollBy({ top: dir * innerHeight, behavior: 'smooth' }); how = 'page'; }
    } catch (e) { how = 'error'; }
    try { if (window.TVBridge && window.TVBridge.event) window.TVBridge.event(JSON.stringify({ e: 'pip-step', dir: dir > 0 ? 'next' : 'prev', how: how, shorts: location.pathname.indexOf('/shorts') === 0, pip: document.documentElement.classList.contains('tv-pip') })); } catch (err) { /* ignore */ }
    // the next Short's video becomes the one marked for picture in picture once it is in view
    if (document.documentElement.classList.contains('tv-pip')) setTimeout(function () { window.__tvPip(true); }, 700);
    return how;
  };
  var lastPlayback = '';
  function playback() {
    var v = activeVideo(), playing = !!v && !v.paused && !v.ended && v.readyState > 2;
    var msg = playing + ':' + (v ? v.videoWidth + 'x' + v.videoHeight : '');
    if (msg === lastPlayback) return;
    try { if (window.TVBridge && window.TVBridge.playback) { window.TVBridge.playback(playing, v ? v.videoWidth | 0 : 0, v ? v.videoHeight | 0 : 0); lastPlayback = msg; } } catch (e) { /* try again */ }
  }
  ['playing', 'pause', 'ended', 'emptied', 'loadedmetadata', 'resize'].forEach(function (t) { document.addEventListener(t, playback, true); });
  setInterval(playback, 1000);

  // What the page's DOM looks like, as counts and tag names only (no text), for the opt-in diagnostics report.
  var PROBE = ['ytm-pivot-bar-renderer', 'video', 'ytm-reel-player-renderer', '.ytp-caption-segment', 'ytm-slim-video-metadata-section-renderer', 'ytm-slim-owner-renderer', 'ytm-video-with-context-renderer', 'ytm-rich-item-renderer', '.ytp-fullscreen-button', 'ytm-compact-video-renderer', '.ad-showing', 'ytm-promoted-sparkles-web-renderer', 'ytm-mobile-topbar-renderer', 'ytm-chip-cloud-renderer', 'ytm-reel-shelf-renderer', 'ytm-shorts-lockup-view-model', '.yt-spec-button-shape-next', '.ytp-large-play-button', 'ytm-comments-entry-point-header-renderer', 'ytm-item-section-renderer', 'ytm-search', '.caption-window'];
  // Which of YouTube's colour variables exist (names only), and which kinds of element still paint a colour that is not the app's theme.
  function specVars() {
    var out = [], cs = getComputedStyle(document.documentElement);
    for (var i = 0; i < cs.length && out.length < 150; i++) if (cs[i].indexOf('--yt-spec-') === 0) out.push(cs[i].slice(10));
    return out;
  }
  function unthemed() {
    var l = window.__tvLookData, t = l && l.page === 'app' && l.theme, res = {};
    if (!t || !document.body) return res;
    var ok = {}, keys = ['bg', 'surface', 'raised', 'fg', 'accent', 'line'];
    for (var k = 0; k < keys.length; k++) { var n = parseInt(t[keys[k]].slice(1), 16); ok['rgb(' + (n >> 16) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ')'] = 1; }
    var els = document.body.getElementsByTagName('*'), seen = 0;
    for (var i = 0; i < els.length && i < 2500 && seen < 600; i++) {
      var bg = getComputedStyle(els[i]).backgroundColor;
      if (!bg || bg === 'transparent' || bg.indexOf('rgba') === 0 || ok[bg]) continue;
      seen++;
      var tag = els[i].tagName.toLowerCase(); if (tag.indexOf('-') < 0) tag = (els[i].parentElement ? els[i].parentElement.tagName.toLowerCase() + '>' : '') + tag;
      res[tag] = (res[tag] || 0) + 1;
    }
    return res;
  }
  var lastProbe = '', probes = {};
  function pageKind() { var p = location.pathname; return p === '/' ? 'home' : p.indexOf('/shorts') === 0 ? 'shorts' : p.indexOf('/watch') === 0 ? 'watch' : p.indexOf('/results') === 0 ? 'search' : p.indexOf('/feed/subscriptions') === 0 ? 'subscriptions' : p.indexOf('/feed') === 0 ? 'library' : (p.indexOf('/@') === 0 || p.indexOf('/channel') === 0) ? 'channel' : 'other'; }
  function busy() { var v = activeVideo(); return document.documentElement.classList.contains('tv-pip') || (!!v && !v.paused && !v.ended); }
  function probe() {
    if (busy()) return; // the probe reads styles across the page, which can make a playing video stutter; it waits for a pause
    try {
      var counts = {}, i;
      for (i = 0; i < PROBE.length; i++) counts[PROBE[i]] = document.querySelectorAll(PROBE[i]).length;
      var tags = {}, all = document.body ? document.body.getElementsByTagName('*') : [], n = 0;
      for (i = 0; i < all.length && n < 150; i++) { var t = all[i].tagName.toLowerCase(); if (t.indexOf('-') > 0) { if (!tags[t]) n++; tags[t] = (tags[t] || 0) + 1; } }
      var path = location.pathname.replace(/[A-Za-z0-9_-]{8,}/g, '*');
      var out = JSON.stringify({ path: path, counts: counts, tags: tags, look: window.__tvLookInfo ? window.__tvLookInfo() : null, specVars: specVars(), unthemed: unthemed(), flags: { ytInitialPlayerResponse: !!window.ytInitialPlayerResponse, tvVideos: !!(document.documentElement && document.documentElement.getAttribute('data-tv-videos')), tvNative: true } });
      probes[pageKind()] = JSON.parse(out);
      var allJson = JSON.stringify(probes);
      if (allJson === lastProbe) return;
      if (window.TVBridge && window.TVBridge.probe) { window.TVBridge.probe(allJson); lastProbe = allJson; }
    } catch (e) { /* diagnostics must never break the page */ }
  }
  setInterval(probe, 15000);
  window.addEventListener('load', function () { setTimeout(probe, 2500); });

  // ---- Diagnostics recipe: what the report measures is DATA (a small JSON file in the project's repository, fetched by the settings page when the
  // person has diagnostics on and handed to the app), so it can change without a new app. It can only count, list tag/attribute NAMES, read host
  // names of picture addresses, read a few layout numbers and describe the SHAPE (key names) of YouTube's data. It never runs code from the file.
  var recipe = null, recipeOut = {};
  var WORD = /^[a-z][a-zA-Z]{2,39}\d{0,2}$/;
  function wordOk(k) { if (!WORD.test(k)) return false; if ((k.length === 11 || k.length === 24) && (k.match(/[A-Z]/g) || []).length >= 3) return false; return true; }
  var ENUM_OK = /^(SHORTS|LIVE|UPCOMING|DEFAULT|NORMAL|DISABLED|ENABLED|TRUE|FALSE|UNKNOWN|NONE)$|^(BADGE|ICON|STYLE|SIZE|LAYOUT|TYPE|OVERLAY|THUMBNAIL|WATCH|TEXT|BUTTON|RENDERER|WEB|MOBILE|DESKTOP|GENERAL|NAVIGATION|PAGE|VIDEO|CONTINUATION|FEED|ENGAGEMENT|ELEMENTS|YT)(_[A-Z]{2,14}){1,5}$/;
  function shapeOf(v, depth, budget) {
    if (budget.n-- <= 0) return '…';
    if (v === null) return 'null';
    var t = typeof v;
    // only YouTube's own enum words are kept (a title, a name or an id in capitals must never get through); every other string is just 'str'
    if (t === 'string') return ENUM_OK.test(v) ? v : 'str';
    if (t === 'number') return 'num';
    if (t === 'boolean') return 'bool';
    if (t !== 'object') return t;
    if (depth <= 0) return Array.isArray(v) ? '[…]' : '{…}';
    if (Array.isArray(v)) {
      var merged = {}, any = false, kinds = {};
      for (var i = 0; i < Math.min(v.length, 4); i++) {
        var it = v[i];
        if (it && typeof it === 'object' && !Array.isArray(it)) { for (var k in it) { if (wordOk(k) && !merged[k]) merged[k] = it[k]; } any = true; } else kinds[typeof it] = 1;
      }
      return { '[]': v.length, of: any ? shapeOf(merged, depth - 1, budget) : Object.keys(kinds).join('|') || 'empty' };
    }
    var out = {}, n = 0;
    for (var key in v) {
      if (!Object.prototype.hasOwnProperty.call(v, key) || !wordOk(key)) continue;
      if (n++ >= 28) { out['…'] = 'more'; break; }
      out[key] = shapeOf(v[key], depth - 1, budget);
    }
    return out;
  }
  function safeNum(n) { return Math.round(n * 10) / 10; }
  function measure(pr) {
    var sel = String(pr.selector || '');
    if (pr.measure === 'shape') {
      var all = window.__tvShapes ? window.__tvShapes() : {}, src = all[pr.data || kindOfPage()] || all.initial;
      return src ? JSON.stringify(shapeOf(src, Math.min(pr.depth || 7, 10), { n: 1600 })).slice(0, 14000) : 'none';
    }
    if (pr.measure === 'feed') {
      // the app's own Home: what feed-collect.ts made of this page's data (counts and renderer names only)
      return window.__tvFeedInfo ? window.__tvFeedInfo(pr.data || kindOfPage()) : 'none';
    }
    if (pr.measure === 'videos') {
      var vs = document.querySelectorAll('video'), res = [];
      for (var i = 0; i < vs.length && i < 8; i++) { var r = vs[i].getBoundingClientRect(); res.push({ paused: vs[i].paused, ready: vs[i].readyState, muted: vs[i].muted, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), active: vs[i] === activeVideo(), pipMarked: vs[i].hasAttribute('data-tv-pip') }); }
      return res;
    }
    if (!sel || sel.length > 400) return null;
    var list = document.querySelectorAll(sel), n = list.length, m = pr.measure || 'count';
    if (m === 'count') return n;
    var first = list[0], out = {}, i2;
    if (m === 'tags') { for (i2 = 0; i2 < n && i2 < 400; i2++) { var tg = list[i2].tagName.toLowerCase(); out[tg] = (out[tg] || 0) + 1; } return out; }
    if (m === 'attrNames') { for (i2 = 0; i2 < n && i2 < 60; i2++) { var at = list[i2].attributes; for (var a = 0; a < at.length; a++) if (/^[a-z][a-z0-9-]{0,40}$/.test(at[a].name)) out[at[a].name] = (out[at[a].name] || 0) + 1; } return out; }
    if (m === 'srcHost') { for (i2 = 0; i2 < n && i2 < 80; i2++) { var src2 = list[i2].currentSrc || list[i2].src || ''; var h = /^https:\/\/([a-z0-9.-]{3,60})\//.exec(src2); var key = h ? h[1] : (src2 ? 'other' : 'none'); out[key] = (out[key] || 0) + 1; } return out; }
    if (m === 'rect') { if (!first) return null; var rr = first.getBoundingClientRect(); return { x: Math.round(rr.left), y: Math.round(rr.top), w: Math.round(rr.width), h: Math.round(rr.height), vw: innerWidth, vh: innerHeight }; }
    if (m === 'style') {
      if (!first) return null; var cs = getComputedStyle(first), props = (pr.props || []).slice(0, 12);
      for (i2 = 0; i2 < props.length; i2++) { var pn = String(props[i2]); if (!/^[a-z-]{3,30}$/.test(pn)) continue; var val = cs.getPropertyValue(pn); out[pn] = /^(rgba?\([\d., ]+\)|-?[\d.]+(px|%|em)?|[a-z-]{1,24})$/.test(val) ? val : 'other'; }
      return out;
    }
    return null;
  }
  function kindOfPage() { return pageKind(); }
  function runRecipe() {
    if (!recipe || !recipe.probes) return;
    var kind = pageKind(), res = {}, i;
    try {
      for (i = 0; i < recipe.probes.length && i < 40; i++) {
        var pr = recipe.probes[i];
        if (!pr || typeof pr.id !== 'string' || !/^[a-z][a-zA-Z0-9-]{0,40}$/.test(pr.id)) continue;
        if (pr.pages && pr.pages.indexOf(kind) < 0) continue;
        res[pr.id] = measure(pr);
      }
    } catch (e) { res.error = 'probe-failed'; }
    recipeOut[kind] = { v: recipe.version | 0, results: res };
    var all = JSON.parse(JSON.stringify(probes));
    for (var k in recipeOut) { all[k] = all[k] || { path: k, counts: {} }; all[k].recipe = recipeOut[k]; }
    var json = JSON.stringify(all);
    if (json !== lastProbe && window.TVBridge && window.TVBridge.probe) { try { window.TVBridge.probe(json); lastProbe = json; } catch (e) { /* later */ } }
  }
  window.__tvRecipe = function (r) {
    try { recipe = typeof r === 'string' ? JSON.parse(r) : r; } catch (e) { recipe = null; }
    recipeOut = {};
    setTimeout(runRecipe, 300);
  };
  if (window.__TV_RECIPE) window.__tvRecipe(window.__TV_RECIPE);
  setInterval(runRecipe, 8000);
  window.addEventListener('load', function () { setTimeout(runRecipe, 3000); });
  document.addEventListener('yt-navigate-finish', function () { setTimeout(runRecipe, 1500); }, true);

  // A video that flips between playing and paused over and over (the Shorts-in-PiP problem): one event with what was true at the time.
  var flipTimes = [], lastFlipReport = 0;
  ['play', 'pause'].forEach(function (t) {
    document.addEventListener(t, function (e) {
      var now = Date.now(), el = e.target;
      if (!el || el.tagName !== 'VIDEO') return;
      flipTimes.push(now); while (flipTimes.length && now - flipTimes[0] > 5000) flipTimes.shift();
      if (flipTimes.length >= 6 && now - lastFlipReport > 10000) {
        lastFlipReport = now;
        var r = el.getBoundingClientRect();
        try { if (window.TVBridge && window.TVBridge.event) window.TVBridge.event(JSON.stringify({ e: 'play-pause-flips', n: flipTimes.length, pip: document.documentElement.classList.contains('tv-pip'), active: el === activeVideo(), videos: document.querySelectorAll('video').length, shorts: location.pathname.indexOf('/shorts') === 0, userPause: Date.now() - (window.__tvPlayPauseAt || 0) < 5000, w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), visibility: document.visibilityState })); } catch (err) { /* ignore */ }
      }
    }, true);
  });

  var last = '';
  function report() {
    var p = location.pathname;
    if (p === last) return;
    try { if (window.TVBridge && window.TVBridge.nav) { window.TVBridge.nav(p); last = p; } } catch (e) { /* the app may not be ready yet: try again */ }
  }
  setInterval(report, 700);
  window.addEventListener('popstate', report);
  document.addEventListener('yt-navigate-finish', report);
  report();
})();
