# Roadmap

## Phase 0: foundation + Chess.com import ✅ (done)
Board (play both sides, undo, flip, highlights, move list), FEN/PGN import and export, Stockfish
analysis (eval bar + best line) and play-vs-Stockfish levels, Chess.com incremental sync into
IndexedDB per profile, "My games" list, PWA offline support.

## Phase 1: Game review
- Eval graph over the whole game (Stockfish on each position, cached in IndexedDB).
- Clock-usage graph from the stored `%clk` comments (`extractClocks()` in `app/src/pgn.ts` already parses them).
- Move labels (inaccuracy / mistake / blunder) from win-percentage loss, Lichess-style
  (`whiteWinPercent()` in `app/src/engine.ts`).
- Opening tag from the Lichess chess-openings dataset (bundled TSV, offline).
- Your mistakes become puzzles in a spaced-repetition drill queue.

## Phase 2: Human-like bots and blitz practice
- Maia models via onnxruntime-web (WASM). Maia's floor is ~1100, so weaker bots sample from
  Maia's move distribution with a temperature.
- Blitz "panic" modes (e.g. start with little time, play on increment only).
- Trap bots that steer into common traps at your level.

## Phase 3: Gambit sparring
- Spar from key gambit positions, with "plan cards" explaining the ideas.
- Python pipeline (`pipeline/`): mine your games plus a Lichess database slice (your rating
  band, blitz/rapid) with Stockfish to rank the traps and gambits that actually score at your level.

## Phase 4: Kid mode (for a 5-year-old)
Piece-by-piece levels, mini-games, no clock, no losing screens.

## Phase 5: Extras
Historic games "guess the move", opening repertoire trainer, photo → FEN.
