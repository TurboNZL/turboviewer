/*
 * Runs in the PAGE's own context on youtube.com (a content script with world MAIN in the extension; injected by the app on Android).
 * YouTube hands the player a "player response" for every video it plays, with videoDetails: the video id, title, channel name, channel id,
 * length and whether it is live. That is the same data on desktop, on the mobile site and for Shorts, and it does not depend on how the
 * page is laid out, which is what breaks DOM scraping. This notes every such object it sees (in JSON.parse, in fetch()'s response.json(),
 * and in the page's initial data) and publishes the last few on <html data-tv-videos>, a DOM attribute the recorder (which may live in an
 * isolated world) can read. It changes nothing on the page and sends nothing anywhere.
 */
(function () {
  'use strict';
  if (window.__tvMeta) return;
  window.__tvMeta = true;
  var cache = {}, order = [], dirty = false;

  function details(o) {
    if (!o || typeof o !== 'object') return null;
    var d = o.videoDetails || (o.playerResponse && typeof o.playerResponse === 'object' ? o.playerResponse.videoDetails : null);
    return d && typeof d === 'object' && typeof d.videoId === 'string' && d.videoId ? d : null;
  }
  function note(o) {
    var d = details(o);
    if (!d) return;
    var id = d.videoId;
    var pr = o.videoDetails ? o : o.playerResponse, mf = pr && pr.microformat && pr.microformat.playerMicroformatRenderer;
    var next = {
      title: String(d.title || ''), channel: String(d.author || ''), channelId: typeof d.channelId === 'string' ? d.channelId : '',
      length: parseInt(d.lengthSeconds, 10) || 0, live: !!d.isLive,
      // for the app's own Shorts screen: the counts YouTube gives with the video (digits only)
      views: mf && /^\d+$/.test(String(mf.viewCount || '')) ? String(mf.viewCount) : (/^\d+$/.test(String(d.viewCount || '')) ? String(d.viewCount) : ''),
      likes: mf && /^\d+$/.test(String(mf.likeCount || '')) ? String(mf.likeCount) : '',
      // for the app's own video screen: the description (cut) and the publishing day
      desc: typeof d.shortDescription === 'string' ? d.shortDescription.slice(0, 3000) : '',
      date: mf && /^\d{4}-\d{2}-\d{2}/.test(String(mf.publishDate || '')) ? String(mf.publishDate).slice(0, 10) : ''
    };
    var old = cache[id];
    if (old && old.title === next.title && old.channel === next.channel && old.channelId === next.channelId && old.length === next.length && old.live === next.live && old.views === next.views && old.likes === next.likes && old.desc === next.desc && old.date === next.date) return;
    if (!old) { order.push(id); if (order.length > 24) delete cache[order.shift()]; }
    cache[id] = next;
    dirty = true;
    publish();
  }
  function publish() {
    var root = document.documentElement;
    if (!root) return; // very early: the interval below publishes later
    try { root.setAttribute('data-tv-videos', JSON.stringify(cache)); dirty = false; } catch (e) { /* ignore */ }
  }

  // The latest YouTube data response per kind of page, kept only so a diagnostics recipe can describe its SHAPE (key names, never values).
  var shapes = {}, shapeKeys = ['contents', 'onResponseReceivedActions', 'continuationContents', 'responseContext', 'playerResponse', 'frameworkUpdates'];
  function kindNow() { var p = location.pathname; return p === '/' ? 'home' : p.indexOf('/shorts') === 0 ? 'shorts' : p.indexOf('/watch') === 0 ? 'watch' : p.indexOf('/results') === 0 ? 'search' : p.indexOf('/feed/subscriptions') === 0 ? 'subscriptions' : p.indexOf('/feed') === 0 ? 'library' : (p.indexOf('/@') === 0 || p.indexOf('/channel') === 0) ? 'channel' : 'other'; }
  // The Shorts lined up after the first one come in one answer that holds the next one's own data somewhere inside it
  function inner(o) {
    var stack = [o], n = 0;
    while (stack.length && n++ < 4000) { var x = stack.pop(); if (x !== o && !Array.isArray(x) && x.videoDetails) { note(x); continue; } for (var k in x) { var v = x[k]; if (v && typeof v === 'object') stack.push(v); } }
  }
  function keep(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return;
    if (o.entries && !o.videoDetails) inner(o);
    if (o.contents || o.onResponseReceivedActions || o.continuationContents || o.header) { try { picsIn(o); } catch (e) { /* ignore */ } }
    if (window.__tvAnySeen) { try { window.__tvAnySeen(o); } catch (e) { /* ignore */ } }
    for (var i = 0; i < shapeKeys.length; i++) if (o[shapeKeys[i]] !== undefined) { shapes[kindNow()] = o; feed(o); return; }
  }
  // The Android app's own Home: every data response also goes to the feed collector (content-android's feed-collect.ts), which turns
  // the feed pages' cards into the app's list. It may not have started yet: the first few wait here.
  var feedSource = 'parse';
  function feed(o) {
    if (window.__tvFeedSeen) { window.__tvFeedSeen(o, feedSource); return; }
    if (feedWait < 0) return;
    var q = window.__tvFeedPending = window.__tvFeedPending || [];
    if (q.length < 8) q.push([o, feedSource]);
  }
  // in the browser extension nobody collects: let go of the waiting responses after a while
  var feedWait = setTimeout(function () { if (!window.__tvFeedSeen) { window.__tvFeedPending = []; feedWait = -1; } }, 20000);
  window.__tvShapes = function () { var out = {}; for (var k in shapes) out[k] = shapes[k]; if (window.ytInitialData && !out.initial) out.initial = window.ytInitialData; return out; };

  // Channel pictures by channel id (owner, round 13: watch history had none). YouTube's data puts a channel's picture next to a link
  // to the channel (videoOwnerRenderer, channelThumbnailWithLinkRenderer, the Shorts header, …). Only yt3 picture addresses are kept;
  // the recorder looks up the watch's channel id here. Bounded walk so a big response never stalls the page.
  var pics = {}, picOrder = [], picsDirty = false;
  function yt3(t) {
    var list = t && t.thumbnails; if (!list || !list.length) return '';
    var u = String(list[list.length - 1].url || ''); if (u.indexOf('//') === 0) u = 'https:' + u;
    return /^https:\/\/yt3\.(ggpht|googleusercontent)\.com\//.test(u) ? u : '';
  }
  function browseId(e) { var b = e && (e.browseEndpoint || (e.navigationEndpoint && e.navigationEndpoint.browseEndpoint)); var id = b && b.browseId; return typeof id === 'string' && /^UC[\w-]{22}$/.test(id) ? id : ''; }
  function picsIn(o) {
    var stack = [o], n = 0;
    while (stack.length && n++ < 60000) {
      var x = stack.pop(); if (!x || typeof x !== 'object') continue;
      if (Array.isArray(x)) { for (var i = 0; i < x.length; i++) stack.push(x[i]); continue; }
      var t = x.thumbnail || x.channelThumbnail || x.avatar, id = browseId(x.navigationEndpoint) || browseId(x.channelNavigationEndpoint) || browseId(x.endpoint);
      if (t && id) { var u = yt3(t) || yt3(t.image) ; if (u && pics[id] !== u) { if (!pics[id]) { picOrder.push(id); if (picOrder.length > 400) delete pics[picOrder.shift()]; } pics[id] = u; picsDirty = true; } }
      for (var k in x) { var v = x[k]; if (v && typeof v === 'object') stack.push(v); }
    }
    if (picsDirty && document.documentElement) { try { document.documentElement.setAttribute('data-tv-avatars', JSON.stringify(pics)); picsDirty = false; } catch (e) { /* ignore */ } }
  }

  var parse = JSON.parse;
  JSON.parse = function () { var r = parse.apply(this, arguments); try { note(r); keep(r); } catch (e) { /* never break the page */ } return r; };
  var rjson = window.Response && Response.prototype.json;
  if (rjson) Response.prototype.json = function () { return rjson.apply(this, arguments).then(function (o) { try { note(o); feedSource = 'fetch'; keep(o); } catch (e) { /* ignore */ } feedSource = 'parse'; return o; }); };


  // ---- the bridge for scripts in an isolated world (the extension's content scripts) ----
  // YouTube's player API (getAvailableQualityLevels, setPlaybackQuality, toggleSubtitles, unMute...) is made of functions YouTube puts on the player
  // element in THIS world; a content script sees the same element without them (why quality and captions did nothing on youtube.com). It asks here with
  // a 'tv-main' event whose detail is a JSON string, and reads the answer from <html data-tv-player>. The Android app runs its scripts in this world and
  // calls the player directly. Also: moving to another YouTube page without loading a new document (the page's own navigation).
  var PLAYER_CALLS = { setPlaybackQualityRange: 1, setPlaybackQuality: 1, toggleSubtitles: 1, unMute: 1, setVolume: 1, playVideo: 1, pauseVideo: 1, seekTo: 1 };
  function player() { return document.querySelector('#movie_player') || document.querySelector('.html5-video-player'); }
  function endpointFor(url) {
    var u; try { u = new URL(url, location.origin); } catch (e) { return null; }
    if (u.origin !== location.origin) return null;
    var p = u.pathname, v = u.searchParams.get('v'), s = /^\/shorts\/([\w-]{6,20})$/.exec(p);
    var meta = function (type, ve, api) { var m = { url: p + u.search, webPageType: type, rootVe: ve }; if (api) m.apiUrl = api; return { webCommandMetadata: m }; };
    if (p === '/watch' && v && /^[\w-]{6,20}$/.test(v)) return { commandMetadata: meta('WEB_PAGE_TYPE_WATCH', 3832), watchEndpoint: { videoId: v } };
    if (s) return { commandMetadata: meta('WEB_PAGE_TYPE_SHORTS', 37414), reelWatchEndpoint: { videoId: s[1] } };
    if (p === '/') return { commandMetadata: meta('WEB_PAGE_TYPE_BROWSE', 3854, '/youtubei/v1/browse'), browseEndpoint: { browseId: 'FEwhat_to_watch' } };
    var ch = /^\/channel\/(UC[\w-]{20,24})$/.exec(p);
    if (ch) return { commandMetadata: meta('WEB_PAGE_TYPE_CHANNEL', 3611, '/youtubei/v1/browse'), browseEndpoint: { browseId: ch[1], canonicalBaseUrl: p } };
    if (p === '/feed/you') return { commandMetadata: meta('WEB_PAGE_TYPE_BROWSE', 3854, '/youtubei/v1/browse'), browseEndpoint: { browseId: 'FEyou' } };
    return null;
  }
  window.__tvSpaNav = function (url) {
    var ep = endpointFor(url), app = document.querySelector('ytd-app') || document.querySelector('ytm-app');
    if (!ep || !app) return false;
    try { app.dispatchEvent(new CustomEvent('yt-navigate', { bubbles: true, composed: true, detail: { endpoint: ep } })); return true; } catch (e) { return false; }
  };
  document.addEventListener('tv-main', function (e) {
    var c; try { c = JSON.parse(String(e.detail || '')); } catch (x) { return; }
    if (!c || typeof c !== 'object') return;
    var a = player(), out = {};
    try {
      if (c.a === 'call' && a && PLAYER_CALLS[c.m] && typeof a[c.m] === 'function') a[c.m].apply(a, Array.isArray(c.args) ? c.args.filter(function (x) { return typeof x === 'string' || typeof x === 'number'; }).slice(0, 2) : []);
      if (c.a === 'nav' && typeof c.url === 'string') out.nav = window.__tvSpaNav(c.url);
      // (round 23) the few settings YouTube's own API calls need (comments), for the extension's isolated world, which cannot see window.ytcfg
      if (c.a === 'cfg' && window.ytcfg && window.ytcfg.get) {
        var keys = ['INNERTUBE_API_KEY', 'INNERTUBE_CONTEXT', 'INNERTUBE_CONTEXT_CLIENT_NAME', 'INNERTUBE_CONTEXT_CLIENT_VERSION'], cfg = {};
        keys.forEach(function (k) { try { cfg[k] = window.ytcfg.get(k); } catch (x) { /* ignore */ } });
        document.documentElement.setAttribute('data-tv-cfg', JSON.stringify(cfg));
      }
      if (a) {
        out.api = typeof a.getAvailableQualityLevels === 'function';
        out.q = a.getPlaybackQuality ? String(a.getPlaybackQuality() || 'auto') : 'auto';
        out.qs = a.getAvailableQualityLevels ? (a.getAvailableQualityLevels() || []).filter(function (x) { return typeof x === 'string' && /^[a-z0-9]{2,12}$/.test(x); }).slice(0, 12) : [];
        out.cc = a.isSubtitlesOn ? !!a.isSubtitlesOn() : false;
      }
    } catch (x) { out.err = true; }
    try { var s = JSON.stringify(out), h = document.documentElement; if (h.getAttribute('data-tv-player') !== s) h.setAttribute('data-tv-player', s); } catch (x) { /* ignore */ }
  });

  var initialSeen = null;
  function initial() { try { note(window.ytInitialPlayerResponse); if (window.ytInitialData && window.ytInitialData !== initialSeen) { initialSeen = window.ytInitialData; picsIn(initialSeen); } } catch (e) { /* ignore */ } if (dirty) publish(); }
  document.addEventListener('yt-navigate-finish', initial, true);
  window.addEventListener('popstate', initial);
  setInterval(initial, 1000);
})();
