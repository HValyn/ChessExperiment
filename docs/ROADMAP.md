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

## Phase 3: Gambit sparring ✅ (done)
- **Train → Gambits:** 15 gambits (10 for White, 5 for Black), each with a plan card: the idea,
  the plan, how to meet it, typical mistakes, and a live engine evaluation of the position.
- **Spar** from the gambit position against a Maia bot of your choice, either playing the gambit or
  defending against it. Spar results are stored and shown per gambit. Spars are normal games, so
  Review and Drill work on them.
- **Your numbers:** how often each gambit appears in your synced Chess.com games and how you score,
  plus "Your openings": your score per opening family, as White and as Black.
- **Lichess numbers:** `pipeline/gambit_stats.py` streams a Lichess monthly database, filters your
  rating band (default 600–1100, blitz+rapid) and counts how each gambit scores. Output goes to
  `app/public/gambit-stats.json` and shows up on the cards. **Not run yet** (the development sandbox
  could not reach database.lichess.org); tested on a small sample file.
- Simplified: gambits are hand-picked, not mined from data. The script ranks them; it does not
  discover new ones.

## Phase 4: Kid mode ✅ (done)
- **Kids tab:** big colourful tiles, no clock, no losing screens. A wrong try says "try again";
  every finished level earns at least one star.
- **Star worlds** for each piece (rook, bishop, queen, king, knight, pawn): 18 levels with stars to
  collect, rocks in the way and sleeping pieces to capture. 1–3 stars by number of moves (the
  fewest possible is computed). A pawn that reaches the end becomes a queen.
- **Games:** Find the piece, Give check, Checkmate in one (random positions, 5 rounds) and Pawn race
  against a gentle bot. A small jingle plays on success (Web Audio, no files).
- Progress is stored on the device (localStorage), not per profile.

## Phase 5: Extras ✅ (done, with one simplification)
- **Guess the move (Train tab):** 9 famous games (Opera game, Immortal, Evergreen, Game of the
  Century, ...). You play the winner: 2 points for the game move, 1 for a move the engine rates about
  as well, hints cost a point. Best scores are kept.
- **Opening repertoire trainer (Train tab):** add lines from the Board ("Add line to my repertoire",
  colour = the side at the bottom), or load a starter repertoire. Each of your moves is a
  spaced-repetition card; training shows the position and asks for your move.
- **Photo → FEN, simplified:** a position editor (Board → "Set up position / from photo") with
  "photo tracing": pick a photo or screenshot, tap two corners, and it is laid over the board so you
  copy the pieces onto it. **No automatic piece recognition**: that needs a trained image model
  (more megabytes to precache, and unreliable on real photos). Could be added later.
