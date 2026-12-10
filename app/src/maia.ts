// Maia-1 (human-like move prediction, https://maiachess.com) running in plain TypeScript.
// The network is tiny (6 residual blocks x 64 filters on an 8x8 board, ~38M multiply-adds),
// so a direct implementation takes tens of milliseconds and saves shipping a 15 MB
// onnxruntime-web WASM. Weights come from pipeline/maia_export.py (batch norm already folded).
//
// Encoding follows Leela Chess Zero's classical 112-plane input (lc0 src/neural/encoder.cc):
// 8 history positions x 13 planes (our P N B R Q K, their P N B R Q K, repetition), then
// castling x4, black-to-move, rule-50 count, zeros, ones. Everything is seen from the side to
// move: when Black is to move, ranks are mirrored and "ours" means Black's pieces.
import { Chess } from 'chess.js';
import policyPairs from './maia-policy.json';

const F = 64; // filters
const SQ = 64;
const PIECES = ['p', 'n', 'b', 'r', 'q', 'k'] as const;

// conv output index (plane*64 + square) for each lc0 move string (seen from White's side).
const POLICY: [number, string][] = policyPairs as [number, string][];

// ---------- weights ----------

interface Conv {
  w: Float32Array; // [out][in][3][3]
  b: Float32Array;
  cin: number;
  cout: number;
}
interface Block {
  c1: Conv;
  c2: Conv;
  w1: Float32Array; // [8][64]
  b1: Float32Array;
  w2: Float32Array; // [128][8]
  b2: Float32Array;
}
interface Weights {
  input: Conv;
  blocks: Block[];
  policy1: Conv;
  policy: Conv;
}

function halfToFloat(h: number): number {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const f = h & 0x3ff;
  if (e === 0) return s * 2 ** -14 * (f / 1024);
  if (e === 31) return f ? NaN : s * Infinity;
  return s * 2 ** (e - 15) * (1 + f / 1024);
}

/** Parse a .bin written by pipeline/maia_export.py: u32 header length, JSON header, fp16 data. */
export function parseWeights(buf: ArrayBuffer): Weights {
  const view = new DataView(buf);
  const hlen = view.getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hlen)));
  if (header.format !== 'maia1-se-fp16' || header.filters !== F) throw new Error('Unsupported Maia weights file');
  const all = new Float32Array(header.floats);
  for (let i = 0; i < all.length; i++) all[i] = halfToFloat(view.getUint16(4 + hlen + 2 * i, true));

  let pos = 0;
  const take = (n: number) => all.subarray(pos, (pos += n));
  const conv = (cin: number, cout: number): Conv => ({ w: take(cout * cin * 9), b: take(cout), cin, cout });
  const input = conv(112, F);
  const blocks: Block[] = [];
  for (let i = 0; i < header.blocks; i++) {
    blocks.push({ c1: conv(F, F), c2: conv(F, F), w1: take(header.se * F), b1: take(header.se), w2: take(2 * F * header.se), b2: take(2 * F) });
  }
  const policy1 = conv(F, F);
  const policy = conv(F, 80);
  if (pos !== all.length) throw new Error('Maia weights file has the wrong size');
  return { input, blocks, policy1, policy };
}

// ---------- forward pass ----------

/** 3x3 convolution with zero padding (cross-correlation, like lc0/cuDNN), plus bias.
 *  The input is copied into 10x10 zero-padded tiles so the inner loops need no bounds checks. */
const padded = new Float32Array(112 * 100);
const accBuf = new Float32Array(SQ);
function conv3x3(x: Float32Array, c: Conv, out: Float32Array) {
  padded.fill(0, 0, c.cin * 100);
  for (let i = 0; i < c.cin; i++) {
    for (let y = 0; y < 8; y++) {
      for (let xx = 0; xx < 8; xx++) padded[i * 100 + (y + 1) * 10 + xx + 1] = x[i * SQ + y * 8 + xx];
    }
  }
  for (let o = 0; o < c.cout; o++) {
    const ob = o * SQ;
    const bias = c.b[o];
    const acc = accBuf.fill(bias);
    for (let i = 0; i < c.cin; i++) {
      const pb = i * 100;
      const wb = (o * c.cin + i) * 9;
      for (let ky = 0; ky < 3; ky++) {
        for (let kx = 0; kx < 3; kx++) {
          const w = c.w[wb + ky * 3 + kx];
          if (w === 0) continue;
          const tap = pb + ky * 10 + kx;
          for (let y = 0; y < 8; y++) {
            const a = y * 8;
            const p = tap + y * 10;
            acc[a] += w * padded[p];
            acc[a + 1] += w * padded[p + 1];
            acc[a + 2] += w * padded[p + 2];
            acc[a + 3] += w * padded[p + 3];
            acc[a + 4] += w * padded[p + 4];
            acc[a + 5] += w * padded[p + 5];
            acc[a + 6] += w * padded[p + 6];
            acc[a + 7] += w * padded[p + 7];
          }
        }
      }
    }
    out.set(acc, ob);
  }
}

const relu = (a: Float32Array) => {
  for (let i = 0; i < a.length; i++) if (a[i] < 0) a[i] = 0;
};

/** Raw policy logits: 80 planes x 64 squares (only the first 73 planes are used). */
export const POLICY_TABLE = POLICY;

export function forward(wt: Weights, planes: Float32Array): Float32Array {
  let x = new Float32Array(F * SQ);
  let y = new Float32Array(F * SQ);
  const z = new Float32Array(F * SQ);
  conv3x3(planes, wt.input, x);
  relu(x);
  const se = wt.blocks[0]?.b1.length ?? 8;
  const pool = new Float32Array(F);
  const hidden = new Float32Array(se);
  for (const b of wt.blocks) {
    conv3x3(x, b.c1, y);
    relu(y);
    conv3x3(y, b.c2, z);
    // Squeeze-excitation: per-channel gate (sigmoid) and bias from the channel means.
    for (let c = 0; c < F; c++) {
      let s = 0;
      for (let k = 0; k < SQ; k++) s += z[c * SQ + k];
      pool[c] = s / SQ;
    }
    for (let h = 0; h < se; h++) {
      let s = b.b1[h];
      for (let c = 0; c < F; c++) s += b.w1[h * F + c] * pool[c];
      hidden[h] = Math.max(0, s);
    }
    for (let c = 0; c < F; c++) {
      let g = b.b2[c];
      let beta = b.b2[F + c];
      for (let h = 0; h < se; h++) {
        g += b.w2[c * se + h] * hidden[h];
        beta += b.w2[(F + c) * se + h] * hidden[h];
      }
      const gate = 1 / (1 + Math.exp(-g));
      for (let k = 0; k < SQ; k++) {
        const i = c * SQ + k;
        y[i] = Math.max(0, gate * z[i] + beta + x[i]);
      }
    }
    [x, y] = [y, x];
  }
  conv3x3(x, wt.policy1, y);
  relu(y);
  const out = new Float32Array(80 * SQ);
  conv3x3(y, wt.policy, out);
  return out;
}

// ---------- input encoding ----------

/** Position identity for repetition counting: board, side, castling, en passant. */
const posKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
const START = posKey(new Chess().fen());

/**
 * Encode the position after `fens` (oldest first, current last) as 112 planes of 64.
 * Missing history is left empty when the game started from the normal start position,
 * and otherwise repeats the first known position (lc0's default "fen_only" history fill).
 */
export function encode(fens: string[]): Float32Array {
  const planes = new Float32Array(112 * SQ);
  const cur = fens[fens.length - 1].split(' ');
  const black = cur[1] === 'b';
  const us = black ? 'b' : 'w';
  // Square index from the mover's point of view: rank 0 is the mover's back rank.
  const idx = (file: number, rank: number) => (black ? 7 - rank : rank) * 8 + file;

  const counts = new Map<string, number>();
  const reps = fens.map((f) => {
    const k = posKey(f);
    const n = counts.get(k) ?? 0;
    counts.set(k, n + 1);
    return n; // times this position occurred earlier
  });

  for (let h = 0; h < 8; h++) {
    let hi = fens.length - 1 - h;
    if (hi < 0) {
      if (posKey(fens[0]) === START) break;
      hi = 0;
    }
    const base = h * 13;
    const rows = fens[hi].split(' ')[0].split('/'); // rows[0] is rank 8
    for (let r = 0; r < 8; r++) {
      let file = 0;
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') {
          file += Number(ch);
          continue;
        }
        const isWhite = ch === ch.toUpperCase();
        const mine = (isWhite ? 'w' : 'b') === us;
        const p = PIECES.indexOf(ch.toLowerCase() as (typeof PIECES)[number]);
        planes[(base + (mine ? 0 : 6) + p) * SQ + idx(file, 7 - r)] = 1;
        file++;
      }
    }
    if (reps[hi] >= 1) planes.fill(1, (base + 12) * SQ, (base + 13) * SQ);
  }

  const castling = cur[2];
  const has = (c: string) => castling.includes(c);
  const fillPlane = (p: number, v: number) => planes.fill(v, p * SQ, (p + 1) * SQ);
  if (has(black ? 'q' : 'Q')) fillPlane(104, 1);
  if (has(black ? 'k' : 'K')) fillPlane(105, 1);
  if (has(black ? 'Q' : 'q')) fillPlane(106, 1);
  if (has(black ? 'K' : 'k')) fillPlane(107, 1);
  if (black) fillPlane(108, 1);
  fillPlane(109, Number(cur[4]));
  fillPlane(111, 1);
  return planes;
}

// ---------- moves ----------

/** lc0 move string (mover's view) -> real squares. Suffix q/r/b kept; knight promotion has none. */
function toRealSquares(m: string, black: boolean): string {
  const flip = (sq: string) => (black ? sq[0] + (9 - Number(sq[1])) : sq);
  return flip(m.slice(0, 2)) + flip(m.slice(2, 4)) + m.slice(4);
}

/** Convert castling from chess.js style (e1g1) to lc0 style (e1h1). */
function lc0Castle(uci: string, san: string): string {
  if (san.startsWith('O-O-O')) return uci.slice(0, 2) + 'a' + uci[3];
  if (san.startsWith('O-O')) return uci.slice(0, 2) + 'h' + uci[3];
  return uci;
}

export class Maia {
  constructor(
    private wt: Weights,
    readonly rating: number,
  ) {}

  static async load(rating: number): Promise<Maia> {
    const res = await fetch(`${import.meta.env.BASE_URL}maia/maia-${rating}.bin`);
    if (!res.ok) throw new Error(`Could not load Maia ${rating} (HTTP ${res.status})`);
    return new Maia(parseWeights(await res.arrayBuffer()), rating);
  }

  /**
   * Probability of each legal move (UCI, e.g. "e2e4", "e7e8q") after the given history
   * (FENs oldest first, current position last). Probabilities sum to 1 over legal moves.
   */
  policy(fens: string[]): Map<string, number> {
    const fen = fens[fens.length - 1];
    const black = fen.split(' ')[1] === 'b';
    const logits = forward(this.wt, encode(fens));
    const byMove = new Map<string, number>();
    for (const [i, m] of POLICY) byMove.set(toRealSquares(m, black), logits[i]);

    const legal = new Chess(fen).moves({ verbose: true });
    const scored = legal.map((mv) => {
      const uci = mv.from + mv.to + (mv.promotion ?? '');
      const key = lc0Castle(mv.from + mv.to, mv.san) + (mv.promotion && mv.promotion !== 'n' ? mv.promotion : '');
      return [uci, byMove.get(key) ?? -Infinity] as const;
    });
    const max = Math.max(...scored.map((s) => s[1]));
    const exps = scored.map(([u, l]) => [u, Math.exp(l - max)] as const);
    const total = exps.reduce((a, e) => a + e[1], 0);
    return new Map(exps.map(([u, e]) => [u, e / total]));
  }
}

/**
 * Pick a move from a probability map. temperature 0 = always the most likely move;
 * 1 = sample exactly like the human distribution; >1 = flatter, i.e. weaker/wilder.
 */
export function sampleMove(probs: Map<string, number>, temperature: number, rand = Math.random): string {
  const entries = [...probs.entries()];
  if (temperature <= 0) return entries.reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  const w = entries.map(([, p]) => p ** (1 / temperature));
  const total = w.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let i = 0; i < entries.length; i++) {
    r -= w[i];
    if (r <= 0) return entries[i][0];
  }
  return entries[entries.length - 1][0];
}
