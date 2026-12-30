# Chess Trainer

A personal, offline-first chess training app (installable PWA) for improving at online
rapid/blitz: play and analyse with Stockfish, import your Chess.com games, and (in later
phases) review them, drill your own mistakes, and spar with human-like bots.

Everything runs in the browser. There is no server and no account. The network is only used
to sync games from the Chess.com public API.

**[Try the live demo](https://hvalyn.github.io/ChessExperiment/)**: nothing to install.

## Features
- **Board:** play both sides, legal-move highlighting, undo, flip, last-move highlight, move list,
  step through moves (buttons or ← → Home End keys), promotion picker, opening name.
- **Import/export:** FEN or PGN in; PGN out (copy or download), clock comments (`{[%clk …]}`) kept.
- **Analysis:** eval bar + best line from Stockfish 19 (WASM, in a Web Worker).
- **Play vs bots:** human-like Maia bots (1100/1500/1900 with temperature for weaker play), a trap
  bot, and Stockfish levels; optional clocks including "panic" modes; premoves.
- **Review:** move labels (?! ? ??), accuracy, eval graph, clock-usage graph.
- **Drill:** your own mistakes as spaced-repetition puzzles.
- **Train:** gambit plan cards + sparring vs Maia from the gambit position, opening repertoire
  trainer (spaced repetition), "guess the move" through famous games.
- **Kids:** piece "star worlds" and mini-games for young children (no clock, no losing screens).
- **Position editor** with photo tracing (lay a photo of a board under the pieces).
- **Chess.com import:** one profile per username, incremental sync of all monthly archives +
  ratings, "My games" list with filters and batch review.
- Works fully offline after one online load (app, engine, Maia models and openings are precached, ~6 MB).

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
| [Maia Chess](https://github.com/CSSLab/maia-chess) (CSSLab, University of Toronto) | human-like move prediction models 1100/1500/1900, converted by `pipeline/maia_export.py` | GPL-3.0 |
| [Leela Chess Zero](https://github.com/LeelaChessZero/lc0) | network format, input encoding and policy map that Maia uses (`app/src/maia-policy.json` is derived from lc0's tables) | GPL-3.0 |
| [Lichess database](https://database.lichess.org) | optional gambit statistics via `pipeline/gambit_stats.py` (not shipped unless you run it) | CC0 |
| [Lichess chess-openings](https://github.com/lichess-org/chess-openings) | opening names (`app/public/openings.json`) | CC0 |
| [Vite](https://vite.dev), [vite-plugin-pwa](https://vite-pwa-org.netlify.app) / Workbox | build tooling, service worker | MIT |
| Chess.com [Published-Data API](https://www.chess.com/news/view/published-data-api) | game import (your own public data) | Chess.com terms |

The win-percentage formula, move-label thresholds and per-move accuracy formula follow Lichess.
This project is not affiliated with Chess.com or Lichess.
