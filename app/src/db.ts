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

export class AppDB extends Dexie {
  profiles!: Table<Profile, string>;
  games!: Table<GameRecord, [string, string]>;
  archives!: Table<ArchiveMonth, [string, string]>;
  stats!: Table<StatsSnapshot, string>;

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
  }

  /** Delete a profile and everything stored under it. */
  async deleteProfile(username: string): Promise<void> {
    await this.transaction('rw', [this.profiles, this.games, this.archives, this.stats], async () => {
      await this.games.where('profile').equals(username).delete();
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
