// Opponents for "Play" mode: human-like Maia bots, trap bots, and Stockfish levels.
// Strength labels are rough: nothing here is rating-calibrated yet.
import { Chess } from 'chess.js';
import { LEVELS, type Engine } from './engine';
import { Maia, sampleMove } from './maia';
import { trapMove, type Trap } from './traps';

export type Opponent =
  | { id: string; name: string; kind: 'maia'; rating: number; temperature: number }
  | { id: string; name: string; kind: 'trap'; rating: number; temperature: number }
  | { id: string; name: string; kind: 'stockfish'; level: number };

export const OPPONENTS: Opponent[] = [
  // Maia's weakest model is trained on ~1100 players. Sampling with a temperature > 1
  // flattens its move choice, which is how we get bots below that.
  { id: 'maia-1100-wild', name: 'Maia 1100 · wild (weakest)', kind: 'maia', rating: 1100, temperature: 1.6 },
  { id: 'maia-1100-human', name: 'Maia 1100 · human', kind: 'maia', rating: 1100, temperature: 1.0 },
  { id: 'maia-1100', name: 'Maia 1100 · steady', kind: 'maia', rating: 1100, temperature: 0.25 },
  { id: 'maia-1500-human', name: 'Maia 1500 · human', kind: 'maia', rating: 1500, temperature: 1.0 },
  { id: 'maia-1500', name: 'Maia 1500 · steady', kind: 'maia', rating: 1500, temperature: 0.25 },
  { id: 'maia-1900', name: 'Maia 1900 · steady', kind: 'maia', rating: 1900, temperature: 0.25 },
  { id: 'trap', name: 'Trap bot (sets opening traps, then Maia 1100)', kind: 'trap', rating: 1100, temperature: 0.5 },
  ...LEVELS.map((l, i) => ({ id: `sf-${i + 1}`, name: `Stockfish ${l.name}`, kind: 'stockfish' as const, level: i })),
];

const models = new Map<number, Promise<Maia>>();
/** Load a Maia model once and keep it in memory. */
export function loadMaia(rating: number): Promise<Maia> {
  if (!models.has(rating)) {
    const p = Maia.load(rating);
    p.catch(() => models.delete(rating)); // allow a retry after a failed load
    models.set(rating, p);
  }
  return models.get(rating)!;
}

export interface BotMove {
  uci: string;
  trap?: Trap; // set when a trap bot played a move from a trap line
}

/** FEN history from the game's start position to now (what Maia needs). */
export function fenHistory(game: Chess): string[] {
  const moves = game.history({ verbose: true });
  return moves.length ? [moves[0].before, ...moves.map((m) => m.after)] : [game.fen()];
}

/** Choose the bot's move in the game's current position. */
export async function chooseBotMove(opp: Opponent, game: Chess, getEngine: () => Engine): Promise<BotMove | null> {
  const fen = game.fen();
  const legal = game.moves({ verbose: true });
  if (!legal.length) return null;
  const toUci = (m: { from: string; to: string; promotion?: string }) => m.from + m.to + (m.promotion ?? '');

  if (opp.kind === 'trap') {
    const fromStart = !game.getHeaders().FEN;
    const botColor = game.turn() === 'w' ? 'white' : 'black';
    const t = fromStart ? trapMove(game.history(), botColor) : null;
    if (t) {
      const mv = new Chess(fen).move(t.san);
      return { uci: toUci(mv), trap: t.trap };
    }
  }

  if (opp.kind === 'maia' || opp.kind === 'trap') {
    const maia = await loadMaia(opp.rating);
    return { uci: sampleMove(maia.policy(fenHistory(game)), opp.temperature) };
  }

  const lvl = LEVELS[opp.level];
  if (Math.random() < lvl.randomMoveChance) return { uci: toUci(legal[Math.floor(Math.random() * legal.length)]) };
  const res = await getEngine().search(fen, `depth ${lvl.depth} movetime ${lvl.movetimeMs}`, lvl.skill);
  return res && res.bestMove !== '(none)' ? { uci: res.bestMove } : null;
}
