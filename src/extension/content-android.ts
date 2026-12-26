import { start } from './content.ts';
import { applyLook, captionInfo } from './page-look.ts';
import { lookDefaults, normalizeLook } from '../core/look.ts';

lookDefaults.ownPlayer = true; // the app's player is TurboViewer's unless the person switched it off
import { startShorts } from './shorts.ts';
import { startFeeds } from './feed-collect.ts';
import { startShortsPage } from './shorts-page.ts';
import { startActs } from './yt-acts.ts';
import { safePicture } from '../core/comments.ts';
import { subscribed } from './player-api.ts';
import type { Watch } from '../core/model.ts';

/**
 * The same recorder as the extension's content script, for the TurboViewer Android app: the app injects this bundle at document start
 * into its YouTube WebView. Watches go to the app through the `TVBridge` JavaScript interface (it may appear a moment after the page
 * starts, so sending retries), and the app stores them. The device name and the look are put in front of this script by the app.
 * It also puts the app's look on the page (`__tvLook`) and smooths out Shorts (shorts.ts), reporting what it did through `TVBridge.event`,
 * and collects the feed pages' cards for the app's own Home (feed-collect.ts, `TVBridge.feed`).
 */
declare global { interface Window { TVBridge?: { post(json: string): void; event?(json: string): void; feed?(page: string, json: string): void; actDone?(json: string): void; channel?(json: string): void }; __TV_DEVICE?: string; __TV_ACCOUNT?: string; __TV_LOOK?: unknown; __tvStarted?: boolean; __tvLook?: (l: unknown) => void; __tvLookInfo?: () => Record<string, number | boolean> } }

if (!window.__tvStarted) {
  window.__tvStarted = true;
  const queue: Watch[] = [];
  const flush = () => {
    while (queue.length && window.TVBridge) {
      try { window.TVBridge.post(JSON.stringify(queue[0])); queue.shift(); } catch { return; }
    }
  };
  setInterval(flush, 2000);
  start(document, (w) => { queue.push(window.__TV_ACCOUNT ? { ...w, account: window.__TV_ACCOUNT } : w); flush(); }, window.__TV_DEVICE ?? 'Phone');

  // the quality row in YouTube's own player menu (quality-menu.ts): the app keeps it as the default quality
  (window as unknown as { __tvSaveQuality?: (q: string) => void }).__tvSaveQuality = (q) => { try { (window.TVBridge as unknown as { setQuality?: (q: string) => void } | undefined)?.setQuality?.(q); } catch { /* an older app */ } };
  window.__tvLook = (l) => { (window as unknown as { __tvLookData: unknown }).__tvLookData = normalizeLook(l); applyLook(l); };
  window.__tvLookInfo = () => captionInfo();
  window.__tvLook(window.__TV_LOOK ?? null);

  const events: string[] = [];
  const sendEvents = () => { while (events.length && window.TVBridge?.event) { try { window.TVBridge.event(events[0]!); events.shift(); } catch { return; } } };
  setInterval(sendEvents, 2000);
  const ev = (e: Record<string, string | number | boolean>) => { if (events.length < 50) events.push(JSON.stringify(e)); sendEvents(); };
  startShorts(window, ev);
  // the YouTube half of the app's own Shorts screen (the app's page draws the controls; this hides YouTube's and does what that page asks)
  startShortsPage(window as never, ev);

  if (location.hostname === 'www.youtube.com') deskPage();
  startFeeds(window, (page, json) => {
    if (!window.TVBridge?.feed) return false;
    try { window.TVBridge.feed(page, json); return true; } catch { return false; }
  });
}

/**
 * (24 Dec, owner: "do a players and all move to desktop now") The app's hidden pages are YouTube's desktop site. Its Shorts page is a phone-sized box in a
 * larger page: the player fills our view instead (its scroller keeps its own overflow, or YouTube cannot step to the next Short). Nothing it pops up may cover the video, which is the one thing seen of it.
 */
function deskPage(): void {
  const st = document.createElement('style'); st.id = 'tv-desk-phone-css';
  const S = 'html.tv-own-shorts', P = `${S} #shorts-player`;
  st.textContent = `${S} :has(#shorts-player){transform:none!important;filter:none!important;contain:none!important;perspective:none!important;will-change:auto!important;border-radius:0!important}`
    + `${P}{position:fixed!important;left:0!important;top:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;border-radius:0!important;background:#000!important;z-index:2147483000!important}`
    + `${P} .html5-video-container,${P} video{position:absolute!important;left:0!important;top:0!important;width:100%!important;height:100%!important;object-fit:contain!important;transform:none!important}`
    // (25 Dec, owner: "Shorts are a black screen that displays in picture in picture") a phone's hardware can show a video that fills the page on a layer of its own,
    // seen through a hole in the page; under our see-through screen that hole can stay black. In picture in picture the view is scaled, which rules that layer out. A
    // filter that changes nothing keeps the Short an ordinary picture in the page everywhere. Not seen on an emulator, which has no such layer.
    + `${P} .html5-video-container{filter:brightness(1.0001)!important}`
    + `${P}>:not(.html5-video-container):not(.ytp-caption-window-container){opacity:0!important;pointer-events:none!important}`
    + ':is(html.tv-own-player,html.tv-own-shorts) :is(ytd-popup-container,tp-yt-iron-overlay-backdrop,ytd-miniplayer,.ytp-miniplayer-ui){display:none!important}'
    + 'html.tv-own-player :has(#movie_player){transform:none!important;filter:none!important;contain:none!important;perspective:none!important;will-change:auto!important}';
  // (25 Dec, owner: "I can see youtube.com when the video loads") from its first moment YouTube's page shows nothing but its player: while a video opened, the
  // player was not laid out yet and the page showed through our screen's gap. Not with TurboViewer's player switched off (the page is what is watched then).
  st.textContent += 'html.tv-bare,html.tv-bare body{background:#000!important}html.tv-bare body>*{visibility:hidden!important}'
    + 'html.tv-bare :is(#movie_player,#shorts-player){visibility:visible!important}html.tv-bare::-webkit-scrollbar{display:none!important}'
    // (25 Dec, owner's screenshot) parts nobody sees made the page wider than the phone, and the web view then drew all of it smaller: the video ended short of the edge
    + 'html.tv-bare,html.tv-bare body,html.tv-bare body>*{overflow-x:clip!important;max-width:100vw!important;min-width:0!important}';
  const bare = () => {
    const w = window as unknown as { __tvLookData?: { ownPlayer?: boolean }; __tvOwnShortsOn?: boolean };
    document.documentElement?.classList.toggle('tv-bare', !/^\/(channel_switcher|signin|logout|select_site|account|verify)/.test(location.pathname) && (location.pathname.startsWith('/shorts') ? w.__tvOwnShortsOn !== false : w.__tvLookData?.ownPlayer !== false));
  };
  bare(); setInterval(bare, 300);
  const put = () => { const h = document.head || document.documentElement; if (h && !st.isConnected) h.appendChild(st); };
  put(); document.addEventListener('DOMContentLoaded', put);
  // YouTube now and then replaces its page's head while it starts, and the style went with it: the Short then sat below a gap, laid out by YouTube
  setInterval(put, 300);
  // a channel's page in the background view: whose it is, its picture, and whether this person follows it
  let told = '';
  setInterval(() => {
    if (!/^\/(@|channel\/|c\/|user\/)/.test(location.pathname)) return;
    const c = ((window as unknown as { ytInitialData?: { metadata?: { channelMetadataRenderer?: { externalId?: unknown; title?: unknown; avatar?: { thumbnails?: { url?: unknown }[] } } } } }).ytInitialData)?.metadata?.channelMetadataRenderer;
    if (typeof c?.externalId !== 'string' || !/^UC[\w-]{22}$/.test(c.externalId)) return;
    const j = JSON.stringify({ path: location.pathname, id: c.externalId, name: String(c.title ?? '').slice(0, 100), pic: safePicture(String(c.avatar?.thumbnails?.[0]?.url ?? '')), sub: subscribed(document.querySelector('ytd-tabbed-page-header, #page-header')) });
    if (j !== told) { told = j; try { window.TVBridge?.channel?.(j); } catch { /* the app is gone */ } }
  }, 500);
  startActs((type, detail) => { if (type === 'tv-act-done') try { window.TVBridge?.actDone?.(detail); } catch { /* the app is gone */ } });
}
