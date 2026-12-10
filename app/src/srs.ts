// Spaced repetition for drill puzzles: a simple Leitner system.
// Right answer -> next box (longer wait). Wrong answer -> back to box 0, seen again soon.
/** Anything scheduled with spaced repetition (drill puzzles, repertoire moves). */
export interface Card {
  box: number;
  due: number;
  lastSeen?: number;
  attempts: number;
  correct: number;
}

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** Wait after a correct answer, by the box the puzzle moves INTO. */
export const BOX_INTERVALS = [10 * MIN, 1 * DAY, 3 * DAY, 7 * DAY, 14 * DAY, 30 * DAY, 60 * DAY];

export function schedule<T extends Card>(p: T, correct: boolean, now: number): T {
  const box = correct ? Math.min(p.box + 1, BOX_INTERVALS.length - 1) : 0;
  return {
    ...p,
    box,
    due: now + BOX_INTERVALS[box],
    lastSeen: now,
    attempts: p.attempts + 1,
    correct: p.correct + (correct ? 1 : 0),
  };
}
