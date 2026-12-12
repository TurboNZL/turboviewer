// Deterministic synthetic history for tests and screenshots: not anyone's real data.
export function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

const CHANNELS = [
  ['Lo-fi Beats Lab', 'UC' + 'a'.repeat(22), 9], ['Tech Teardown', 'UC' + 'b'.repeat(22), 7], ['Cooking With Ada', 'UC' + 'c'.repeat(22), 5],
  ['Retro Game Archive', 'UC' + 'd'.repeat(22), 6], ['Quick Facts', 'UC' + 'e'.repeat(22), 4], ['Long Talks Podcast', 'UC' + 'f'.repeat(22), 3],
  ['Bike Repair Basics', 'UC' + 'g'.repeat(22), 2], ['Space Weekly', 'UC' + 'h'.repeat(22), 4], ['Old Favourite Show', 'UC' + 'i'.repeat(22), 5],
];
const id11 = (r) => { const a = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-'; let s = ''; for (let i = 0; i < 11; i++) s += a[Math.floor(r() * a.length)]; return s; };

export function synth({ now = Date.UTC(2026, 11, 9, 20), exactDays = 400, takeoutDays = 700, seed = 7 } = {}) {
  const r = rng(seed), exact = [], takeout = [];
  const pool = CHANNELS.flatMap(([name, cid, w]) => Array.from({ length: w * 6 }, () => ({ name, cid })));
  const videos = Array.from({ length: 260 }, (_, i) => { const c = pool[Math.floor(r() * pool.length)]; return { id: id11(r), title: `${c.name}: episode ${i + 1}`, ...c, length: [90, 600, 900, 1500, 3000, 5400][Math.floor(r() * 6)], short: r() < 0.12 }; });
  const hour = () => { const x = r(); return x < 0.04 ? Math.floor(r() * 5) : x < 0.25 ? 7 + Math.floor(r() * 5) : x < 0.5 ? 12 + Math.floor(r() * 5) : 17 + Math.floor(r() * 6); };
  const pick = () => { const v = videos[Math.floor(Math.pow(r(), 1.7) * videos.length)]; return v; };
  for (let d = exactDays; d >= 0; d--) {
    const n = r() < 0.12 ? 0 : 1 + Math.floor(r() * (new Date(now - d * 864e5).getDay() % 6 === 0 ? 9 : 5));
    for (let k = 0; k < n; k++) {
      const v = pick(), day = new Date(now - d * 864e5); day.setHours(hour(), Math.floor(r() * 60), 0, 0);
      const len = v.short ? 40 : v.length, frac = r() < 0.18 ? 0.05 + r() * 0.1 : r() < 0.5 ? 0.95 + r() * 0.05 : 0.3 + r() * 0.65;
      const ms = Math.round(len * frac * 1000 / (r() < 0.3 ? 1.5 : 1));
      exact.push({ id: `ex-${day.getTime()}-${v.id}-sim`, ts: day.getTime() + ms, ms, exact: true, videoId: v.id, title: v.title, channel: v.name, channelId: v.cid, kind: v.short ? 'short' : 'video', length: len, reached: Math.round(len * frac), source: 'extension', device: r() < 0.7 ? 'Laptop' : 'Phone' });
    }
  }
  const takeoutEntries = [];
  for (let d = exactDays + takeoutDays; d > exactDays + 30; d--) {
    const n = r() < 0.2 ? 0 : 1 + Math.floor(r() * 5);
    for (let k = 0; k < n; k++) {
      const v = pick(), t = new Date(now - d * 864e5); t.setHours(hour(), Math.floor(r() * 60), 0, 0);
      takeoutEntries.push({ header: 'YouTube', title: `Watched ${v.title}`, titleUrl: v.short ? `https://www.youtube.com/shorts/${v.id}` : `https://www.youtube.com/watch?v=${v.id}`, subtitles: [{ name: v.name, url: `https://www.youtube.com/channel/${v.cid}` }], time: t.toISOString(), products: ['YouTube'] });
    }
  }
  takeoutEntries.push({ header: 'YouTube', title: 'Watched a video that has been removed', time: new Date(now - 800 * 864e5).toISOString() });
  takeoutEntries.push({ header: 'YouTube', title: 'Watched Some Ad', titleUrl: 'https://www.youtube.com/watch?v=adadadadad1', details: [{ name: 'From Google Ads' }], time: new Date(now - 700 * 864e5).toISOString() });
  return { exact, takeoutEntries, now };
}

/**
 * A synthetic YouTube feed response (Home) in the InnerTube shapes the app's feed parser reads, and a continuation for it. Invented titles,
 * channels and ids only. `n` video cards (alternating the old videoWithContextRenderer and the newer lockupViewModel) and a Shorts shelf.
 */
export function synthFeed({ n = 6, shorts = 3, seed = 3 } = {}) {
  const r = rng(seed), CH = 'UC' + 's'.repeat(22);
  const id = (p, i) => (p + String(i).padStart(10, '0')).slice(-11).replace(/^./, p);
  const len = () => `${1 + Math.floor(r() * 20)}:${String(Math.floor(r() * 60)).padStart(2, '0')}`;
  const thumb = (v) => [{ url: `https://i.ytimg.com/vi/${v}/hqdefault.jpg`, width: 480, height: 360 }];
  const video = (i) => {
    const v = id('v', i);
    return i % 2
      ? { videoWithContextRenderer: { videoId: v, channelThumbnail: { thumbnails: [{ url: 'https://yt3.ggpht.com/synthetic-avatar=s68', width: 68, height: 68 }] }, headline: { runs: [{ text: `Synthetic video number ${i}` }] }, thumbnail: { thumbnails: thumb(v) }, shortBylineText: { runs: [{ text: `Synthetic channel ${i % 3}`, navigationEndpoint: { browseEndpoint: { browseId: CH } } }] }, lengthText: { runs: [{ text: len() }] }, shortViewCountText: { runs: [{ text: `${1 + i}K views` }] }, publishedTimeText: { runs: [{ text: `${i} days ago` }] }, navigationEndpoint: { watchEndpoint: { videoId: v } } } }
      : { lockupViewModel: { contentId: v, contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', contentImage: { thumbnailViewModel: { image: { sources: thumb(v) }, overlays: [{ thumbnailBottomOverlayViewModel: { badges: [{ thumbnailBadgeViewModel: { text: len() } }] } }] } }, metadata: { lockupMetadataViewModel: { image: { decoratedAvatarViewModel: { avatar: { avatarViewModel: { image: { sources: [{ url: 'https://yt3.googleusercontent.com/synthetic-avatar=s68', width: 68, height: 68 }] } } } } }, title: { content: `Synthetic lockup number ${i}` }, metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: `Synthetic channel ${i % 3}` } }] }, { metadataParts: [{ text: { content: `${2 + i}K views` } }, { text: { content: `${i} weeks ago` } }] }] } } } }, rendererContext: { commandContext: { onTap: { innertubeCommand: { watchEndpoint: { videoId: v } } } } } } };
  };
  const short = (i) => { const v = id('s', i); return { richItemRenderer: { content: { shortsLockupViewModel: { entityId: `shorts-shelf-item-${v}`, thumbnail: { sources: thumb(v) }, onTap: { innertubeCommand: { reelWatchEndpoint: { videoId: v } } }, overlayMetadata: { primaryText: { content: `Synthetic short ${i}` }, secondaryText: { content: `${i}M views` } } } } } }; };
  const items = [];
  for (let i = 1; i <= n; i++) { items.push({ richItemRenderer: { content: video(i) } }); if (i === 2 && shorts) items.push({ richSectionRenderer: { content: { richShelfRenderer: { contents: Array.from({ length: shorts }, (_, k) => short(k + 1)) } } } }); }
  items.push({ richItemRenderer: { content: { adSlotRenderer: { fulfillmentContent: video(99) } } } });
  const home = { responseContext: {}, contents: { singleColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { richGridRenderer: { contents: [...items, { continuationItemRenderer: { continuationEndpoint: {} } }] } } } }] } } };
  const more = { responseContext: {}, onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [{ richItemRenderer: { content: video(n + 1) } }, { richItemRenderer: { content: video(n + 2) } }] } }] };
  return { home, more };
}
