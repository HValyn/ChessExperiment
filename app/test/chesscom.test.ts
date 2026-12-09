import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppDB } from '../src/db';
import { getJson, monthNeedsFetch, ratingsFromStats, syncProfile, SyncError } from '../src/chesscom';
import { game } from './fixtures';

const BASE = 'https://api.chess.com/pub/player/testuser';
const STATS = { chess_rapid: { last: { rating: 812 } }, chess_blitz: { last: { rating: 655 } } };

/** A fake fetch that serves a fixed URL -> JSON map, records calls, and can return error statuses. */
function fakeFetch(routes: Record<string, unknown>, statusQueue: Record<string, number[]> = {}) {
  const calls: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const fn = (async (url: string) => {
    calls.push(url);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 1));
    inFlight--;
    const forced = statusQueue[url]?.shift();
    if (forced) return new Response('', { status: forced });
    if (!(url in routes)) return new Response('', { status: 404 });
    return new Response(JSON.stringify(routes[url]), { status: 200 });
  }) as unknown as typeof fetch;
  return { fn, calls, maxInFlight: () => maxInFlight };
}

let db: AppDB;
let n = 0;
beforeEach(() => {
  db = new AppDB(`test-${n++}`);
});
afterEach(async () => {
  await db.delete();
});

const routes = () => ({
  [`${BASE}/games/archives`]: { archives: [`${BASE}/games/2026/10`, `${BASE}/games/2026/11`, `${BASE}/games/2026/12`] },
  [`${BASE}/games/2026/10`]: { games: [game({ id: 1, month: '2026/10' }), game({ id: 2, month: '2026/10', rules: 'chess960' })] },
  [`${BASE}/games/2026/11`]: { games: [game({ id: 3 }), game({ id: 4, time_class: 'blitz', time_control: '180+2' })] },
  [`${BASE}/games/2026/12`]: { games: [game({ id: 5, month: '2026/12' })] },
  [`${BASE}/stats`]: STATS,
});

const DEC_9 = Date.UTC(2026, 11, 9, 12);

describe('syncProfile', () => {
  it('fetches all months one at a time and stores games, profile and stats', async () => {
    const f = fakeFetch(routes());
    const res = await syncProfile(db, 'TestUser', { fetchFn: f.fn, now: () => DEC_9 });

    expect(res).toEqual({ monthsFetched: 3, monthsSkipped: 0, gamesStored: 4 }); // chess960 skipped
    expect(f.maxInFlight()).toBe(1); // never parallel
    expect(f.calls[0]).toBe(`${BASE}/games/archives`);
    expect(f.calls.at(-1)).toBe(`${BASE}/stats`);

    const games = await db.gamesFor('testuser');
    expect(games.map((g) => g.url.split('/').pop())).toEqual(['5', '4', '3', '1']); // newest first
    expect(games[0].pgn).toContain('[%clk');
    expect((await db.profiles.get('testuser'))?.displayName).toBe('TestUser');
    expect(ratingsFromStats((await db.stats.get('testuser'))!.raw)).toEqual({ rapid: 812, blitz: 655 });
  });

  it('second sync only re-fetches the current month', async () => {
    await syncProfile(db, 'testuser', { fetchFn: fakeFetch(routes()).fn, now: () => DEC_9 });
    const r = routes();
    (r[`${BASE}/games/2026/12`] as { games: unknown[] }).games.push(game({ id: 6, month: '2026/12' }));
    const f = fakeFetch(r);
    const res = await syncProfile(db, 'testuser', { fetchFn: f.fn, now: () => DEC_9 + 3600_000 });

    expect(f.calls).toEqual([`${BASE}/games/archives`, `${BASE}/games/2026/12`, `${BASE}/stats`]);
    expect(res.monthsSkipped).toBe(2);
    expect(await db.games.where('profile').equals('testuser').count()).toBe(5); // no duplicates
  });

  it('re-fetches last month once if it was last synced before the month ended', async () => {
    const NOV_30 = Date.UTC(2026, 10, 30, 20);
    const r = routes();
    r[`${BASE}/games/archives`] = { archives: [`${BASE}/games/2026/10`, `${BASE}/games/2026/11`] };
    await syncProfile(db, 'testuser', { fetchFn: fakeFetch(r).fn, now: () => NOV_30 });

    const f = fakeFetch(routes());
    await syncProfile(db, 'testuser', { fetchFn: f.fn, now: () => DEC_9 });
    expect(f.calls).toEqual([`${BASE}/games/archives`, `${BASE}/games/2026/11`, `${BASE}/games/2026/12`, `${BASE}/stats`]);
  });

  it('keeps two profiles separate even when they share a game', async () => {
    await syncProfile(db, 'testuser', { fetchFn: fakeFetch(routes()).fn, now: () => DEC_9 });
    const OPP = 'https://api.chess.com/pub/player/opponent1';
    const f = fakeFetch({
      [`${OPP}/games/archives`]: { archives: [`${OPP}/games/2026/11`] },
      [`${OPP}/games/2026/11`]: { games: [game({ id: 3 })] },
      [`${OPP}/stats`]: {},
    });
    await syncProfile(db, 'opponent1', { fetchFn: f.fn, now: () => DEC_9 });
    expect((await db.gamesFor('opponent1'))[0]).toMatchObject({ color: 'black', result: 'loss' });
    expect(await db.games.where('profile').equals('testuser').count()).toBe(4);

    await db.deleteProfile('opponent1');
    expect(await db.games.count()).toBe(4);
    expect(await db.profiles.count()).toBe(1);
  });

  it('rejects invalid usernames without any request', async () => {
    const f = fakeFetch({});
    await expect(syncProfile(db, 'bad name!', { fetchFn: f.fn })).rejects.toThrow(SyncError);
    expect(f.calls).toHaveLength(0);
  });

  it('reports unknown users', async () => {
    await expect(syncProfile(db, 'nobody', { fetchFn: fakeFetch({}).fn })).rejects.toThrow('not found');
    expect(await db.profiles.count()).toBe(0); // no empty profile left behind
  });

  it('a failed month is not marked as fetched, so the next sync retries it', async () => {
    const f = fakeFetch(routes(), { [`${BASE}/games/2026/11`]: [500, 500, 500, 500] });
    await expect(syncProfile(db, 'testuser', { fetchFn: f.fn, now: () => DEC_9, retryDelayMs: 1 })).rejects.toThrow('HTTP 500');
    expect((await db.archives.toArray()).map((a) => a.month)).toEqual(['2026/10']);
  });
});

describe('getJson', () => {
  it('retries after 429 and then succeeds', async () => {
    const url = 'https://example.test/x';
    const f = fakeFetch({ [url]: { ok: 1 } }, { [url]: [429, 429] });
    const msgs: string[] = [];
    expect(await getJson(url, { fetchFn: f.fn, retryDelayMs: 1, onProgress: (m) => msgs.push(m) })).toEqual({ ok: 1 });
    expect(f.calls).toHaveLength(3);
    expect(msgs[0]).toContain('429');
  });

  it('turns a network/CORS failure into a readable error', async () => {
    const failing = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await expect(getJson('https://example.test', { fetchFn: failing })).rejects.toThrow(/Could not reach Chess.com/);
  });
});

describe('monthNeedsFetch', () => {
  it('fetches unknown months and months fetched before they ended', () => {
    expect(monthNeedsFetch('2026/11', undefined)).toBe(true);
    expect(monthNeedsFetch('2026/11', Date.UTC(2026, 10, 30))).toBe(true);
    expect(monthNeedsFetch('2026/11', Date.UTC(2026, 11, 1))).toBe(false);
  });
});
