/**
 * Where the video, our column and the Up next side bar go on a computer (16 Dec, owner: Up next in a side bar on the right like YouTube, comments below the video).
 * Shared by desktop-own.ts (which places YouTube's player box) and watch-ui.ts (which draws the side bar), so both agree on the same numbers.
 */
export const DESK_TOP = 56, DESK_GAP = 24, WIDE_FROM = 1000;

/** The side bar's width on a window this wide, 0 when the window is too narrow for one (Up next then stays under the video). */
export function deskSide(W: number): number {
  return W >= WIDE_FROM ? Math.round(Math.max(340, Math.min(420, W * 0.27))) : 0;
}
/** The side bar's left edge (it always sits against the right edge with a gap). */
export function deskSideLeft(W: number): number {
  const s = deskSide(W); return s ? W - s - DESK_GAP : W;
}
/** The player box: 56 px down (our bar), as wide as the room left of the side bar allows while leaving room below for the title, centred in that room. */
export function deskPlayer(W: number, H: number): { l: number; t: number; w: number; h: number } {
  const side = deskSide(W);
  const room = side ? W - side - DESK_GAP * 3 : W - 48;
  const wd = Math.round(Math.max(240, Math.min(room, 1600, Math.max(320, (H - DESK_TOP - 150) * 16 / 9))));
  const left = side ? DESK_GAP + Math.max(0, Math.round((room - wd) / 2)) : Math.round((W - wd) / 2);
  return { l: left, t: DESK_TOP, w: wd, h: Math.round(wd * 9 / 16) };
}
