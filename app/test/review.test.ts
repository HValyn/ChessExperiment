import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import Dexie from 'dexie';
import { AppDB, type Puzzle } from '../src/db';
import { clockSeries, gameKey, labelFor, moveAccuracy, puzzlesFrom, reviewMoves, summarise, winFor, type PlyEval } from '../src/review';
import { openingFor, type OpeningBook } from '../src/openings';
import { BOX_INTERVALS, schedule } from '../src/srs';
import { SAMPLE_PGN } from './fixtures';

describe('win% and labels', () => {
  it('converts White-POV evals to the mover\'s view', () => {
    expect(winFor({ cp: 0 }, true)).toBe(50);
    expect(winFor({ cp: 100 }, false)).toBeCloseTo(100 - winFor({ cp: 100 }, true));
    expect(winFor({ mate: -2 }, false)).toBe(100);
  });
  it('labels by win-percentage loss (Lichess thresholds)', () => {
    expect(labelFor(4.9)).toBeUndefined();
    expect(labelFor(5)).toBe('inaccuracy');
    expect(labelFor(10)).toBe('mistake');
    expect(labelFor(15)).toBe('blunder');
  });
  it('move accuracy is ~100 for no loss and falls with loss', () => {
    expect(moveAccuracy(60, 60)).toBeCloseTo(100, 0);
    expect(moveAccuracy(60, 70)).toBeCloseTo(100, 0); // gaining is not "more than perfect"
    expect(moveAccuracy(60, 40)).toBeLessThan(45);
  });
});

/** 1.e4 e5 2.Qh5 Nc6 3.Bc4 Nf6?? 4.Qxf7# with made-up but plausible evals. */
function scholar() {
  const g = new Chess();
  for (const m of 'e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#'.split(' ')) g.move(m);
  const evals: PlyEval[] = [
    { cp: 30, best: 'e2e4', depth: 12 },
    { cp: 35, best: 'e7e5', depth: 12 },
    { cp: 30, best: 'b1c3', depth: 12 }, // Qh5 is not best: small loss
    { cp: 20, best: 'b8c6', depth: 12 },
    { cp: 25, best: 'f1c4', depth: 12 },
    { cp: -10, best: 'g7g6', pv: ['g7g6', 'h5f3', 'g8f6'], depth: 12 },
    { mate: 1, best: 'h5f7', depth: 12 },
    { mate: 1, depth: 99 }, // Black is mated
  ];
  return { g, moves: g.history({ verbose: true }), evals };
}

describe('reviewMoves / summarise / puzzles', () => {
  it('flags the blunder and not the engine-best moves', () => {
    const { moves, evals } = scholar();
    const r = reviewMoves(moves, evals);
    expect(r[5]).toMatchObject({ san: 'Nf6', color: 'black', label: 'blunder' });
    expect(r[0].label).toBeUndefined(); // e4 was the best move
    expect(r[6].label).toBeUndefined(); // Qxf7# was the best move
    const s = summarise(r, 'black');
    expect(s.counts.blunder).toBe(1);
    expect(s.accuracy).toBeLessThan(80);
  });

  it('makes a puzzle from your blunder only', () => {
    const { moves, evals } = scholar();
    const r = reviewMoves(moves, evals);
    const mine = puzzlesFrom(r, evals, moves, { profile: 'me', url: 'u', color: 'black', source: 's', now: 5 });
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ id: 'me|u|6', ply: 6, best: 'g7g6', played: 'Nf6', label: 'blunder', box: 0, due: 5 });
    expect(mine[0].bestLine).toEqual(['g6', 'Qf3', 'Nf6']);
    expect(mine[0].fen).toBe(moves[5].before);
    expect(puzzlesFrom(r, evals, moves, { profile: 'me', url: 'u', color: 'white', source: 's', now: 5 })).toHaveLength(0);
  });
});

describe('clock series and game keys', () => {
  it('reads remaining time per side from %clk comments', () => {
    const g = new Chess();
    g.loadPgn(SAMPLE_PGN);
    const s = clockSeries(g);
    expect(s.white).toEqual([[1, 598.1], [3, 590], [5, 585.2], [7, 580.7]]);
    expect(s.black[0]).toEqual([2, 597.3]);
  });
  it('uses the Chess.com link as key, or a stable hash', () => {
    const g = new Chess();
    g.loadPgn(SAMPLE_PGN);
    expect(gameKey(g)).toBe('https://www.chess.com/game/live/111');
    const { g: local } = scholar();
    expect(gameKey(local)).toMatch(/^local:[0-9a-f]+$/);
    expect(gameKey(local)).toBe(gameKey(scholar().g));
  });
});

describe('openings', () => {
  const book: OpeningBook = JSON.parse(readFileSync('public/openings.json', 'utf8'));
  const fens = (moves: string) => {
    const g = new Chess();
    const out = [g.fen()];
    for (const m of moves.split(' ')) out.push((g.move(m), g.fen()));
    return out;
  };
  it('finds the deepest named position', () => {
    expect(openingFor(fens('e4 e5 Nf3 Nc6 Bc4'), book)?.name).toBe('Italian Game');
    expect(openingFor(fens('e4 c5'), book)).toMatchObject({ eco: 'B20', name: 'Sicilian Defense' });
    expect(openingFor(fens('e4 e5 Nf3 Nc6 Bc4 Bc5 a3 a6'), book)?.name).toMatch(/^Italian Game/);
  });
  it('recognises transpositions', () => {
    expect(openingFor(fens('Nf3 d5 d4'), book)?.name).toBe(openingFor(fens('d4 d5 Nf3'), book)?.name);
  });
});

describe('spaced repetition', () => {
  const p = { box: 0, due: 0, attempts: 0, correct: 0 } as Puzzle;
  it('moves up a box when right, back to 0 when wrong', () => {
    const a = schedule(p, true, 1000);
    expect(a).toMatchObject({ box: 1, due: 1000 + BOX_INTERVALS[1], attempts: 1, correct: 1 });
    const b = schedule({ ...a, box: 4 }, false, 2000);
    expect(b).toMatchObject({ box: 0, due: 2000 + BOX_INTERVALS[0], attempts: 2, correct: 1 });
    expect(schedule({ ...a, box: 6 }, true, 0).box).toBe(6);
  });
});

describe('database upgrade', () => {
  it('opens a version-1 database as version 2 and keeps the games', async () => {
    const name = 'upgrade-test';
    const v1 = new Dexie(name);
    v1.version(1).stores({ profiles: 'username', games: '[profile+url], profile, [profile+endTime]', archives: '[profile+month], profile', stats: 'profile' });
    await v1.table('games').put({ profile: 'me', url: 'x', endTime: 1 });
    v1.close();
    const v2 = new AppDB(name);
    expect(await v2.games.count()).toBe(1);
    await v2.puzzles.put({ id: 'a', profile: 'me', due: 0 } as Puzzle);
    expect(await v2.puzzles.count()).toBe(1);
    await v2.delete();
  });
});
