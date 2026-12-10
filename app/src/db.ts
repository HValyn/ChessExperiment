// IndexedDB schema (via Dexie). One database for all profiles; every row carries `profile`.
import Dexie, { type Table } from 'dexie';
import type { GameRecord } from './pgn';

export interface Profile {
  username: string; // lower-case, primary key
  displayName: string; // as typed / as Chess.com spells it
  addedAt: number;
  lastSyncAt?: number;
}

/** One fetched monthly archive, so sync can skip months already stored. */
export interface ArchiveMonth {
  profile: string;
  month: string; // "YYYY/MM"
  fetchedAt: number;
  gameCount: number;
}

/** Latest snapshot of https://api.chess.com/pub/player/{u}/stats (raw JSON kept for later phases). */
export interface StatsSnapshot {
  profile: string;
  fetchedAt: number;
  raw: Record<string, unknown>;
}

/** Cached engine evaluation of one position (key = FEN without move counters). */
export interface EvalRecord {
  fen: string;
  depth: number;
  cp?: number; // White's point of view
  mate?: number; // White's point of view; 0 = the side to move is checkmated
  best?: string; // best move, UCI
  pv?: string[]; // principal variation, UCI (first few moves)
}

/** Summary of a reviewed game, so "My games" can show it without re-analysing. */
export interface ReviewRecord {
  profile: string;
  url: string; // game key (Chess.com URL, or "local:<hash>" for games played here)
  reviewedAt: number;
  accuracy?: number; // the profile owner's accuracy, 0..100
  opening?: string;
  counts: { inaccuracy: number; mistake: number; blunder: number };
}

/** A position from one of your games where you went wrong: a spaced-repetition puzzle. */
export interface Puzzle {
  id: string; // `${profile}|${url}|${ply}`
  profile: string;
  url: string;
  ply: number; // the mistake was move number `ply` of the game (1-based half-moves)
  fen: string; // position before the mistake, you to move
  best: string; // engine best move, UCI
  bestLine: string[]; // SAN, starting with the best move
  played: string; // what you played (SAN)
  label: 'mistake' | 'blunder';
  winBefore: number; // your win% before the move (0..100)
  source: string; // "vs Opponent · 2026-11-03"
  box: number; // Leitner box: 0 = new/relearn ... 6 = well known
  due: number; // ms epoch
  lastSeen?: number;
  attempts: number;
  correct: number;
}

/** One finished spar game from a gambit position. */
export interface SparRecord {
  id?: number;
  profile: string;
  gambit: string; // Gambit id (gambits.json)
  role: 'played' | 'faced'; // you played the gambit, or defended against it
  result: 'win' | 'loss' | 'draw';
  at: number;
  pgn: string;
}

/** One of YOUR moves in your opening repertoire: in position `fen`, you play `san`. */
export interface RepertoireMove {
  id: string; // `${profile}|${color}|${fen}`
  profile: string;
  color: 'white' | 'black';
  fen: string; // first 4 FEN fields (so move counters don't matter)
  line: string[]; // SAN moves from the start that led here (one way of getting here)
  san: string;
  addedAt: number;
  box: number; // Leitner box, as for puzzles
  due: number;
  lastSeen?: number;
  attempts: number;
  correct: number;
}

export class AppDB extends Dexie {
  profiles!: Table<Profile, string>;
  games!: Table<GameRecord, [string, string]>;
  archives!: Table<ArchiveMonth, [string, string]>;
  stats!: Table<StatsSnapshot, string>;
  evals!: Table<EvalRecord, string>;
  reviews!: Table<ReviewRecord, [string, string]>;
  puzzles!: Table<Puzzle, string>;
  spars!: Table<SparRecord, number>;
  repertoire!: Table<RepertoireMove, string>;

  constructor(name = 'chess-trainer') {
    super(name);
    // Only indexed fields are listed; other fields are stored but not indexed.
    // To change this later, add a .version(2) block — never edit version(1).
    this.version(1).stores({
      profiles: 'username',
      // Same game can belong to two local profiles (if both played it), so key = profile + url.
      games: '[profile+url], profile, [profile+endTime]',
      archives: '[profile+month], profile',
      stats: 'profile',
    });
    // Phase 1: review + drills. New tables only, so no upgrade function is needed.
    this.version(2).stores({
      evals: 'fen',
      reviews: '[profile+url], profile',
      puzzles: 'id, profile, [profile+due]',
    });
    // Phase 3/5: gambit spar results and the opening repertoire. New tables only.
    this.version(3).stores({
      spars: '++id, profile, gambit',
      repertoire: 'id, profile, [profile+due]',
    });
  }

  /** Delete a profile and everything stored under it. */
  async deleteProfile(username: string): Promise<void> {
    await this.transaction('rw', [this.profiles, this.games, this.archives, this.stats, this.reviews, this.puzzles, this.spars, this.repertoire], async () => {
      await this.spars.where('profile').equals(username).delete();
      await this.repertoire.where('profile').equals(username).delete();
      await this.games.where('profile').equals(username).delete();
      await this.reviews.where('profile').equals(username).delete();
      await this.puzzles.where('profile').equals(username).delete();
      await this.archives.where('profile').equals(username).delete();
      await this.stats.delete(username);
      await this.profiles.delete(username);
    });
  }

  /** Games for a profile, newest first. */
  gamesFor(username: string): Promise<GameRecord[]> {
    return this.games
      .where('[profile+endTime]')
      .between([username, Dexie.minKey], [username, Dexie.maxKey])
      .reverse()
      .toArray();
  }
}

export const db = new AppDB();
