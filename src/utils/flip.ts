/**
 * The bookkeeping half of the wall's animated reflow (FLIP: first, last,
 * invert, play). Given where each rendered card was before a filter or sort
 * and where it is after, decide which travel, which fade in and which fade out.
 * The DOM half lives in MasonryGrid.
 */

export interface Point {
  x: number;
  y: number;
}

export interface FlipPlan {
  /** Cards on screen before and after: play from their old offset to rest. */
  moves: { key: string; dx: number; dy: number }[];
  /** Cards that are new to the window, or would travel too far to follow. */
  enters: string[];
  /** Cards that were on screen and are now gone from the window. */
  exits: string[];
}

/**
 * @param before  key → position, for the cards rendered before the change
 * @param after   key → position, for the cards rendered after it
 * @param maxTravel  a move longer than this fades in instead: a card crossing
 *                   most of the screen reads as noise, not continuity
 * @param minTravel  moves shorter than this (sub-pixel re-packs) are skipped
 */
export function planFlip(
  before: Map<string, Point>,
  after: Map<string, Point>,
  maxTravel: number,
  minTravel = 0.5,
): FlipPlan {
  const moves: FlipPlan["moves"] = [];
  const enters: string[] = [];
  const exits: string[] = [];

  for (const [key, to] of after) {
    const from = before.get(key);
    if (!from) {
      enters.push(key);
      continue;
    }
    const dx = from.x - to.x;
    const dy = from.y - to.y;
    const dist = Math.hypot(dx, dy);
    if (dist < minTravel) continue;
    if (dist > maxTravel) enters.push(key);
    else moves.push({ key, dx, dy });
  }
  for (const key of before.keys()) {
    if (!after.has(key)) exits.push(key);
  }
  return { moves, enters, exits };
}
