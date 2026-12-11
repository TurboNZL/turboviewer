/*
 * The page's half of ad blocking in the TurboViewer app. Copied from TurboBox's session.js (section "ad blocking, the page's half"
 * and the YouTube ad-data pruning), without the rest of that file. The app blocks requests natively (FilterEngine, the uBlock
 * Origin / EasyList lists) and sends the selectors to hide; this hides them, and removes the ad lists from YouTube's player data
 * (what uBlock's json-prune does), so the page has no ad to play. The contract with AdBlock.hidingScript is
 * `window.__turbobox.hide([...selectors])`; the name is kept so the Java file stays identical to TurboBox's.
 */
(function () {
  'use strict';
  if (window.__turboboxAds) return;
  window.__turboboxAds = true;
  var T = window.__turbobox = window.__turbobox || {};

  var hideSheet = null;
  T.hide = function (selectors) {
    if (!selectors || !selectors.length) return;
    if (!hideSheet) {
      var st = document.createElement('style');
      st.setAttribute('data-turboviewer', 'ads');
      (document.head || document.documentElement).appendChild(st);
      hideSheet = st;
    }
    var css = '';
    for (var i = 0; i < selectors.length; i += 100) {
      var chunk = selectors.slice(i, i + 100);
      try { document.createDocumentFragment().querySelector(chunk.join(',')); css += chunk.join(',') + '{display:none!important}\n'; }
      catch (e) {
        chunk.forEach(function (s) {
          try { document.createDocumentFragment().querySelector(s); css += s + '{display:none!important}\n'; } catch (x) { /* not understood here */ }
        });
      }
    }
    hideSheet.textContent = css;
  };

  // YouTube ships its ads inside the player data it fetches, and the page plays whatever is listed. Removing those lists leaves the video alone.
  var AD_KEYS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams'];
  function prune(o) {
    if (!o || typeof o !== 'object') return o;
    var pr = o.playerResponse && typeof o.playerResponse === 'object' ? o.playerResponse : o;
    if (pr && (pr.streamingData || pr.playabilityStatus || pr.videoDetails)) AD_KEYS.forEach(function (k) { if (k in pr) { try { delete pr[k]; } catch (e) { pr[k] = undefined; } } });
    return o;
  }
  T.prune = prune;
  if (/(^|\.)youtube\.com$/.test(location.hostname)) {
    var parse = JSON.parse;
    JSON.parse = function () { return prune(parse.apply(this, arguments)); };
    var rjson = window.Response && Response.prototype.json;
    if (rjson) Response.prototype.json = function () { return rjson.apply(this, arguments).then(prune); };
    var initial;
    try {
      Object.defineProperty(window, 'ytInitialPlayerResponse', { configurable: true, get: function () { return initial; }, set: function (v) { initial = prune(v); } });
    } catch (e) { /* the page defined it first */ }
  }
})();
