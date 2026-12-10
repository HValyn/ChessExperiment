// Builds public/openings.json (position -> [ECO, name]) from the Lichess chess-openings
// dataset (https://github.com/lichess-org/chess-openings, CC0). Run once when updating:
//   node scripts/build-openings.mjs
// Reads ../pipeline/data/openings/{a..e}.tsv if present, otherwise downloads them.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';

const dir = '../pipeline/data/openings/';
const url = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master/';
mkdirSync(dir, { recursive: true });

const out = {};
for (const f of ['a', 'b', 'c', 'd', 'e']) {
  if (!existsSync(dir + f + '.tsv')) {
    const res = await fetch(url + f + '.tsv');
    writeFileSync(dir + f + '.tsv', await res.text());
  }
  const lines = readFileSync(dir + f + '.tsv', 'utf8').trim().split('\n').slice(1);
  for (const line of lines) {
    const [eco, name, pgn] = line.split('\t');
    const g = new Chess();
    g.loadPgn(pgn);
    // Key = board + side + castling + en passant (no move counters), so transpositions match.
    out[g.fen().split(' ').slice(0, 4).join(' ')] = [eco, name];
  }
}
writeFileSync('public/openings.json', JSON.stringify(out));
console.log(`public/openings.json: ${Object.keys(out).length} positions`);
