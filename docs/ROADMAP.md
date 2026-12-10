# Roadmap

## Phase 0: foundation + Chess.com import ✅ (done)
Board (play both sides, undo, flip, highlights, move list), FEN/PGN import and export, Stockfish
analysis (eval bar + best line) and play-vs-Stockfish levels, Chess.com incremental sync into
IndexedDB per profile, "My games" list, PWA offline support.

## Phase 1: Game review ✅ (done)
- "Review game" on the board: Stockfish (depth 13 desktop / 11 phone) on every position, cached in
  IndexedDB so re-reviews and shared openings are instant.
- Move labels ?! ? ?? from win-percentage loss (Lichess thresholds), per-side accuracy (Lichess
  per-move formula, simple mean), eval graph (click to jump), clock graph from `%clk`.
- Opening name from the Lichess chess-openings dataset (CC0), shown for any game on the board.
- My games: "Review 5 newest unreviewed" batch, review summary on each row.
- Your mistakes/blunders become puzzles in the **Drill** tab (Leitner spaced repetition:
  10 min → 1 → 3 → 7 → 14 → 30 → 60 days). Any move within 5% win chance of the best is accepted.

## Phase 2: Human-like bots and blitz practice ✅ (done)
- Maia 1100 / 1500 / 1900 (human move prediction) running in plain TypeScript, no onnxruntime
  (see CLAUDE.md for why). Bots sample Maia's move distribution with a temperature:
  "wild" (1.6) for below-1100 play, "human" (1.0), "steady" (0.25).
- Clocks with per-side time + increment, premoves, auto-queen in timed games, no undo in timed
  games, flag detection. Panic presets: you 1:00 vs bot 3:00, you 0:15 +3s, you 0:30 +1 vs 3:00.
- Games you play get `%clk` comments, so the review's clock graph works on them.
- Trap bot: follows 11 hand-checked trap lines (Scholar's, Legal's, Fried Liver, Blackburne
  Shilling, Stafford, Englund, Elephant, Noah's Ark, Fishing Pole...), shows a lesson when one
  springs, otherwise plays Maia 1100.

Open questions for later: calibrate bot strengths against your real results; more Maia models
(1200–1800 are one command away: `python pipeline/maia_export.py 1100 1200 ...`).

## Phase 3: Gambit sparring
- Spar from key gambit positions, with "plan cards" explaining the ideas.
- Python pipeline (`pipeline/`): mine your games plus a Lichess database slice (your rating
  band, blitz/rapid) with Stockfish to rank the traps and gambits that actually score at your level.

## Phase 4: Kid mode (for a 5-year-old)
Piece-by-piece levels, mini-games, no clock, no losing screens.

## Phase 5: Extras
Historic games "guess the move", opening repertoire trainer, photo → FEN.
