import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { encode, forward, Maia, parseWeights, sampleMove } from '../src/maia';

function loadWeights(rating: number) {
  const buf = readFileSync(`public/maia/maia-${rating}.bin`);
  return parseWeights(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}
const maia = new Maia(loadWeights(1100), 1100);

/** FEN history (oldest first) after playing SAN moves from `start`. */
function history(moves: string, start?: string): string[] {
  const g = new Chess(start);
  const out = [g.fen()];
  for (const m of moves.split(' ').filter(Boolean)) {
    g.move(m);
    out.push(g.fen());
  }
  return out;
}
const top = (fens: string[]) => [...maia.policy(fens).entries()].sort((a, b) => b[1] - a[1])[0][0];

describe('Maia forward pass', () => {
  it('matches the NumPy reference implementation (pipeline/maia_export.py, unfolded batch norm)', () => {
    const vec = JSON.parse(readFileSync('test/maia-vector.json', 'utf8'));
    const out = forward(loadWeights(vec.rating), Float32Array.from(vec.planes));
    let maxErr = 0;
    for (let i = 0; i < vec.logits.length; i++) maxErr = Math.max(maxErr, Math.abs(out[i] - vec.logits[i]));
    expect(maxErr).toBeLessThan(0.05); // fp16 weights vs float32 reference
  });
});

describe('Maia encoding', () => {
  it('encodes the start position from White\'s side', () => {
    const p = encode(history(''));
    const plane = (n: number) => Array.from(p.subarray(n * 64, n * 64 + 64));
    expect(plane(0).slice(8, 16)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]); // our pawns on rank 2
    expect(plane(5)[4]).toBe(1); // our king on e1
    expect(plane(11)[60]).toBe(1); // their king on e8
    expect(plane(13).every((v) => v === 0)).toBe(true); // no history before the start position
    expect(plane(104)[0] + plane(105)[0] + plane(106)[0] + plane(107)[0]).toBe(4); // all castling rights
    expect(plane(108)[0]).toBe(0); // white to move
    expect(plane(111)[0]).toBe(1);
  });

  it('mirrors the board when Black is to move', () => {
    const p = encode(history('e4'));
    const plane = (n: number) => Array.from(p.subarray(n * 64, n * 64 + 64));
    expect(plane(0).slice(8, 16)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]); // Black's pawns, seen from Black
    expect(plane(5)[4]).toBe(1); // Black king on its own back rank, e-file
    expect(plane(6)[4 * 8 + 4]).toBe(1); // White's e4 pawn, mirrored: rank index 4 (it looks like e5 from Black's side)
    expect(plane(13 + 6)[1 * 8 + 4]).toBe(0); // previous position: White pawn was still on e2...
    expect(plane(13 + 6)[6 * 8 + 4]).toBe(1); // ...which is rank 7 from Black's side
    expect(plane(108)[0]).toBe(1);
  });

  it('marks repetitions', () => {
    const p = encode(history('Nf3 Nf6 Ng1 Ng8'));
    expect(p[12 * 64]).toBe(1); // current position = start position seen before
    expect(p[(13 + 12) * 64]).toBe(0);
  });
});

describe('Maia predictions', () => {
  it('plays human openings', () => {
    expect(['e2e4', 'd2d4']).toContain(top(history('')));
    expect(top(history('e4 e5 Nf3'))).toBe('b8c6');
    expect(top(history('e4 c5 Nf3 d6 d4 cxd4'))).toBe('f3d4');
  });

  it('finds the Scholar\'s mate an 1100 would find', () => {
    expect(top(history('e4 e5 Qh5 Nc6 Bc4 Nf6'))).toBe('h5f7');
  });

  it('understands castling for both colours (lc0 encodes it as king-takes-rook)', () => {
    const w = maia.policy(history('e4 e5 Nf3 Nc6 Bc4 Bc5'));
    expect(w.get('e1g1')!).toBeGreaterThan(0.05);
    const b = maia.policy(history('d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3'));
    expect(b.get('e8g8')!).toBeGreaterThan(0.1);
  });

  it('prefers queening, and still scores under-promotions', () => {
    const fens = history('', '8/P6k/8/8/8/8/8/K7 w - - 0 1');
    const p = maia.policy(fens);
    expect(top(fens)).toBe('a7a8q');
    expect(p.has('a7a8n')).toBe(true);
    expect(p.get('a7a8n')!).toBeGreaterThan(0);
  });

  it('returns a probability for every legal move, summing to 1', () => {
    const fens = history('e4 e5 Nf3 Nc6 Bb5 a6');
    const p = maia.policy(fens);
    expect(p.size).toBe(new Chess(fens.at(-1)).moves().length);
    expect([...p.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
  });
});

describe('sampleMove', () => {
  const probs = new Map([
    ['a', 0.7],
    ['b', 0.2],
    ['c', 0.1],
  ]);
  it('temperature 0 always picks the most likely move', () => {
    expect(sampleMove(probs, 0, () => 0.999)).toBe('a');
  });
  it('temperature 1 samples the distribution', () => {
    expect(sampleMove(probs, 1, () => 0.5)).toBe('a');
    expect(sampleMove(probs, 1, () => 0.8)).toBe('b');
    expect(sampleMove(probs, 1, () => 0.95)).toBe('c');
  });
  it('higher temperature flattens the distribution', () => {
    // at T=3 weights are 0.7^(1/3)=.888, .585, .464 -> "a" only covers 46% of the range
    expect(sampleMove(probs, 3, () => 0.5)).toBe('b');
  });
});
