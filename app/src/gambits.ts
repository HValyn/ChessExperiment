// Gambits for "sparring": the data lives in gambits.json (also read by pipeline/gambit_stats.py),
// these are the pure helpers around it: which of your games reached each gambit, and how
// you score in each opening family.
import { Chess } from 'chess.js';
import data from './gambits.json';
import { openingFor, type OpeningBook } from './openings';

export interface Gambit {
  id: string;
  name: string;
  side: 'white' | 'black'; // the side that plays the gambit
  moves: string; // SAN from the start position up to the gambit move
  idea: string;
  plan: string[];
  defend: string;
  mistakes: string[];
}

export const GAMBITS: Gambit[] = data as Gambit[];

/** Per-gambit numbers from pipeline/gambit_stats.py (public/gambit-stats.json), if it was run. */
export interface GambitStatsFile {
  source: string; // e.g. "lichess 2025-10, first 2000000 games"
  band: [number, number];
  speeds: string[];
  games: number; // games scanned in the band
  gambits: Record<string, { games: number; wins: number; draws: number; losses: number }>; // gambit side's view
}

let statsFile: Promise<GambitStatsFile | null> | null = null;
/** The optional stats file; null if the pipeline has not been run. */
export function loadGambitStats(): Promise<GambitStatsFile | null> {
  statsFile ??= fetch(`${import.meta.env.BASE_URL}gambit-stats.json`)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  return statsFile;
}

/**
 * The first `max` SAN moves of a PGN, without using chess.js (fast enough for thousands of games).
 * Strips headers, {comments}, (variations), move numbers, NAGs, results and !? marks.
 */
export function sanTokens(pgn: string, max = 30): string[] {
  const body = pgn
    .replace(/^\s*\[.*\]\s*$/gm, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/;[^\n]*/g, ' ');
  // Remove (nested) variations.
  let flat = '';
  let depth = 0;
  for (const ch of body) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0) flat += ch;
  }
  const out: string[] = [];
  for (let tok of flat.split(/\s+/)) {
    tok = tok.replace(/^\d+\.(\.\.)?/, '').replace(/[!?]+$/, '');
    if (!tok || /^\$\d+$/.test(tok) || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok)) continue;
    out.push(tok);
    if (out.length >= max) break;
  }
  return out;
}

export interface Score {
  games: number;
  wins: number;
  draws: number;
  losses: number;
}

const empty = (): Score => ({ games: 0, wins: 0, draws: 0, losses: 0 });
function add(s: Score, result: 'win' | 'loss' | 'draw') {
  s.games++;
  if (result === 'win') s.wins++;
  else if (result === 'loss') s.losses++;
  else s.draws++;
}
/** Score as a percentage: win = 1, draw = 0.5. */
export const scorePct = (s: Score) => (s.games ? (100 * (s.wins + s.draws / 2)) / s.games : 0);

export interface MyGame {
  pgn: string;
  color: 'white' | 'black';
  result: 'win' | 'loss' | 'draw';
}

/** For each gambit: your games where it appeared, split by whether you played it or faced it. */
export function gambitsInGames(games: MyGame[]): Map<string, { played: Score; faced: Score }> {
  const out = new Map(GAMBITS.map((g) => [g.id, { played: empty(), faced: empty() }]));
  const lines = GAMBITS.map((g) => ({ g, line: g.moves.split(' ') }));
  for (const game of games) {
    const sans = sanTokens(game.pgn, 12);
    for (const { g, line } of lines) {
      if (line.length > sans.length || !line.every((m, i) => sans[i] === m)) continue;
      const s = out.get(g.id)!;
      add(g.side === game.color ? s.played : s.faced, game.result);
    }
  }
  return out;
}

/** Opening family ("Italian Game", "Sicilian Defense"...) -> your score, per colour. Most played first. */
export function openingStats(games: MyGame[], book: OpeningBook): { name: string; color: 'white' | 'black'; score: Score }[] {
  const map = new Map<string, { name: string; color: 'white' | 'black'; score: Score }>();
  for (const game of games) {
    const pos = new Chess();
    const fens = [pos.fen()];
    for (const san of sanTokens(game.pgn, 20)) {
      try {
        pos.move(san);
      } catch {
        break;
      }
      fens.push(pos.fen());
    }
    const op = openingFor(fens, book);
    const name = op ? op.name.split(':')[0] : 'Unknown';
    const key = `${game.color}|${name}`;
    if (!map.has(key)) map.set(key, { name, color: game.color, score: empty() });
    add(map.get(key)!.score, game.result);
  }
  return [...map.values()].sort((a, b) => b.score.games - a.score.games);
}
