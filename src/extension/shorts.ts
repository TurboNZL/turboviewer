/**
 * Android app only: Shorts that start silent ("TAP TO UNMUTE"), behind a big play button, or with no sound until play/pause.
 * YouTube asks the browser whether sound may autoplay; a WebView can say yes (the app never needs a tap for media), so this answers yes,
 * unmutes a Short the person did not mute, and starts one that sat still. Every case is reported as an event for diagnostics
 * (names and numbers only).
 */
import { activeVideo } from './active-video.ts';
type Ev = Record<string, string | number | boolean>;
type Player = HTMLElement & { unMute?: () => void; isMuted?: () => boolean; playVideo?: () => void };

export function startShorts(w: Window & typeof globalThis, report: (e: Ev) => void): void {
  const doc = w.document;
  const onShorts = () => w.location.pathname.startsWith('/shorts');
  const kind = () => (onShorts() ? 'shorts' : w.location.pathname.startsWith('/watch') ? 'watch' : 'other');
  let lastTouch = 0, userMuted = false, userPaused = false, openedAt = performance.now(), firstPlayDone = false;
  // a tap on the app's own Shorts screen never reaches this page (it is another view): the app stamps __tvPlayPauseAt for those
  const touchedRecently = (ms: number) => performance.now() - lastTouch < ms || Date.now() - ((w as unknown as { __tvPlayPauseAt?: number }).__tvPlayPauseAt ?? 0) < ms;

  // 1. the autoplay question YouTube asks (Chrome 112+): a WebView with no gesture requirement may play with sound
  try {
    const nav = w.navigator as Navigator & { getAutoplayPolicy?: (x: unknown) => string };
    if (typeof nav.getAutoplayPolicy === 'function') {
      const own = nav.getAutoplayPolicy.bind(nav);
      const said = own('mediaelement');
      nav.getAutoplayPolicy = () => 'allowed';
      report({ e: 'autoplay-policy', was: String(said) });
    }
  } catch { /* leave it */ }

  // 2. play() that the browser refused, with why (NotAllowedError = autoplay blocked, AbortError = replaced by another load)
  try {
    const play = w.HTMLMediaElement.prototype.play;
    w.HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      const p = play.call(this);
      p?.catch?.((err: Error) => report({ e: 'play-rejected', name: String(err?.name ?? 'Error').slice(0, 40), muted: this.muted, page: kind() }));
      return p;
    };
  } catch { /* leave it */ }

  for (const t of ['touchstart', 'pointerdown', 'keydown']) doc.addEventListener(t, () => { lastTouch = performance.now(); }, { capture: true, passive: true });

  const player = (): Player | null => doc.querySelector<Player>('#movie_player, .html5-video-player');
  const unmute = (v: HTMLVideoElement, why: string) => {
    try { player()?.unMute?.(); } catch { /* the element's own is enough */ }
    v.muted = false;
    if (v.volume === 0) v.volume = 1;
    report({ e: 'unmuted', why, page: kind() });
  };

  doc.addEventListener('volumechange', (e) => {
    const v = e.target as HTMLVideoElement;
    if (v?.tagName !== 'VIDEO') return;
    if (touchedRecently(1500)) userMuted = v.muted; // the person changed it
  }, true);

  doc.addEventListener('pause', (e) => {
    if ((e.target as HTMLElement)?.tagName !== 'VIDEO' || e.target !== activeVideo(doc)) return; // a neighbouring Short pausing is not the person pausing
    userPaused = touchedRecently(1200);
  }, true);

  doc.addEventListener('playing', (e) => {
    const v = e.target as HTMLVideoElement;
    if (v?.tagName !== 'VIDEO' || v !== activeVideo(doc)) return;
    userPaused = false;
    if (!firstPlayDone && onShorts()) { firstPlayDone = true; report({ e: 'shorts-first-play', ms: Math.round(performance.now() - openedAt), muted: v.muted }); }
    if (onShorts() && (v.muted || v.volume === 0) && !userMuted) unmute(v, v.muted ? 'muted-at-start' : 'volume-zero');
  }, true);

  // 3. a Short that sits still (big play button, or paused before it started) while nobody touched it: start it
  // the app paused the video on purpose (Bluetooth or headphones disconnected: __tvHold): never restart it by itself; the person's own play ends the hold
  doc.addEventListener('play', () => { if (touchedRecently(1500)) (w as unknown as { __tvHold?: boolean }).__tvHold = false; }, true);
  let stillSince = 0, nudges = 0; // at most two nudges per Short: a video that stays paused after that is paused on purpose or by YouTube
  w.setInterval(() => {
    if (!onShorts() || doc.visibilityState !== 'visible' || (w as unknown as { __tvHidden?: boolean }).__tvHidden) { stillSince = 0; return; }
    const v = activeVideo(doc);
    // not in picture in picture, and not right after a pause the person made there (the app's play/pause button): both used to be "rescued" over and over
    const inPip = doc.documentElement.classList.contains('tv-pip'), byApp = Date.now() - ((w as unknown as { __tvPlayPauseAt?: number }).__tvPlayPauseAt ?? 0) < 15000;
    if (!v || v.ended || !v.paused || userPaused || inPip || byApp || nudges >= 2 || touchedRecently(2000) || (w as unknown as { __tvHold?: boolean }).__tvHold) { stillSince = 0; return; }
    if (!stillSince) { stillSince = performance.now(); return; }
    if (performance.now() - stillSince < 1500) return;
    stillSince = 0;
    const big = doc.querySelectorAll('.ytp-large-play-button, .player-controls-play-button-cell, ytm-shorts-player-overlay-renderer').length;
    const mid = doc.elementFromPoint(w.innerWidth / 2, w.innerHeight / 2) as HTMLElement | null;
    nudges++;
    report({ e: 'nudged-play', readyState: v.readyState, bigPlayButtons: big, centreTag: (mid?.tagName ?? '').toLowerCase().slice(0, 40), centreClass: String(mid?.className ?? '').replace(/[^\w -]/g, '').slice(0, 60) });
    try { player()?.playVideo?.(); } catch { /* fall back */ }
    void v.play().catch(() => undefined);
  }, 500);

  // a new Short page (the SPA changes the address): time the next first play from here
  let lastPath = w.location.pathname;
  w.setInterval(() => {
    const p = w.location.pathname;
    if (p === lastPath) return;
    const wasShorts = lastPath.startsWith('/shorts');
    lastPath = p;
    nudges = 0;
    if (p.startsWith('/shorts') && !wasShorts) { openedAt = performance.now(); firstPlayDone = false; }
  }, 400);
}
