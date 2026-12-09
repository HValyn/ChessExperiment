import { describe, expect, it } from 'vitest';
import { parseInfo, whiteWinPercent } from '../src/engine';

describe('parseInfo', () => {
  const line = 'info depth 12 seldepth 18 multipv 1 score cp 34 nodes 51234 nps 400000 time 120 pv e2e4 e7e5 g1f3';
  it('reads depth, score and pv', () => {
    expect(parseInfo(line, true)).toEqual({ depth: 12, cp: 34, mate: undefined, pv: ['e2e4', 'e7e5', 'g1f3'] });
  });
  it('flips the score to White\'s view when Black is to move', () => {
    expect(parseInfo(line, false)?.cp).toBe(-34);
    expect(parseInfo('info depth 5 score mate 2 pv d8h4', false)?.mate).toBe(-2);
  });
  it('ignores bound scores, other multipv lines and non-score lines', () => {
    expect(parseInfo('info depth 10 score cp 20 lowerbound pv e2e4', true)).toBeNull();
    expect(parseInfo('info depth 10 multipv 2 score cp 20 pv d2d4', true)).toBeNull();
    expect(parseInfo('info string NNUE evaluation enabled', true)).toBeNull();
    expect(parseInfo('bestmove e2e4 ponder e7e5', true)).toBeNull();
  });
});

describe('whiteWinPercent', () => {
  it('is 50 at equality, ~100 / 0 for mates, monotonic in cp', () => {
    expect(whiteWinPercent({ cp: 0 })).toBe(50);
    expect(whiteWinPercent({ mate: 3 })).toBe(100);
    expect(whiteWinPercent({ mate: -1 })).toBe(0);
    expect(whiteWinPercent({ cp: 300 })).toBeGreaterThan(whiteWinPercent({ cp: 100 }));
    expect(Math.round(whiteWinPercent({ cp: 100 }))).toBe(59); // Lichess formula
  });
});
