/**
 * Hover previews on Home's video cards (owner: "hovering a video card on home should begin the video preview"). YouTube's own preview is its page's
 * player, which TurboViewer's Home (a separate page) does not have; so a card held under the mouse for a moment gets YouTube's embedded player, muted,
 * without controls, over its picture, and loses it when the mouse leaves. The embed refuses to play without a Referer (YouTube's error 153), which an
 * extension page does not send: rules.json sets one for these frames only (they carry `tvpreview=1`).
 * What happens is counted (tries, started, YouTube's error codes) in meta `previewProbe` for the diagnostics report, because none of this can be tried
 * against real YouTube from where it was written.
 */
export interface PreviewProbe { tries: number; ready: number; playing: number; errors: Record<string, number>; at: number }
const DELAY = 1000; // round 23 (owner): about a second, time enough to copy a thumbnail first

export function wirePreviews(root: HTMLElement, opts: { enabled: () => boolean; save: (p: PreviewProbe) => void; load: () => Promise<PreviewProbe | null> }): void {
  let timer = 0, current: { card: HTMLElement; frame: HTMLIFrameElement } | null = null, probe: PreviewProbe | null = null;
  void opts.load().then((p) => { probe = p ?? { tries: 0, ready: 0, playing: 0, errors: {}, at: 0 }; });
  const note = (f: (p: PreviewProbe) => void) => { if (!probe) return; f(probe); probe.at = Date.now(); opts.save(probe); };

  const stop = () => { clearTimeout(timer); if (current) { current.frame.remove(); current.card.classList.remove('feed-previewing'); current = null; } };
  const start = (card: HTMLElement) => {
    const id = /^\/watch\?v=([\w-]{6,20})/.exec(card.dataset.yt ?? '')?.[1];
    const cover = card.querySelector<HTMLElement>('.feed-cover');
    if (!id || !cover) return;
    stop();
    const f = document.createElement('iframe');
    f.className = 'feed-preview'; f.tabIndex = -1; f.setAttribute('aria-hidden', 'true'); f.allow = 'autoplay; encrypted-media';
    f.referrerPolicy = 'origin';
    f.src = `https://www.youtube.com/embed/${id}?autoplay=1&mute=1&controls=0&playsinline=1&rel=0&iv_load_policy=3&disablekb=1&fs=0&enablejsapi=1&tvpreview=1`;
    // YouTube's player only reports to a page that says it is listening
    f.addEventListener('load', () => { try { f.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), 'https://www.youtube.com'); } catch { /* gone */ } });
    cover.appendChild(f);
    card.classList.add('feed-previewing');
    current = { card, frame: f };
    note((p) => { p.tries++; });
  };
  window.addEventListener('message', (e) => {
    if (e.origin !== 'https://www.youtube.com' || !current || e.source !== current.frame.contentWindow) return;
    let m: { event?: string; info?: unknown } | null = null;
    try { m = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.event === 'onReady') {
      note((p) => { p.ready++; });
      // round 20: the players got ready but never started on their own (8 ready, 0 playing): ask them, muted, as YouTube's own previews are
      const f = current.frame, cmd = (func: string) => { try { f.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args: [], id: 1, channel: 'widget' }), 'https://www.youtube.com'); } catch { /* gone */ } };
      cmd('mute'); cmd('playVideo');
      // round 23: the player may play without telling us (8 ready, 0 playing in the report while the frame stayed see-through): ask again, then show it
      setTimeout(() => { if (current?.frame === f) { cmd('playVideo'); setTimeout(() => { if (current?.frame === f && !current.card.classList.contains('feed-playing')) { current.card.classList.add('feed-playing'); note((p) => { p.errors.shown = (p.errors.shown ?? 0) + 1; }); } }, 600); } }, 900);
    }
    else if (m.event === 'onError') { const code = String(m.info).replace(/\D/g, '').slice(0, 4) || '?'; note((p) => { p.errors[code] = (p.errors[code] ?? 0) + 1; }); stop(); }
    else if (m.event === 'onStateChange' && m.info === 1 && !current.card.classList.contains('feed-playing')) { current.card.classList.add('feed-playing'); note((p) => { p.playing++; }); }
    else if (m.event === 'infoDelivery' && (m.info as { playerState?: number } | null)?.playerState === 1 && !current.card.classList.contains('feed-playing')) { current.card.classList.add('feed-playing'); note((p) => { p.playing++; }); }
  });
  root.addEventListener('pointerover', (e) => {
    if ((e as PointerEvent).pointerType !== 'mouse' || !opts.enabled()) return;
    const card = (e.target as HTMLElement).closest<HTMLElement>('.feed-card:not(.feed-short)');
    if (!card || card === current?.card) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => { if (card.matches(':hover')) start(card); }, DELAY);
  });
  root.addEventListener('pointerout', (e) => {
    const card = (e.target as HTMLElement).closest<HTMLElement>('.feed-card');
    const to = (e as PointerEvent).relatedTarget as Node | null;
    if (card && (!to || !card.contains(to))) { clearTimeout(timer); if (current?.card === card) stop(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
}
