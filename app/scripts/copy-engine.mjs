// Copies the single-threaded "lite" Stockfish build from node_modules into public/engine/
// so Vite serves it as a static file and the service worker can precache it.
import { copyFileSync, mkdirSync } from 'node:fs';

const from = 'node_modules/stockfish/bin/';
const to = 'public/engine/';
mkdirSync(to, { recursive: true });
for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  copyFileSync(from + f, to + f);
}
copyFileSync('node_modules/stockfish/Copying.txt', to + 'STOCKFISH-LICENSE.txt');
console.log('Stockfish engine copied to public/engine/');
