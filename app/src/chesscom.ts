// Chess.com public API import (https://www.chess.com/news/view/published-data-api).
// Rules we follow: one request at a time (never parallel), back off on 429.
import type { AppDB } from './db';
import { monthEndMs, monthFromArchiveUrl, toGameRecord, type ChessComGame } from './pgn';

const API = 'https://api.chess.com/pub/player/';

export class SyncError extends Error {}

type FetchFn = typeof fetch;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface SyncOptions {
  fetchFn?: FetchFn; // injectable for tests
  now?: () => number;
  onProgress?: (msg: string) => void;
  retryDelayMs?: number; // base delay for 429 / 5xx back-off
}

/** GET a JSON URL. Retries 429 and 5xx with exponential back-off, up to 4 attempts. */
export async function getJson<T>(url: string, opts: SyncOptions = {}): Promise<T> {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = opts.retryDelayMs ?? 2000;
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetchFn(url, { headers: { Accept: 'application/json' } });
    } catch {
      // fetch() rejects (TypeError) on no network AND on a CORS block; the browser
      // doesn't tell us which. The devtools console shows the real reason.
      throw new SyncError(
        globalThis.navigator?.onLine === false
          ? 'You are offline. Sync needs a network connection.'
          : 'Could not reach Chess.com (network error or the browser blocked the request — see the devtools console; if it mentions CORS, read docs/DEV.md).',
      );
    }
    if (res.ok) return (await res.json()) as T;
    if (res.status === 404) throw new SyncError('Chess.com user not found.');
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= 4) {
      throw new SyncError(`Chess.com returned HTTP ${res.status} for ${url}`);
    }
    const retryAfter = Number(res.headers.get('Retry-After'));
    const wait = retryAfter > 0 ? retryAfter * 1000 : base * 2 ** (attempt - 1);
    opts.onProgress?.(`Chess.com said ${res.status}; waiting ${Math.round(wait / 1000)}s and retrying…`);
    await sleep(wait);
  }
}

/**
 * A month needs (re-)fetching if we never stored it, or if we last fetched it
 * before the month was over (so games may have been added since). That always
 * includes the current month, and also catches the "last month" left half-done
 * by a sync near a month boundary.
 */
export function monthNeedsFetch(month: string, fetchedAt: number | undefined): boolean {
  return fetchedAt === undefined || fetchedAt < monthEndMs(month);
}

export interface SyncResult {
  monthsFetched: number;
  monthsSkipped: number;
  gamesStored: number;
}

/** Incremental sync of one Chess.com user into `db`. Creates the profile if needed. */
export async function syncProfile(db: AppDB, username: string, opts: SyncOptions = {}): Promise<SyncResult> {
  const now = opts.now ?? Date.now;
  const log = opts.onProgress ?? (() => {});
  const user = username.trim().toLowerCase();
  if (!/^[a-z0-9_-]{1,50}$/.test(user)) throw new SyncError('That does not look like a Chess.com username.');

  log('Fetching list of monthly archives…');
  const { archives } = await getJson<{ archives: string[] }>(`${API}${user}/games/archives`, opts);

  if (!(await db.profiles.get(user))) {
    await db.profiles.put({ username: user, displayName: username.trim(), addedAt: now() });
  }

  const stored = new Map(
    (await db.archives.where('profile').equals(user).toArray()).map((a) => [a.month, a.fetchedAt]),
  );
  const todo = archives.filter((u) => monthNeedsFetch(monthFromArchiveUrl(u), stored.get(monthFromArchiveUrl(u))));

  let gamesStored = 0;
  for (const [i, url] of todo.entries()) {
    const month = monthFromArchiveUrl(url);
    log(`Fetching ${month} (${i + 1}/${todo.length})…`);
    const fetchedAt = now(); // taken BEFORE the request, so nothing slips through
    const { games } = await getJson<{ games: ChessComGame[] }>(url, opts);
    const records = games.map((g) => toGameRecord(g, user)).filter((r) => r !== null);
    await db.transaction('rw', db.games, db.archives, async () => {
      await db.games.bulkPut(records);
      await db.archives.put({ profile: user, month, fetchedAt, gameCount: records.length });
    });
    gamesStored += records.length;
  }

  log('Fetching current ratings…');
  const stats = await getJson<Record<string, unknown>>(`${API}${user}/stats`, opts);
  await db.stats.put({ profile: user, fetchedAt: now(), raw: stats });
  await db.profiles.update(user, { lastSyncAt: now() });

  const result = { monthsFetched: todo.length, monthsSkipped: archives.length - todo.length, gamesStored };
  log(`Done: ${result.monthsFetched} month(s) fetched, ${result.monthsSkipped} already up to date, ${gamesStored} game(s) saved.`);
  return result;
}

/** Pull "current rating" per time class out of the raw stats JSON. */
export function ratingsFromStats(raw: Record<string, unknown>): Partial<Record<'bullet' | 'blitz' | 'rapid' | 'daily', number>> {
  const out: Partial<Record<'bullet' | 'blitz' | 'rapid' | 'daily', number>> = {};
  for (const tc of ['bullet', 'blitz', 'rapid', 'daily'] as const) {
    const r = (raw[`chess_${tc}`] as { last?: { rating?: number } } | undefined)?.last?.rating;
    if (typeof r === 'number') out[tc] = r;
  }
  return out;
}
