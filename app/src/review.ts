// Game review: evaluate every position with Stockfish (cached in IndexedDB), label moves by
// how much win percentage they lost (Lichess-style), compute accuracy, and turn your
// mistakes into drill puzzles. The maths is pure and unit-tested; only analyseGame() needs
// the engine and the database.
import { Chess, type Move } from 'chess.js';
import type { AppDB, EvalRecord, Puzzle } from './db';
import { whiteWinPercent, type Engine } from './engine';
import { pvToSan } from './san';

/** Search depth for reviews: a bit lower than live analysis, since every position is searched. */
export const REVIEW_DEPTH = /Android|iPhone|iPad|Mobile/i.test(globalThis.navigator?.userAgent ?? '') ? 11 : 13;

/**
 * Win-percentage loss (mover's point of view, 0..100 scale) that earns each label.
 * Lichess uses 0.1 / 0.2 / 0.3 in "winning chances" (-1..1), which is 5 / 10 / 15 here.
 */
export const THRESHOLDS = { inaccuracy: 5, mistake: 10, blunder: 15 } as const;
export type Label = keyof typeof THRESHOLDS;

export interface PlyEval {
  cp?: number; // White's point of view
  mate?: number; // White's point of view
  best?: string; // UCI
  pv?: string[]; // UCI, starting with best
  depth: number;
}

export interface MoveReview {
  ply: number; // 1-based half-move number
  san: string;
  uci: string;
  color: 'white' | 'black';
  winBefore: number; // mover's win% before the move
  winAfter: number; // mover's win% after the move
  loss: number;
  label?: Label;
  accuracy: number; // 0..100
}

const posKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

/** Mover's win% from a White-POV evaluation. */
export function winFor(e: Pick<PlyEval, 'cp' | 'mate'>, white: boolean): number {
  const w = whiteWinPercent(e);
  return white ? w : 100 - w;
}

export function labelFor(loss: number): Label | undefined {
  if (loss >= THRESHOLDS.blunder) return 'blunder';
  if (loss >= THRESHOLDS.mistake) return 'mistake';
  if (loss >= THRESHOLDS.inaccuracy) return 'inaccuracy';
  return undefined;
}

/** Lichess per-move accuracy from win% before/after (mover's view). */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  const loss = Math.max(0, winBefore - winAfter);
  const acc = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
  return Math.max(0, Math.min(100, acc));
}

/** Review every move, given evals for positions 0..n (evals[i] = position after i moves). */
export function reviewMoves(moves: Move[], evals: PlyEval[]): MoveReview[] {
  return moves.map((m, i) => {
    const white = m.color === 'w';
    const winBefore = winFor(evals[i], white);
    const winAfter = winFor(evals[i + 1], white);
    const loss = Math.max(0, winBefore - winAfter);
    // Playing the engine's own best move is never labelled, even if a deeper look disagrees.
    const playedBest = evals[i].best === m.from + m.to + (m.promotion ?? '');
    return {
      ply: i + 1,
      san: m.san,
      uci: m.from + m.to + (m.promotion ?? ''),
      color: white ? 'white' : 'black',
      winBefore,
      winAfter,
      loss,
      label: playedBest ? undefined : labelFor(loss),
      accuracy: moveAccuracy(winBefore, winAfter),
    };
  });
}

/** Accuracy (simple mean of move accuracies) and label counts for one side. */
export function summarise(reviews: MoveReview[], color: 'white' | 'black') {
  const mine = reviews.filter((r) => r.color === color);
  const counts = { inaccuracy: 0, mistake: 0, blunder: 0 };
  for (const r of mine) if (r.label) counts[r.label]++;
  const accuracy = mine.length ? mine.reduce((a, r) => a + r.accuracy, 0) / mine.length : undefined;
  return { accuracy, counts };
}

/**
 * Your mistakes and blunders as puzzles. Skipped: positions that were already lost
 * (win% below 15 before the move) and moves with no engine best move.
 */
export function puzzlesFrom(
  reviews: MoveReview[],
  evals: PlyEval[],
  moves: Move[],
  opts: { profile: string; url: string; color: 'white' | 'black'; source: string; now: number },
): Puzzle[] {
  const out: Puzzle[] = [];
  for (const r of reviews) {
    if (r.color !== opts.color || (r.label !== 'mistake' && r.label !== 'blunder')) continue;
    const e = evals[r.ply - 1];
    if (!e.best || e.best === r.uci || r.winBefore < 15) continue;
    const fen = moves[r.ply - 1].before;
    out.push({
      id: `${opts.profile}|${opts.url}|${r.ply}`,
      profile: opts.profile,
      url: opts.url,
      ply: r.ply,
      fen,
      best: e.best,
      bestLine: pvToSan(fen, e.pv ?? [e.best], 6),
      played: r.san,
      label: r.label,
      winBefore: Math.round(r.winBefore),
      source: opts.source,
      box: 0,
      due: opts.now,
      attempts: 0,
      correct: 0,
    });
  }
  return out;
}

/** Remaining clock (seconds) after each move, per side, from the PGN's [%clk] comments. */
export function clockSeries(game: Chess): { white: [number, number][]; black: [number, number][] } {
  const byFen = new Map(game.getComments().map((c) => [c.fen, c.comment]));
  const out = { white: [] as [number, number][], black: [] as [number, number][] };
  game.history({ verbose: true }).forEach((m, i) => {
    const c = byFen.get(m.after)?.match(/\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/);
    if (c) (m.color === 'w' ? out.white : out.black).push([i + 1, Number(c[1]) * 3600 + Number(c[2]) * 60 + Number(c[3])]);
  });
  return out;
}

/** Stable key for a game: its Chess.com URL, or a hash of its PGN for games played here. */
export function gameKey(game: Chess): string {
  const link = game.getHeaders().Link;
  if (link) return link;
  let h = 0x811c9dc5; // FNV-1a
  const s = game.pgn();
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return `local:${h.toString(16)}`;
}

/** Evaluation of a finished position (no engine needed), or null. */
function terminalEval(pos: Chess): PlyEval | null {
  if (pos.isCheckmate()) return { mate: pos.turn() === 'w' ? -1 : 1, depth: 99 };
  if (pos.isDraw() || pos.isStalemate()) return { cp: 0, depth: 99 };
  return null;
}

/**
 * Evaluate positions 0..n of the game. Uses/fills the IndexedDB cache.
 * Returns null if cancelled (or the engine was taken over by something else).
 */
export async function analyseGame(
  game: Chess,
  engine: Engine,
  db: AppDB,
  opts: { depth?: number; onProgress?: (done: number, total: number) => void; cancelled?: () => boolean } = {},
): Promise<PlyEval[] | null> {
  const depth = opts.depth ?? REVIEW_DEPTH;
  const moves = game.history({ verbose: true });
  const fens = moves.length ? [moves[0].before, ...moves.map((m) => m.after)] : [game.fen()];
  const evals: PlyEval[] = [];
  for (const [i, fen] of fens.entries()) {
    if (opts.cancelled?.()) return null;
    opts.onProgress?.(i, fens.length);
    const pos = new Chess(fen);
    const term = terminalEval(pos);
    if (term) {
      evals.push(term);
      continue;
    }
    const key = posKey(fen);
    const cached = await db.evals.get(key);
    if (cached && cached.depth >= depth) {
      evals.push(cached);
      continue;
    }
    const res = await engine.search(fen, `depth ${depth}`, 20);
    if (!res || !res.info) return null; // superseded by another search
    const e: EvalRecord = {
      fen: key,
      depth: res.info.depth,
      cp: res.info.cp,
      mate: res.info.mate,
      best: res.bestMove,
      pv: res.info.pv.slice(0, 6),
    };
    await db.evals.put(e);
    evals.push(e);
  }
  opts.onProgress?.(fens.length, fens.length);
  return evals;
}

/** Evaluate one position (cached in IndexedDB like the review). Null if the engine was taken over. */
export async function evalPosition(fen: string, engine: Engine, db: AppDB, depth: number): Promise<PlyEval | null> {
  const term = terminalEval(new Chess(fen));
  if (term) return term;
  const key = posKey(fen);
  const cached = await db.evals.get(key);
  if (cached && cached.depth >= depth) return cached;
  const res = await engine.search(fen, `depth ${depth}`, 20);
  if (!res || !res.info) return null;
  const e: EvalRecord = { fen: key, depth: res.info.depth, cp: res.info.cp, mate: res.info.mate, best: res.bestMove, pv: res.info.pv.slice(0, 6) };
  await db.evals.put(e);
  return e;
}

/** "+0.35", "-1.20" or "#3" from White's point of view. */
export function formatEval(e: Pick<PlyEval, 'cp' | 'mate'>): string {
  if (e.mate !== undefined) return `#${e.mate}`;
  return ((e.cp ?? 0) / 100).toFixed(2).replace(/^(?!-)/, '+');
}
