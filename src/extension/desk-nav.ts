/** The rail or the bottom dock (Settings > Appearance): said on <html>, where the page (app.js) and the script that places YouTube's player (content.js) both read it. */
import { deskFrame, type DeskNav, type Frame } from '../core/watch-layout.ts';

const KEPT = 'turboviewer.nav';
export const navNow = (): DeskNav => (document.documentElement.dataset.tvNav === 'dock' ? 'dock' : 'rail');
export const frameNow = (): Frame => deskFrame(innerWidth, innerHeight, navNow());
export function wearNav(v: unknown): void {
  const nav: DeskNav = v === 'dock' ? 'dock' : 'rail';
  try { localStorage.setItem(KEPT, nav); } catch { /* the choice itself is in the settings */ }
  document.body.classList.toggle('tv-dock', nav === 'dock');
  if (document.documentElement.dataset.tvNav === nav) return;
  document.documentElement.dataset.tvNav = nav;
  dispatchEvent(new Event('resize')); // the video page and the player take their places again
}
/** Before the settings are read: what it was last time, so nothing jumps. */
export function wearKeptNav(): void { let v: string | null = null; try { v = localStorage.getItem(KEPT); } catch { /* the rail */ } wearNav(v); }
