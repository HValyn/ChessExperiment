import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import {
  detectInput,
  extractClocks,
  formatTimeControl,
  monthEndMs,
  monthFromArchiveUrl,
  outcomeFromCode,
  toGameRecord,
} from '../src/pgn';
import { SAMPLE_PGN, game } from './fixtures';

describe('toGameRecord', () => {
  it('maps a game from White\'s side', () => {
    const r = toGameRecord(game({ id: 1 }), 'testuser')!;
    expect(r).toMatchObject({
      profile: 'testuser',
      color: 'white',
      result: 'win',
      myRating: 812,
      opponent: 'Opponent1',
      opponentRating: 790,
      timeClass: 'rapid',
    });
    expect(r.endTime).toBe(Date.UTC(2026, 10, 10));
  });

  it('maps the same game from Black\'s side (username case ignored)', () => {
    const r = toGameRecord(game({ id: 1 }), 'OPPONENT1')!;
    expect(r).toMatchObject({ color: 'black', result: 'loss', resultCode: 'checkmated', myRating: 790 });
  });

  it('skips variants, missing PGNs and games the user did not play', () => {
    expect(toGameRecord(game({ id: 1, rules: 'chess960' }), 'testuser')).toBeNull();
    expect(toGameRecord(game({ id: 1, pgn: undefined }), 'testuser')).toBeNull();
    expect(toGameRecord(game({ id: 1 }), 'someoneelse')).toBeNull();
  });
});

describe('outcomeFromCode', () => {
  it.each([
    ['win', 'win'],
    ['agreed', 'draw'],
    ['repetition', 'draw'],
    ['stalemate', 'draw'],
    ['timevsinsufficient', 'draw'],
    ['timeout', 'loss'],
    ['resigned', 'loss'],
    ['abandoned', 'loss'],
  ])('%s -> %s', (code, out) => expect(outcomeFromCode(code)).toBe(out));
});

describe('archive months', () => {
  it('parses archive URLs', () => {
    expect(monthFromArchiveUrl('https://api.chess.com/pub/player/x/games/2026/03')).toBe('2026/03');
  });
  it('computes the end of a month, including December', () => {
    expect(monthEndMs('2026/03')).toBe(Date.UTC(2026, 3, 1));
    expect(monthEndMs('2026/12')).toBe(Date.UTC(2027, 0, 1));
  });
});

describe('formatTimeControl', () => {
  it.each([
    ['600', '10 min'],
    ['180+2', '3+2'],
    ['60', '1 min'],
    ['30', '30s'],
    ['1/86400', '1 day'],
    ['1/259200', '3 days'],
  ])('%s -> %s', (tc, out) => expect(formatTimeControl(tc)).toBe(out));
});

describe('detectInput', () => {
  it('recognises FENs', () => {
    expect(detectInput('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1')).toBe('fen');
    expect(detectInput('  8/8/8/4k3/8/8/8/4K3 w - - 0 1\n')).toBe('fen');
  });
  it('treats everything else as PGN', () => {
    expect(detectInput(SAMPLE_PGN)).toBe('pgn');
    expect(detectInput('1. e4 e5 2. Nf3')).toBe('pgn');
  });
});

describe('clock comments', () => {
  it('extracts %clk values in seconds', () => {
    expect(extractClocks(SAMPLE_PGN)).toEqual([598.1, 597.3, 590, 581.9, 585.2, 570, 580.7]);
  });

  it('survive a round trip through chess.js (load + export)', () => {
    const g = new Chess();
    g.loadPgn(SAMPLE_PGN);
    expect(g.history()).toHaveLength(7);
    expect(g.isCheckmate()).toBe(true);
    const out = g.pgn();
    expect(extractClocks(out)).toEqual(extractClocks(SAMPLE_PGN));
    expect(out).toContain('[WhiteElo "812"]');
  });
});
