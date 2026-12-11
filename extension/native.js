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
    location.assign(path);
    return 'assign';
  };

  // Picture in picture: the app asks the page to show only the video while its window is small.
  window.__tvPip = function (on) {
    var root = document.documentElement;
    if (!document.getElementById('tv-pip-css')) {
      var st = document.createElement('style'); st.id = 'tv-pip-css';
      // One rule on <body> instead of one on every element: `visibility` is inherited, so everything under body is hidden and only the video
      // (which sets its own) shows. A `body *` rule made the browser restyle the whole Shorts reel each time the window changed size.
      st.textContent = 'html.tv-pip,html.tv-pip body{background:#000!important;overflow:hidden!important}html.tv-pip body{visibility:hidden!important}html.tv-pip video{visibility:visible!important;position:fixed!important;left:0!important;top:0!important;width:100vw!important;height:100vh!important;z-index:2147483647!important;object-fit:contain!important;background:#000!important;transform:none!important}';
      (document.head || root).appendChild(st);
    }
    root.classList.toggle('tv-pip', !!on);
    // YouTube lays its player out for the window size it saw last; while the window was the small PiP one it fitted itself to that and
    // does not look again when the full size comes back. Tell it the size changed, now and once the window has settled.
    var nudge = function () { try { window.dispatchEvent(new Event('resize')); } catch (e) { /* ignore */ } };
    nudge(); setTimeout(nudge, 200); setTimeout(nudge, 700);
    if (!on && window.__TV_LOOK && window.__tvLook) setTimeout(function () { window.__tvLook(window.__TV_LOOK); }, 300);
  };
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
