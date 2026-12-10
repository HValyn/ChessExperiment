// Kid mode logic (no DOM): piece "star worlds", and generators for the mini-games.
// Star worlds use their own tiny move rules (one white piece, rocks, stars, sleeping enemies),
// because those positions have no kings and are not real chess positions.
import { Chess, type Square } from 'chess.js';

export type Role = 'rook' | 'bishop' | 'queen' | 'king' | 'knight' | 'pawn';
export type Sq = string; // "a1".."h8"

const FILES = 'abcdefgh';
const sq = (f: number, r: number): Sq => FILES[f] + (r + 1);
const fr = (s: Sq): [number, number] => [FILES.indexOf(s[0]), +s[1] - 1];
const onBoard = (f: number, r: number) => f >= 0 && f < 8 && r >= 0 && r < 8;

// ---------------------------------------------------------------- star worlds

export interface StarLevel {
  id: string;
  world: Role;
  tip: string; // read aloud by a grown-up
  map: string[]; // 8 rows, rank 8 first: R B Q K N P = your piece, * star, x rock, p n b r q = sleeping enemy to capture
}

export interface StarState {
  piece: Sq;
  role: Role;
  stars: Set<Sq>;
  rocks: Set<Sq>;
  enemies: Map<Sq, Role>;
}

const ROLE_OF: Record<string, Role> = { r: 'rook', b: 'bishop', q: 'queen', k: 'king', n: 'knight', p: 'pawn' };

export function parseLevel(level: StarLevel): StarState {
  const st: StarState = { piece: '', role: 'rook', stars: new Set(), rocks: new Set(), enemies: new Map() };
  level.map.forEach((row, i) => {
    [...row].forEach((ch, f) => {
      const s = sq(f, 7 - i);
      if (ch === '*') st.stars.add(s);
      else if (ch === 'x') st.rocks.add(s);
      else if (/[RBQKNP]/.test(ch)) {
        st.piece = s;
        st.role = ROLE_OF[ch.toLowerCase()];
      } else if (/[rbqknp]/.test(ch)) st.enemies.set(s, ROLE_OF[ch]);
    });
  });
  return st;
}

const STEPS: Record<string, [number, number][]> = {
  rook: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  bishop: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  knight: [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]],
};
STEPS.queen = [...STEPS.rook, ...STEPS.bishop];
STEPS.king = STEPS.queen;

/** Squares the piece can go to. Rocks block; enemies can be captured (and block what is behind). */
export function kidMoves(st: Pick<StarState, 'piece' | 'role' | 'rocks' | 'enemies'>): Sq[] {
  const [f, r] = fr(st.piece);
  const out: Sq[] = [];
  const free = (s: Sq) => !st.rocks.has(s) && !st.enemies.has(s);
  if (st.role === 'pawn') {
    if (onBoard(f, r + 1) && free(sq(f, r + 1))) {
      out.push(sq(f, r + 1));
      if (r === 1 && free(sq(f, r + 2))) out.push(sq(f, r + 2));
    }
    for (const df of [-1, 1]) if (onBoard(f + df, r + 1) && st.enemies.has(sq(f + df, r + 1))) out.push(sq(f + df, r + 1));
    return out;
  }
  const slide = st.role === 'rook' || st.role === 'bishop' || st.role === 'queen';
  for (const [df, dr] of STEPS[st.role]) {
    let x = f + df;
    let y = r + dr;
    while (onBoard(x, y)) {
      const s = sq(x, y);
      if (st.rocks.has(s)) break;
      out.push(s);
      if (st.enemies.has(s) || !slide) break;
      x += df;
      y += dr;
    }
  }
  return out;
}

/** Move the piece (collecting a star or capturing an enemy). A pawn on the last rank becomes a queen. */
export function kidMove(st: StarState, to: Sq): StarState {
  const stars = new Set(st.stars);
  const enemies = new Map(st.enemies);
  stars.delete(to);
  enemies.delete(to);
  const role = st.role === 'pawn' && to[1] === '8' ? 'queen' : st.role;
  return { piece: to, role, stars, rocks: st.rocks, enemies };
}

export const levelDone = (st: StarState) => st.stars.size === 0 && st.enemies.size === 0;

/** Fewest moves to collect everything (breadth-first search), or Infinity if impossible. */
export function fewestMoves(start: StarState): number {
  const targets = [...start.stars, ...start.enemies.keys()];
  const full = (1 << targets.length) - 1;
  const key = (s: StarState, mask: number) => `${s.piece}|${s.role}|${mask}`;
  const maskOf = (s: StarState) => targets.reduce((m, t, i) => (s.stars.has(t) || s.enemies.has(t) ? m : m | (1 << i)), 0);
  let frontier = [start];
  const seen = new Set([key(start, maskOf(start))]);
  for (let depth = 0; frontier.length; depth++) {
    const next: StarState[] = [];
    for (const s of frontier) {
      if (maskOf(s) === full) return depth;
      for (const to of kidMoves(s)) {
        const n = kidMove(s, to);
        const k = key(n, maskOf(n));
        if (!seen.has(k)) {
          seen.add(k);
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  return Infinity;
}

/** 3 stars for the shortest way, 2 for a little longer, 1 for any finish. Never zero. */
export function medal(moves: number, best: number): 1 | 2 | 3 {
  if (moves <= best) return 3;
  if (moves <= best + 2) return 2;
  return 1;
}

export const WORLDS: { role: Role; name: string; emoji: string }[] = [
  { role: 'rook', name: 'Rook', emoji: '🏰' },
  { role: 'bishop', name: 'Bishop', emoji: '⛪' },
  { role: 'queen', name: 'Queen', emoji: '👑' },
  { role: 'king', name: 'King', emoji: '🤴' },
  { role: 'knight', name: 'Knight', emoji: '🐴' },
  { role: 'pawn', name: 'Pawn', emoji: '🌱' },
];

export const LEVELS: StarLevel[] = [
  // Rook
  { id: 'rook-1', world: 'rook', tip: 'The rook goes in straight lines: up, down, left, right. Get the star!',
    map: ['........', '........', '........', '........', '*.......', '........', '........', 'R.......'] },
  { id: 'rook-2', world: 'rook', tip: 'Two stars. The rook can turn a corner, one move at a time.',
    map: ['........', '........', '.......*', '........', '........', '........', '........', 'R......*'] },
  { id: 'rook-3', world: 'rook', tip: 'Rocks are in the way. The rook cannot jump over them.',
    map: ['..*.....', '........', '..x.....', '........', '*.......', '........', 'x.......', 'R.x.*...'] },
  // Bishop
  { id: 'bishop-1', world: 'bishop', tip: 'The bishop goes diagonally, like a slide.',
    map: ['........', '........', '........', '........', '...*....', '........', '........', 'B.......'] },
  { id: 'bishop-2', world: 'bishop', tip: 'A bishop always stays on squares of the same colour.',
    map: ['........', '........', '.......*', '........', '........', '*...*...', '........', '..B.....'] },
  { id: 'bishop-3', world: 'bishop', tip: 'Find a way around the rocks!',
    map: ['.....*..', '........', '...x....', '........', '.*......', '........', '...x.*..', '..B.....'] },
  // Queen
  { id: 'queen-1', world: 'queen', tip: 'The queen moves like a rook AND a bishop. She is the strongest!',
    map: ['......*.', '........', '........', '*.......', '........', '........', '........', '...Q...*'] },
  { id: 'queen-2', world: 'queen', tip: 'Lots of stars. Can you get them in a few moves?',
    map: ['*......*', '........', '...x....', '........', '....*...', '........', '.x......', '*..Q...*'] },
  // King
  { id: 'king-1', world: 'king', tip: 'The king takes small steps: one square in any direction.',
    map: ['........', '........', '........', '........', '........', '..*.....', '........', '....K...'] },
  { id: 'king-2', world: 'king', tip: 'Walk around the rocks.',
    map: ['........', '........', '........', '...*....', '..xxx...', '........', '........', '...K....'] },
  // Knight
  { id: 'knight-1', world: 'knight', tip: 'The knight jumps in an L: two squares, then one to the side.',
    map: ['........', '........', '........', '........', '........', '..*.....', '........', '.N......'] },
  { id: 'knight-2', world: 'knight', tip: 'The knight can jump over rocks!',
    map: ['........', '........', '........', '........', '...*....', 'xxx.....', '.x*.....', 'xNx.....'] },
  { id: 'knight-3', world: 'knight', tip: 'Three stars. Hop, hop, hop!',
    map: ['........', '........', '........', '....*...', '........', '.*......', '....*...', '......N.'] },
  // Pawn
  { id: 'pawn-1', world: 'pawn', tip: 'Pawns walk forward. On their first move they may take two steps.',
    map: ['........', '........', '........', '........', '....*...', '........', '....P...', '........'] },
  { id: 'pawn-2', world: 'pawn', tip: 'Pawns capture diagonally. Catch the sleeping pieces!',
    map: ['........', '........', '........', '...*....', '..p.....', '...n....', '....P...', '........'] },
  { id: 'pawn-3', world: 'pawn', tip: 'When a pawn reaches the end, it becomes a QUEEN!',
    map: ['......*.', '........', '........', '........', '........', '........', '*.....P.', '........'] },
  // Capture worlds: sleeping enemies to catch
  { id: 'rook-4', world: 'rook', tip: 'Catch the sleeping pieces with your rook.',
    map: ['........', '...n....', '........', '........', '...*..b.', '........', '........', 'R.....p.'] },
  { id: 'knight-4', world: 'knight', tip: 'Catch them all with the knight.',
    map: ['........', '........', '........', '...p....', '........', '..b..r..', '........', '...N....'] },
];

// ---------------------------------------------------------------- mini-games (real chess)

type Rand = () => number;
const pick = <T,>(a: readonly T[], rand: Rand): T => a[Math.floor(rand() * a.length)];
const randSq = (rand: Rand): Sq => sq(Math.floor(rand() * 8), Math.floor(rand() * 8));

/** "Find the piece": some pieces on the board, tap one of the asked kind. */
export function findRound(rand: Rand = Math.random): { pieces: Map<Sq, { role: Role; color: 'white' | 'black' }>; role: Role } {
  const roles: Role[] = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'];
  const pieces = new Map<Sq, { role: Role; color: 'white' | 'black' }>();
  const target = pick(roles, rand);
  pieces.set(randSq(rand), { role: target, color: rand() < 0.5 ? 'white' : 'black' });
  while (pieces.size < 7) {
    const s = randSq(rand);
    if (!pieces.has(s)) pieces.set(s, { role: pick(roles, rand), color: rand() < 0.5 ? 'white' : 'black' });
  }
  return { pieces, role: target };
}

/** A random legal position: white king + `extra` white pieces vs a lone black king, White to move. */
function randomPosition(extra: string[], rand: Rand, blackKingOnEdge: boolean): Chess | null {
  const used = new Set<Sq>();
  const put = (s: Sq) => (used.has(s) ? null : (used.add(s), s));
  const g = new Chess();
  g.clear();
  let bk = randSq(rand);
  if (blackKingOnEdge) bk = pick(['a', 'h'], rand) + (1 + Math.floor(rand() * 8)) as Sq;
  const wk = randSq(rand);
  if (!put(bk) || !put(wk)) return null;
  g.put({ type: 'k', color: 'b' }, bk as Square);
  g.put({ type: 'k', color: 'w' }, wk as Square);
  for (const p of extra) {
    const s = randSq(rand);
    if (!put(s)) return null;
    g.put({ type: p as 'q', color: 'w' }, s as Square);
  }
  // Kings may not touch, and Black must not already be in check (it would be White's move).
  const [f1, r1] = fr(bk);
  const [f2, r2] = fr(wk);
  if (Math.abs(f1 - f2) <= 1 && Math.abs(r1 - r2) <= 1) return null;
  const fen = g.fen().replace(' b ', ' w ');
  const pos = new Chess();
  try {
    pos.load(fen);
  } catch {
    return null;
  }
  const flip = new Chess(fen.replace(' w ', ' b '), { skipValidation: true });
  if (flip.inCheck()) return null;
  return pos;
}

/** "Give check!": White to move; at least one move gives check (any of them is right). */
export function checkRound(rand: Rand = Math.random): { fen: string; answers: string[] } {
  for (;;) {
    const pos = randomPosition([pick(['q', 'r', 'b', 'n'], rand)], rand, false);
    if (!pos) continue;
    const answers = pos.moves({ verbose: true }).filter((m) => m.san.includes('+') || m.san.includes('#')).map((m) => m.from + m.to);
    if (answers.length) return { fen: pos.fen(), answers };
  }
}

/** "Checkmate in one": queen or rook vs a king on the edge; exactly the mating moves are right. */
export function mateRound(rand: Rand = Math.random): { fen: string; answers: string[] } {
  for (;;) {
    const pos = randomPosition([pick(['q', 'q', 'r'], rand)], rand, true);
    if (!pos) continue;
    const answers = pos.moves({ verbose: true }).filter((m) => m.san.endsWith('#')).map((m) => m.from + m.to);
    if (answers.length) return { fen: pos.fen(), answers };
  }
}

// ---------------------------------------------------------------- pawn race

/** Pawn race: only pawns. First to reach the far side wins; a side that cannot move loses. No en passant. */
export type PawnBoard = Map<Sq, 'white' | 'black'>;

export function pawnStart(): PawnBoard {
  const b: PawnBoard = new Map();
  for (const f of FILES) {
    b.set(f + '2', 'white');
    b.set(f + '7', 'black');
  }
  return b;
}

export function pawnMoves(b: PawnBoard, color: 'white' | 'black'): [Sq, Sq][] {
  const dir = color === 'white' ? 1 : -1;
  const home = color === 'white' ? 1 : 6;
  const out: [Sq, Sq][] = [];
  for (const [s, c] of b) {
    if (c !== color) continue;
    const [f, r] = fr(s);
    if (onBoard(f, r + dir) && !b.has(sq(f, r + dir))) {
      out.push([s, sq(f, r + dir)]);
      if (r === home && !b.has(sq(f, r + 2 * dir))) out.push([s, sq(f, r + 2 * dir)]);
    }
    for (const df of [-1, 1]) {
      const t = onBoard(f + df, r + dir) ? sq(f + df, r + dir) : null;
      if (t && b.get(t) && b.get(t) !== color) out.push([s, t]);
    }
  }
  return out;
}

export function pawnPlay(b: PawnBoard, [from, to]: [Sq, Sq]): PawnBoard {
  const n = new Map(b);
  const c = n.get(from)!;
  n.delete(from);
  n.set(to, c);
  return n;
}

/** The winner, if any, with `toMove` being the side about to move. */
export function pawnWinner(b: PawnBoard, toMove: 'white' | 'black'): 'white' | 'black' | null {
  for (const [s, c] of b) {
    if (c === 'white' && s[1] === '8') return 'white';
    if (c === 'black' && s[1] === '1') return 'black';
  }
  if (![...b.values()].includes('white')) return 'black';
  if (![...b.values()].includes('black')) return 'white';
  if (!pawnMoves(b, toMove).length) return toMove === 'white' ? 'black' : 'white';
  return null;
}

/** A gentle bot: wins if it can in one move, often (not always) captures, otherwise random. */
export function pawnBot(b: PawnBoard, color: 'white' | 'black', rand: Rand = Math.random): [Sq, Sq] | null {
  const moves = pawnMoves(b, color);
  if (!moves.length) return null;
  const last = color === 'white' ? '8' : '1';
  const winning = moves.filter(([, to]) => to[1] === last);
  if (winning.length) return winning[0];
  const captures = moves.filter(([, to]) => b.has(to));
  if (captures.length && rand() < 0.5) return pick(captures, rand);
  return pick(moves, rand);
}
