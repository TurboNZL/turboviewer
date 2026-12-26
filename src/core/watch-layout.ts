/**
 * Where the video, our column and the Up next side bar go on a computer (16 Dec, owner: Up next in a side bar on the right like YouTube, comments below the video).
 * Shared by desktop-own.ts (which places YouTube's player box) and watch-ui.ts (which draws the side bar), so both agree on the same numbers.
 * (26 Dec) The page's own search bar and navigation stay on screen over the video page: everything here keeps clear of them.
 */
export const DESK_TOP = 72, DESK_GAP = 24, WIDE_FROM = 1000;
/** The rail's column (stats.css .tv-sidewrap: 96) with a gap, and the strip at the bottom the dock floats in. */
export const RAIL = 110, DOCK = 92;
const DOCK_WIDTH = 480;

/** Settings > Appearance > Navigation. */
export type DeskNav = 'rail' | 'dock';
/** What the navigation takes from a window: from the left, and from the bottom. */
export interface Frame { l: number; b: number }
const NONE: Frame = { l: 0, b: 0 };
/** A narrow window has the dock whatever is chosen; one too low for a dock beside a video goes without (stats.css hides it there). */
export function deskFrame(W: number, H: number, nav: DeskNav): Frame {
  const dock = nav === 'dock' || W < 768;
  return { l: dock ? 0 : RAIL, b: dock && H >= 480 ? DOCK : 0 };
}

/** The side bar's width on a window this wide, 0 when the window is too narrow for one (Up next then stays under the video). */
export function deskSide(W: number, f: Frame = NONE): number {
  const w = W - f.l;
  return w >= WIDE_FROM ? Math.round(Math.max(340, Math.min(420, w * 0.27))) : 0;
}
/** The side bar's left edge (it always sits against the right edge with a gap). */
export function deskSideLeft(W: number, f: Frame = NONE): number {
  const s = deskSide(W, f); return s ? W - s - DESK_GAP : W;
}
/** The player box: under our bar, as wide as the room between the rail and the side bar allows while leaving room below for the title, centred in that room. */
export function deskPlayer(W: number, H: number, f: Frame = NONE): { l: number; t: number; w: number; h: number } {
  const side = deskSide(W, f), from = f.l + (f.l ? 0 : DESK_GAP); // the rail's column has its own gap
  const room = W - from - DESK_GAP - (side ? side + DESK_GAP : 0);
  const wd = Math.round(Math.max(240, Math.min(room, 1600, Math.max(320, (H - f.b - DESK_TOP - 150) * 16 / 9))));
  return { l: from + Math.max(0, Math.round((room - wd) / 2)), t: DESK_TOP, w: wd, h: Math.round(wd * 9 / 16) };
}
/** The corner player: bottom right, above the dock when the dock would reach under it. */
export function deskCorner(W: number, H: number, f: Frame = NONE): { l: number; t: number; w: number; h: number } {
  const w = Math.round(Math.min(400, Math.max(260, W * 0.28))), h = Math.round(w * 9 / 16), l = W - w - 20;
  const meets = f.b > 0 && (W < 768 || l < (W + DOCK_WIDTH) / 2 + 12);
  return { l, t: H - h - 20 - (meets ? f.b - 12 : 0), w, h };
}
