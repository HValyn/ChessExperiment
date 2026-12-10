import { Chess } from 'chess.js';

/** UCI move list -> SAN list from `fen` (stops at the first move that doesn't parse). */
export function pvToSan(fen: string, pv: string[], max = 10): string[] {
  const tmp = new Chess(fen);
  const sans: string[] = [];
  for (const uci of pv.slice(0, max)) {
    try {
      sans.push(tmp.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san);
    } catch {
      break;
    }
  }
  return sans;
}
