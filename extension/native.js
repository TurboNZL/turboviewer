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
    document.documentElement.classList.toggle('tv-pip', !!on);
    if (!document.getElementById('tv-pip-css')) {
      var st = document.createElement('style'); st.id = 'tv-pip-css';
      st.textContent = 'html.tv-pip video{position:fixed!important;left:0!important;top:0!important;width:100vw!important;height:100vh!important;z-index:2147483647!important;object-fit:contain!important;background:#000!important}html.tv-pip body{overflow:hidden!important}';
      (document.head || document.documentElement).appendChild(st);
    }
  };
  window.__tvPlayPause = function () {
    var v = document.querySelector('video');
    if (v) { if (v.paused) v.play(); else v.pause(); }
  };
  var lastPlayback = '';
  function playback() {
    var v = document.querySelector('video'), playing = !!v && !v.paused && !v.ended && v.readyState > 2;
    var msg = playing + ':' + (v ? v.videoWidth + 'x' + v.videoHeight : '');
    if (msg === lastPlayback) return;
    try { if (window.TVBridge && window.TVBridge.playback) { window.TVBridge.playback(playing, v ? v.videoWidth | 0 : 0, v ? v.videoHeight | 0 : 0); lastPlayback = msg; } } catch (e) { /* try again */ }
  }
  ['playing', 'pause', 'ended', 'emptied', 'loadedmetadata', 'resize'].forEach(function (t) { document.addEventListener(t, playback, true); });
  setInterval(playback, 1000);

  // Looks: caption styling and an optional page theme, from the app's settings (`__tvLook(look)`). The page's own variables are overridden, so this is best effort.
  var HEX = /^#[0-9a-fA-F]{6}$/;
  function rgba(hex, a) { var n = parseInt(hex.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }
  window.__tvLookCss = function (look) {
    var css = '', c = look && look.captions, t = look && look.page;
    if (c) {
      var edge = { none: 'none', shadow: '0 1px 3px #000,0 0 6px #000', outline: '-1px -1px 0 #000,1px -1px 0 #000,-1px 1px 0 #000,1px 1px 0 #000' }[c.edge] || 'none';
      var fam = { default: 'inherit', sans: 'Roboto,Arial,sans-serif', serif: 'Georgia,serif', mono: '"Courier New",monospace', casual: '"Comic Sans MS",cursive' }[c.font] || 'inherit';
      var fg = HEX.test(c.color) ? c.color : '#ffffff', bg = HEX.test(c.bg) ? c.bg : '#000000';
      var op = Math.max(0, Math.min(1, (c.bgOpacity == null ? 75 : c.bgOpacity) / 100));
      var size = Math.max(50, Math.min(300, c.size || 100));
      css += '.ytp-caption-segment,.caption-visual-line .ytp-caption-segment{color:' + fg + '!important;background-color:' + rgba(bg, op) + '!important;text-shadow:' + edge + '!important;font-family:' + fam + '!important;font-size:' + size + '%!important}';
    }
    if (t && t.mode && t.mode !== 'off') {
      var black = t.mode === 'black', acc = HEX.test(t.accent) ? t.accent : '#ff4fb8';
      var base = black ? '#000000' : '#15151a', raised = black ? '#0a0a0c' : '#1f1f26', text = '#f2f2f5', sub = '#a8a8b4';
      css += 'html,html[dark],:root{--yt-spec-base-background:' + base + '!important;--yt-spec-raised-background:' + raised + '!important;--yt-spec-menu-background:' + raised + '!important;--yt-spec-general-background-a:' + base + '!important;--yt-spec-general-background-b:' + raised + '!important;--yt-spec-general-background-c:' + raised + '!important;--yt-spec-text-primary:' + text + '!important;--yt-spec-text-secondary:' + sub + '!important;--yt-spec-call-to-action:' + acc + '!important;--yt-spec-themed-blue:' + acc + '!important;--yt-spec-static-brand-red:' + acc + '!important;--yt-spec-brand-icon-active:' + acc + '!important;--yt-spec-brand-link-text:' + acc + '!important}body{background:' + base + '!important}';
    }
    return css;
  };
  window.__tvLook = function (look) {
    window.__tvLookData = look;
    var host = document.head || document.documentElement; if (!host) return;
    var st = document.getElementById('tv-look-css');
    if (!st) { st = document.createElement('style'); st.id = 'tv-look-css'; host.appendChild(st); }
    st.textContent = window.__tvLookCss(look);
  };
  if (window.__TV_LOOK) {
    window.__tvLook(window.__TV_LOOK);
    document.addEventListener('DOMContentLoaded', function () { window.__tvLook(window.__TV_LOOK); });
  }

  // What the page's DOM looks like, as counts and tag names only (no text), for the opt-in diagnostics report.
  var PROBE = ['ytm-pivot-bar-renderer', 'video', 'ytm-reel-player-renderer', '.ytp-caption-segment', 'ytm-slim-video-metadata-section-renderer', 'ytm-slim-owner-renderer', 'ytm-video-with-context-renderer', 'ytm-rich-item-renderer', '.ytp-fullscreen-button', 'ytm-compact-video-renderer', '.ad-showing', 'ytm-promoted-sparkles-web-renderer'];
  var lastProbe = '';
  function probe() {
    try {
      var counts = {}, i;
      for (i = 0; i < PROBE.length; i++) counts[PROBE[i]] = document.querySelectorAll(PROBE[i]).length;
      var tags = {}, all = document.body ? document.body.getElementsByTagName('*') : [], n = 0;
      for (i = 0; i < all.length && n < 60; i++) { var t = all[i].tagName.toLowerCase(); if ((t.indexOf('ytm-') === 0 || t.indexOf('ytd-') === 0) && !tags[t]) { tags[t] = 1; n++; } }
      var path = location.pathname.replace(/[A-Za-z0-9_-]{8,}/g, '*');
      var out = JSON.stringify({ path: path, counts: counts, tags: Object.keys(tags), flags: { ytInitialPlayerResponse: !!window.ytInitialPlayerResponse, tvVideos: !!(document.documentElement && document.documentElement.getAttribute('data-tv-videos')), tvNative: true } });
      if (out === lastProbe) return;
      if (window.TVBridge && window.TVBridge.probe) { window.TVBridge.probe(out); lastProbe = out; }
    } catch (e) { /* diagnostics must never break the page */ }
  }
  setInterval(probe, 8000);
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
