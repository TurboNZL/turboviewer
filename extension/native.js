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
