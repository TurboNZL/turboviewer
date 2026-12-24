import { signedJson } from './yt-call.ts';
import { feedInfo, feedPageOf, nextToken, pageOfResponse, parseFeed, type FeedCard, type FeedInfo, type FeedPage } from '../core/feed.ts';

/**
 * Android app, inside YouTube's page: collects the cards of the feed pages (Home, Subscriptions, Search, channels) from the JSON the page
 * receives (`extension/meta.js` hands every data response to `__tvFeedSeen`), keeps one list per page (a continuation adds to it), and gives
 * the list to the app through `TVBridge.feed`, which shows it on our own Home page. Nothing leaves the device; the diagnostics report only
 * gets counts and renderer names (`__tvFeedInfo`).
 */
interface PageFeed { page: FeedPage; cards: FeedCard[]; more: boolean; source: string; pageBy: string; responses: number; appends: number; renderers: Record<string, number>; at: number }
const MAX_CARDS = 300;

declare global { interface Window { __tvFeedSeen?: (o: unknown, source: string) => void; __tvFeedPending?: [unknown, string][]; __tvFeedInfo?: (kind: string) => FeedInfo | 'none'; __tvFeedMore?: () => boolean; __tvFeedNext?: (page: string) => Promise<number>; __tvOwnCall?: boolean; ytInitialData?: unknown } }

export function startFeeds(w: Window, send: (page: FeedPage, json: string) => boolean): void {
  const feeds: Partial<Record<FeedPage, PageFeed>> = {};
  const seen = new WeakSet<object>();
  const dirty = new Set<FeedPage>();
  const tokens: Partial<Record<FeedPage, string>> = {};

  const take = (o: unknown, source: string, own?: FeedPage): void => {
    if (!o || typeof o !== 'object' || seen.has(o) || (w.__tvOwnCall && !own)) return;
    seen.add(o);
    const fromResponse = own ?? pageOfResponse(o);
    const page = fromResponse ?? feedPageOf(w.location.pathname);
    if (!page) return;
    const p = parseFeed(o);
    if (!p.cards.length && !p.more) return; // not a feed (a guide, a notification count, a player response)
    const cur = feeds[page];
    if (own || p.cards.length > 2 || !p.append) tokens[page] = nextToken(o); // (a comments answer on a video page has no cards: its token is not the list's)
    if ((p.append || own) && cur) {
      const have = new Set(cur.cards.map((c) => `${c.kind}:${c.id}`));
      for (const c of p.cards) if (!have.has(`${c.kind}:${c.id}`) && cur.cards.length < MAX_CARDS) cur.cards.push(c);
      for (const [k, n] of Object.entries(p.renderers)) cur.renderers[k] = (cur.renderers[k] ?? 0) + n;
      cur.more = p.more; cur.appends++; cur.at = Date.now();
    } else if (!p.append) {
      feeds[page] = { page, cards: p.cards.slice(0, MAX_CARDS), more: p.more, source, pageBy: fromResponse ? 'endpoint' : 'path', responses: (cur?.responses ?? 0) + 1, appends: 0, renderers: { ...p.renderers }, at: Date.now() };
    } else return; // a continuation for a page we never saw the start of
    dirty.add(page);
  };
  w.__tvFeedSeen = (o, source) => { try { take(o, source); } catch { /* never break the page */ } };
  for (const [o, s] of w.__tvFeedPending ?? []) w.__tvFeedSeen(o, s);
  w.__tvFeedPending = [];
  const initial = () => { try { if (w.ytInitialData) take(w.ytInitialData, 'initial'); } catch { /* ignore */ } };
  initial();
  w.document.addEventListener('yt-navigate-finish', initial, true);
  w.addEventListener('load', initial);

  // Sends changed lists at most every half second; a list the bridge did not take yet stays dirty and is sent again.
  setInterval(() => {
    for (const page of [...dirty]) {
      const f = feeds[page]!;
      const ok = send(page, JSON.stringify({ page, cards: f.cards, more: f.more, at: f.at, rn: Object.entries(f.renderers).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k) })); // rn: renderer names only, for the diagnostics report
      if (ok) dirty.delete(page);
    }
  }, 500);

  w.__tvFeedInfo = (kind) => { const f = feeds[kind as FeedPage]; return f ? feedInfo(f.cards, f.renderers, f.more, f.source, f.responses, f.appends, f.pageBy) : 'none'; };
  /** The next part of a page's list with YouTube's own call; Home can also start from nothing. Resolves to how many new cards came. */
  let busy = false;
  w.__tvFeedNext = async (pg) => {
    const page = pg as FeedPage, before = feeds[page]?.cards.length ?? 0, count = () => (feeds[page]?.cards.length ?? 0) - before;
    if (busy) return 0; busy = true;
    try {
      for (let i = 0; i < 3 && count() <= 0; i++) { // a part can hold nothing new
        const t = tokens[page];
        if (!t && page !== 'home') break;
        const r = await signedJson(page === 'watch' ? '/youtubei/v1/next' : page === 'search' ? '/youtubei/v1/search' : '/youtubei/v1/browse', t ? { continuation: t } : { browseId: 'FEwhat_to_watch' }, true);
        if (!r.json) break;
        tokens[page] = '';
        take(r.json, 'fetch', page);
      }
    } catch { /* never break the page */ } finally { busy = false; }
    return Math.max(0, count());
  };
  w.document.addEventListener('tv-watch-more', () => { void w.__tvFeedNext?.('watch'); }); // the end of Up next came near (watch-ui.ts, through watch-page.ts)
  // Our page's "More": scroll YouTube's own (hidden) list to its end, so the page asks for the next part itself, as it does when you scroll.
  w.__tvFeedMore = () => {
    const pg = feedPageOf(w.location.pathname);
    if (pg && tokens[pg]) { void w.__tvFeedNext?.(pg); return true; }
    const c = w.document.querySelector('ytm-continuation-item-renderer, continuation-item-renderer');
    try { c?.scrollIntoView({ block: 'end' }); w.scrollTo(0, w.document.documentElement.scrollHeight); w.dispatchEvent(new Event('scroll')); } catch { /* ignore */ }
    return !!c;
  };
}
