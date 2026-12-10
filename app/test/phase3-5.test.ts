import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { AppDB } from '../src/db';
import { CLASSICS } from '../src/classics';
import { GAMBITS, gambitsInGames, openingStats, sanTokens, scorePct } from '../src/gambits';
import { STARTER, linesToRows, yourMoves } from '../src/repertoire';
import {
  LEVELS, checkRound, fewestMoves, findRound, kidMove, kidMoves, levelDone, mateRound, medal, parseLevel,
  pawnBot, pawnMoves, pawnPlay, pawnStart, pawnWinner,
} from '../src/kids';
import { SAMPLE_PGN } from './fixtures';

/** Deterministic random numbers for repeatable tests. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

const play = (moves: string) => {
  const g = new Chess();
  for (const m of moves.split(' ')) g.move(m);
  return g;
};

describe('gambits', () => {
  it('every gambit line is legal and ids are unique', () => {
    for (const g of GAMBITS) expect(() => play(g.moves), g.id).not.toThrow();
    expect(new Set(GAMBITS.map((g) => g.id)).size).toBe(GAMBITS.length);
  });

  it('the gambit side made the last move of the line', () => {
    for (const g of GAMBITS) {
      const last = play(g.moves).history({ verbose: true }).at(-1)!;
      expect(last.color === 'w' ? 'white' : 'black', g.id).toBe(g.side);
    }
  });

  it('reads SAN moves from a PGN with comments, variations and NAGs', () => {
    const pgn = '[Event "x"]\n[White "a"]\n\n1. e4 {[%clk 0:03:00]} 1... e5 (1... c5 2. Nf3) 2. Nf3!? $1 Nc6 3. Bc4 1-0';
    expect(sanTokens(pgn)).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']);
    expect(sanTokens(pgn, 2)).toEqual(['e4', 'e5']);
    expect(sanTokens(SAMPLE_PGN).length).toBeGreaterThan(5);
  });

  it('finds gambits in your games, played or faced', () => {
    const games = [
      { pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 *', color: 'white' as const, result: 'win' as const },
      { pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 *', color: 'black' as const, result: 'draw' as const },
      { pgn: '1. d4 e5 2. dxe5 *', color: 'white' as const, result: 'loss' as const },
    ];
    const m = gambitsInGames(games);
    expect(m.get('fried-liver')!.played).toMatchObject({ games: 1, wins: 1 });
    expect(m.get('fried-liver')!.faced).toMatchObject({ games: 1, draws: 1 });
    expect(m.get('englund')!.faced).toMatchObject({ games: 1, losses: 1 });
    expect(scorePct(m.get('fried-liver')!.faced)).toBe(50);
  });

  it('groups your games by opening family', () => {
    const italian = play('e4 e5 Nf3 Nc6 Bc4').fen().split(' ').slice(0, 4).join(' ');
    const book = { [italian]: ['C50', 'Italian Game'] as [string, string] };
    const rows = openingStats(
      [
        { pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 *', color: 'white', result: 'win' },
        { pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 *', color: 'white', result: 'loss' },
        { pgn: '1. d4 d5 *', color: 'black', result: 'win' },
      ],
      book,
    );
    expect(rows[0]).toMatchObject({ name: 'Italian Game', color: 'white', score: { games: 2, wins: 1, losses: 1 } });
    expect(rows[1]).toMatchObject({ name: 'Unknown', color: 'black' });
  });
});

describe('repertoire', () => {
  it('keeps only your moves, each with the line before it', () => {
    const w = yourMoves(['e4', 'e5', 'Nf3', 'Nc6'], 'white');
    expect(w.map((m) => m.san)).toEqual(['e4', 'Nf3']);
    expect(w[1].line).toEqual(['e4', 'e5']);
    expect(yourMoves(['e4', 'e5', 'Nf3', 'Nc6'], 'black').map((m) => m.san)).toEqual(['e5', 'Nc6']);
  });

  it('adds new moves, keeps known ones, replaces changed ones', () => {
    const first = linesToRows(['e4', 'e5', 'Nf3'], 'white', 'me', new Map(), 0);
    expect(first).toMatchObject({ added: 2, replaced: 0 });
    const known = new Map(first.rows.map((r) => [r.id, { ...r, box: 3 }]));
    const again = linesToRows(['e4', 'e5', 'Bc4'], 'white', 'me', known, 1);
    expect(again).toMatchObject({ added: 0, replaced: 1 });
    expect(again.rows[0]).toMatchObject({ san: 'Bc4', box: 0 });
  });

  it('starter lines are legal and do not contradict each other', () => {
    const seen = new Map<string, string>();
    for (const s of STARTER) {
      for (const m of yourMoves(s.moves.split(' '), s.color)) {
        const key = `${s.color}|${m.fen}`;
        expect(seen.get(key) ?? m.san, `${s.name}: ${m.san}`).toBe(m.san);
        seen.set(key, m.san);
      }
    }
  });
});

describe('classic games', () => {
  it('are legal, and the ones ending in mate are mate', () => {
    for (const c of CLASSICS) {
      const g = play(c.moves);
      if (c.moves.endsWith('#')) expect(g.isCheckmate(), c.id).toBe(true);
      // The winner moved last (resignation or mate).
      const last = g.history({ verbose: true }).at(-1)!;
      expect(last.color === 'w' ? '1-0' : '0-1', c.id).toBe(c.result);
    }
  });
});

describe('kids: star worlds', () => {
  it('every level parses to one piece and can be finished', () => {
    for (const l of LEVELS) {
      expect(l.map).toHaveLength(8);
      for (const row of l.map) expect(row).toHaveLength(8);
      const st = parseLevel(l);
      expect(st.piece, l.id).not.toBe('');
      expect(st.role, l.id).toBe(l.world);
      const best = fewestMoves(st);
      expect(best, l.id).toBeLessThan(12);
      expect(best, l.id).toBeGreaterThan(0);
    }
  });

  it('rooks stop at rocks; knights jump; pawns capture diagonally and promote', () => {
    const rook = { piece: 'a1', role: 'rook' as const, rocks: new Set(['a3']), enemies: new Map() };
    expect(kidMoves(rook)).toContain('a2');
    expect(kidMoves(rook)).not.toContain('a3');
    expect(kidMoves(rook)).toContain('h1');
    const knight = { piece: 'b1', role: 'knight' as const, rocks: new Set(['a1', 'b2', 'c2']), enemies: new Map() };
    expect(kidMoves(knight).sort()).toEqual(['a3', 'c3', 'd2']);
    const pawn = { piece: 'e2', role: 'pawn' as const, rocks: new Set<string>(), enemies: new Map([['d3', 'knight' as const], ['e3', 'pawn' as const]]) };
    expect(kidMoves(pawn)).toEqual(['d3']);
    const st = parseLevel(LEVELS.find((l) => l.id === 'pawn-3')!);
    let s = kidMove(st, 'g4');
    s = kidMove(kidMove(kidMove(kidMove(s, 'g5'), 'g6'), 'g7'), 'g8');
    expect(s.role).toBe('queen');
    s = kidMove(s, 'a2');
    expect(levelDone(s)).toBe(true);
  });

  it('medals are never zero', () => {
    expect(medal(3, 3)).toBe(3);
    expect(medal(5, 3)).toBe(2);
    expect(medal(50, 3)).toBe(1);
  });
});

describe('kids: mini-games', () => {
  it('find-the-piece always contains the asked piece', () => {
    const rand = seeded(1);
    for (let i = 0; i < 50; i++) {
      const r = findRound(rand);
      expect([...r.pieces.values()].some((p) => p.role === r.role)).toBe(true);
    }
  });

  it('check and mate rounds are legal and their answers really check / mate', () => {
    const rand = seeded(7);
    for (let i = 0; i < 20; i++) {
      for (const [r, mate] of [[checkRound(rand), false], [mateRound(rand), true]] as const) {
        const pos = new Chess(r.fen);
        expect(pos.turn()).toBe('w');
        expect(pos.inCheck()).toBe(false);
        expect(r.answers.length).toBeGreaterThan(0);
        for (const a of r.answers) {
          const after = new Chess(r.fen);
          after.move({ from: a.slice(0, 2), to: a.slice(2, 4), promotion: 'q' });
          expect(mate ? after.isCheckmate() : after.inCheck()).toBe(true);
        }
      }
    }
  });

  it('pawn race rules', () => {
    let b = pawnStart();
    expect(pawnMoves(b, 'white')).toHaveLength(16);
    expect(pawnWinner(b, 'white')).toBe(null);
    b = pawnPlay(b, ['e2', 'e4']);
    b = pawnPlay(b, ['d7', 'd5']);
    expect(pawnMoves(b, 'white')).toContainEqual(['e4', 'd5']);
    const lone = new Map([['a7', 'white' as const], ['h2', 'black' as const]]);
    expect(pawnBot(lone, 'white')).toEqual(['a7', 'a8']);
    expect(pawnWinner(pawnPlay(lone, ['a7', 'a8']), 'black')).toBe('white');
    const stuck = new Map([['a4', 'white' as const], ['a5', 'black' as const]]);
    expect(pawnWinner(stuck, 'white')).toBe('black'); // White cannot move
  });

  it('a whole pawn race between two bots always ends', () => {
    const rand = seeded(3);
    for (let game = 0; game < 20; game++) {
      let b = pawnStart();
      let turn: 'white' | 'black' = 'white';
      let winner = null;
      for (let i = 0; i < 200 && !winner; i++) {
        const m = pawnBot(b, turn, rand)!;
        b = pawnPlay(b, m);
        turn = turn === 'white' ? 'black' : 'white';
        winner = pawnWinner(b, turn);
      }
      expect(winner).not.toBe(null);
    }
  });
});

describe('database v3', () => {
  it('stores spars and repertoire moves, and deleting a profile removes them', async () => {
    const d = new AppDB('v3-test');
    await d.profiles.put({ username: 'me', displayName: 'me', addedAt: 0 });
    await d.spars.add({ profile: 'me', gambit: 'evans', role: 'played', result: 'win', at: 0, pgn: '' });
    await d.repertoire.bulkPut(linesToRows(['e4', 'e5', 'Nf3'], 'white', 'me', new Map(), 0).rows);
    expect(await d.spars.count()).toBe(1);
    expect(await d.repertoire.where('[profile+due]').between(['me', 0], ['me', 10]).count()).toBe(2);
    await d.deleteProfile('me');
    expect(await d.spars.count()).toBe(0);
    expect(await d.repertoire.count()).toBe(0);
    await d.delete();
  });
});
