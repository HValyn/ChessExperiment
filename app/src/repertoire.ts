// Opening repertoire: the moves YOU want to play. Stored per position ("in this position I play X"),
// so lines that share moves or transpose need no special handling. Each of your moves is a
// spaced-repetition card, trained in the Train tab.
import { Chess } from 'chess.js';
import type { RepertoireMove } from './db';

export const fenKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

/** Your moves along a SAN line from the start position. Throws on an illegal line. */
export function yourMoves(line: string[], color: 'white' | 'black'): { fen: string; line: string[]; san: string }[] {
  const pos = new Chess();
  const out: { fen: string; line: string[]; san: string }[] = [];
  line.forEach((san, i) => {
    const mine = (pos.turn() === 'w') === (color === 'white');
    const fen = fenKey(pos.fen());
    const played = pos.move(san).san; // normalises e.g. "Nf3+" vs "Nf3"
    if (mine) out.push({ fen, line: line.slice(0, i), san: played });
  });
  return out;
}

/**
 * Rows to store for a new line. A position you already have keeps its card (and its progress)
 * if the move is the same; a different move replaces it (you changed your mind).
 */
export function linesToRows(
  line: string[],
  color: 'white' | 'black',
  profile: string,
  existing: Map<string, RepertoireMove>,
  now: number,
): { rows: RepertoireMove[]; added: number; replaced: number } {
  const rows: RepertoireMove[] = [];
  let added = 0;
  let replaced = 0;
  for (const m of yourMoves(line, color)) {
    const id = `${profile}|${color}|${m.fen}`;
    const old = existing.get(id);
    if (old && old.san === m.san) continue;
    if (old) replaced++;
    else added++;
    rows.push({ id, profile, color, fen: m.fen, line: m.line, san: m.san, addedAt: now, box: 0, due: now, attempts: 0, correct: 0 });
  }
  return { rows, added, replaced };
}

/**
 * A simple, sound starter repertoire for club players: open games with e4 as White, ...e5 and
 * ...d5 as Black. Short lines on purpose; add your own from the Board.
 */
export const STARTER: { color: 'white' | 'black'; name: string; moves: string }[] = [
  { color: 'white', name: 'Italian vs ...e5', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O' },
  { color: 'white', name: 'Italian vs Two Knights', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7 O-O O-O' },
  { color: 'white', name: 'Philidor', moves: 'e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6 Nc3' },
  { color: 'white', name: 'Petrov', moves: 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4' },
  { color: 'white', name: 'Alapin vs Sicilian', moves: 'e4 c5 c3 d5 exd5 Qxd5 d4' },
  { color: 'white', name: 'Alapin vs ...Nf6', moves: 'e4 c5 c3 Nf6 e5 Nd5 d4' },
  { color: 'white', name: 'French', moves: 'e4 e6 d4 d5 Nc3 Nf6 Bg5' },
  { color: 'white', name: 'Caro-Kann', moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6' },
  { color: 'white', name: 'Scandinavian', moves: 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3' },
  { color: 'black', name: 'Italian (Two Knights)', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7 O-O O-O' },
  { color: 'black', name: 'Fried Liver defence', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5' },
  { color: 'black', name: 'Ruy Lopez', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7' },
  { color: 'black', name: 'Scotch', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nc3 Bb4' },
  { color: 'black', name: 'Vienna', moves: 'e4 e5 Nc3 Nf6 Bc4 Nc6 d3 Bc5' },
  { color: 'black', name: "Queen's Gambit Declined", moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7' },
  { color: 'black', name: 'London', moves: 'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6' },
  { color: 'black', name: 'vs Nf3', moves: 'Nf3 d5 g3 Nf6 Bg2 e6' },
  { color: 'black', name: 'vs English', moves: 'c4 e5 Nc3 Nf6 Nf3 Nc6' },
];
