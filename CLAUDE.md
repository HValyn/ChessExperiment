# CLAUDE.md: project memory

## Goals
Personal chess training app for an ~800 rapid / ~650 blitz Chess.com player, practising for online
rapid/blitz: review own games, drill own mistakes, later human-like bots (Maia), blitz "panic"
modes, gambit sparring, and a kid mode for a 5-year-old.
- MUST work fully offline on Android (Chrome) and Ubuntu (Chrome). Network is only for optional sync.
- May go public/open-source: multiple local profiles (one per Chess.com username), nothing hard-coded.
- No backend server, no accounts.

## Stack (decided; flag real problems, don't silently swap)
- TypeScript + Vite 8, installable PWA via vite-plugin-pwa (Workbox `generateSW`, `autoUpdate`).
- Plain DOM + TypeScript, no UI framework (owner prefers few, readable files).
- Board: chessground 9 (lichess). Rules/PGN/FEN: chess.js 1.x.
- Engine: npm `stockfish` 19.0.1, **lite single-threaded** build (`stockfish-19-lite-single.js/.wasm`,
  ~1.8 MB) in a Web Worker over UCI. Chosen because it needs no COOP/COEP / SharedArrayBuffer and
  is small enough to precache. Copied to `app/public/engine/` by `app/scripts/copy-engine.mjs`.
- Storage: IndexedDB via Dexie 4. Tests: Vitest (+ fake-indexeddb).
- License: GPL-3.0-or-later (Stockfish and chessground are GPL-3.0). Credit third parties in README.

## Layout
```
app/src/main.ts           wires screens together, registers service worker
app/src/board.ts          BoardScreen: chessground + chess.js, nav, undo, modes, import/export
app/src/engine.ts         Engine (UCI worker wrapper), LEVELS, ANALYSIS_DEPTH, parseInfo, whiteWinPercent
app/src/pgn.ts            pure helpers: Chess.com JSON -> GameRecord, time controls, FEN/PGN detection, %clk
app/src/chesscom.ts       Chess.com API: getJson (retry/back-off), syncProfile (incremental), ratingsFromStats
app/src/db.ts             Dexie schema (AppDB) + `db` singleton
app/src/games-view.ts     "My games" list
app/src/profiles-view.ts  profiles + sync UI
app/test/                 Vitest tests + fixtures
pipeline/                 Python (Miniconda) data scripts, later phases
docs/DEV.md               how to run/test (Ubuntu, Android via adb reverse, offline, CORS notes)
docs/ROADMAP.md           phases
```

## Data model (IndexedDB "chess-trainer", Dexie version 1)
- `profiles` key `username` (lower-case); `displayName`, `addedAt`, `lastSyncAt`.
- `games` key `[profile+url]`, index `profile`, `[profile+endTime]`. A `GameRecord` (see pgn.ts) is
  from the profile owner's point of view (color, result win/loss/draw, ratings) + full PGN **with
  `%clk` comments kept** (Phase 1 uses them).
- `archives` key `[profile+month]` ("YYYY/MM"): fetchedAt, gameCount. Drives incremental sync.
- `stats` key `profile`: raw Chess.com stats JSON snapshot.
- Schema changes: add `this.version(2).stores(...)` (+ upgrade fn). Never edit version(1).
- Active profile is in `localStorage.activeProfile`.

## Decisions made so far
- Incremental sync re-fetches a month if never stored OR last fetched before the month ended
  (covers "always re-fetch current month" and the month-boundary gap).
- Only `rules === 'chess'` games are stored (Chess960 etc. skipped).
- Requests strictly sequential; 429/5xx retried 4x with exponential back-off / Retry-After.
- Analysis depth 18 desktop / 14 mobile (UA sniff). Engine created lazily on first use.
- Play-vs-Stockfish: 5 levels = Skill Level + depth + movetime; levels 1–2 add a random-move
  chance (30%/10%) because Stockfish can't play weakly enough on its own. Uncalibrated; Maia replaces this in Phase 2.
- Playing a move from an earlier position in the move list **overwrites** the rest of the line
  (no variation tree yet). The original Chess.com game is still in the DB and can be reopened.
- No sounds yet.
- Chess.com CORS: believed OK (`Access-Control-Allow-Origin: *`) but not yet verified live. Fallback
  plan if blocked: Capacitor (Android) / Tauri (desktop) native HTTP inside `getJson()` only. No server.

## Conventions
- Keep it simple: few files, plain functions/classes, comments explain *why*.
- Pure logic goes in modules without DOM (pgn.ts, parts of chesscom.ts/engine.ts) and gets Vitest tests.
- Never put usernames/PGN text into `innerHTML`; use `textContent`.
- Run `npm test` and `npm run build` (includes `tsc --noEmit`) in `app/` before committing.
- Don't push or add remotes without the owner asking.

## Roadmap
See docs/ROADMAP.md. Phase 0 (this) done. Next: Phase 1 game review (eval graph, clock graph from
%clk, Lichess-style move labels from win% loss, opening names, mistakes -> spaced-repetition puzzles).
