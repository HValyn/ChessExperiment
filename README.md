# Chess Trainer

A personal, offline-first chess training app (installable PWA) for improving at online
rapid/blitz: play and analyse with Stockfish, import your Chess.com games, and (in later
phases) review them, drill your own mistakes, and spar with human-like bots.

Everything runs in the browser. There is no server and no account. The network is only used
to sync games from the Chess.com public API.

## Features (Phase 0)
- Board: play both sides, legal-move highlighting, undo, flip, last-move highlight, move list,
  step through moves (buttons or ← → Home End keys), promotion picker.
- Import a FEN or PGN; export the current game as PGN (copy or download). Clock comments
  (`{[%clk …]}`) are preserved.
- Analysis mode: eval bar + best line from Stockfish 19 (WASM, in a Web Worker).
- Play vs Stockfish at 5 levels.
- Profiles: one per Chess.com username. Incremental sync of all monthly archives + current
  ratings into IndexedDB. "My games" list with time-control/result filters; tap a game to open it.
- Works fully offline after one online load (app shell and engine are precached).

## Quick start
```bash
cd app
npm install
npm run dev        # http://localhost:5173 (no service worker in dev mode)
npm test           # unit tests (Vitest)
npm run build && npm run preview   # production build with service worker, http://localhost:4173
```
See [docs/DEV.md](docs/DEV.md) for testing on an Android phone and offline testing.

## Repo layout
- `app/` the PWA (TypeScript + Vite)
- `pipeline/` Python data scripts (later phases)
- `docs/` developer docs and roadmap
- `CLAUDE.md` project memory: goals, stack, decisions, conventions

## License
GPL-3.0-or-later. See [LICENSE](LICENSE).

## Third-party components
| Component | Use | License |
|---|---|---|
| [Stockfish](https://github.com/official-stockfish/Stockfish) | chess engine | GPL-3.0 |
| [stockfish.js](https://github.com/nmrugg/stockfish.js) (npm `stockfish`, Nathan Rugg / Chess.com) | Stockfish 19 compiled to WASM; "lite single-threaded" build with the small NNUE net by Chris Bao (sscg13) | GPL-3.0 |
| [chessground](https://github.com/lichess-org/chessground) (lichess.org) | board UI, cburnett piece set | GPL-3.0 |
| [chess.js](https://github.com/jhlywa/chess.js) | move generation, PGN/FEN | BSD-2-Clause |
| [Dexie.js](https://dexie.org) | IndexedDB wrapper | Apache-2.0 |
| [Vite](https://vite.dev), [vite-plugin-pwa](https://vite-pwa-org.netlify.app) / Workbox | build tooling, service worker | MIT |
| Chess.com [Published-Data API](https://www.chess.com/news/view/published-data-api) | game import (your own public data) | Chess.com terms |

The win-percentage formula for the eval bar is the one used by Lichess.
This project is not affiliated with Chess.com or Lichess.
