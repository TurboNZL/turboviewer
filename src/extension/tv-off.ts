/**
 * `?tv=off` gives YouTube's own pages in this tab, untouched (owner, 24 Dec: "undo the tweaks done to the normal youtube.com page"). It holds for the tab:
 * YouTube's in-page moves drop it from the address and a reload keeps it (sessionStorage, seen by every script on the page); `?tv=on` ends it.
 * Everything of ours that changes the page (host.ts, desktop-own.ts, the look, the player skin, the quality row, the top bar button) asks this first.
 */
export const tvOff: boolean = (() => {
  if (typeof location === 'undefined') return false;
  const q = new URLSearchParams(location.search).get('tv');
  try {
    if (q === 'off') sessionStorage.setItem('tv-off', '1'); else if (q === 'on') sessionStorage.removeItem('tv-off');
    return q === 'off' || sessionStorage.getItem('tv-off') === '1';
  } catch { return q === 'off'; }
})();
