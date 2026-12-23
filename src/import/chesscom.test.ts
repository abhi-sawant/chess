import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { deleteGames } from '../db/gameFacts';
import { db, getUsernames } from '../db/schema';
import { archiveMonth, ChesscomError, monthClosedAt, monthsToFetch, normalizeUsername, CHESSCOM_API } from './chesscom';
import { runChesscomSync } from './chesscomSync';

const game = (n: number, white = 'Tester', black = `opp${n}`) => ({
  url: `https://www.chess.com/game/live/${n}`,
  pgn: `[Event "Live Chess"]\n[Site "Chess.com"]\n[White "${white}"]\n[Black "${black}"]\n[Result "1-0"]\n[UTCDate "2024.01.0${n}"]\n[UTCTime "10:00:0${n}"]\n[WhiteElo "1000"]\n[BlackElo "990"]\n[TimeControl "600"]\n[Termination "${white} won by resignation"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. ${['a3', 'a4', 'h3'][n - 1]} 1-0\n`,
  time_class: 'rapid',
  rules: 'chess',
  white: { rating: 1000, result: 'win', username: white },
  black: { rating: 990, result: 'resigned', username: black },
});

const months = ['2024/01', '2024/02'];
const url = (p: string) => `${CHESSCOM_API}tester/${p}`;
type Route = { status: number; body?: unknown } | 'throw';

function fakeFetch(routes: Record<string, Route | Route[]>) {
  const calls: string[] = [];
  const fn = async (u: string) => {
    calls.push(u);
    let r = routes[u];
    if (Array.isArray(r)) r = r.length > 1 ? r.shift()! : r[0];
    if (!r) return new Response('', { status: 404 });
    if (r === 'throw') throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status });
  };
  return { fn, calls };
}

const baseRoutes = (): Record<string, Route | Route[]> => ({
  [url('games/archives')]: { status: 200, body: { archives: months.map((m) => url(`games/${m}`)) } },
  [url('games/2024/01')]: { status: 200, body: { games: [game(1), game(2)] } },
  [url('games/2024/02')]: { status: 200, body: { games: [game(3)] } },
  [url('stats')]: {
    status: 200,
    body: {
      chess_rapid: {
        last: { rating: 1010, date: 1 },
        best: { rating: 1100, date: 1 },
        record: { win: 2, loss: 1, draw: 0 },
      },
    },
  },
});
const noSleep = async () => {};

beforeEach(async () => {
  await Promise.all([
    db.games.clear(),
    db.imports.clear(),
    db.settings.clear(),
    db.chesscomMonths.clear(),
    db.chesscomStats.clear(),
  ]);
});

describe('chesscom helpers', () => {
  it('reads the month from an archive url', () => {
    expect(archiveMonth('https://api.chess.com/pub/player/x/games/2023/05')).toBe('2023/05');
    expect(archiveMonth('https://example.com/nope')).toBeUndefined();
  });
  it('validates usernames', () => {
    expect(normalizeUsername(' @UknowMonu ')).toBe('uknowmonu');
    expect(() => normalizeUsername('bad name')).toThrow(ChesscomError);
  });
  it('refetches only months that were open when last fetched', () => {
    const archives = ['2024/03', '2024/01', '2024/02'].map((m) => url(`games/${m}`));
    const fetched = new Map([
      ['2024/01', '2024-02-05T00:00:00Z'], // fetched after January ended: complete
      ['2024/02', '2024-02-20T00:00:00Z'], // fetched mid-February: may have more
    ]);
    expect(monthsToFetch(archives, fetched).map((m) => m.month)).toEqual(['2024/02', '2024/03']);
    expect(monthClosedAt('2024/12')).toBe(Date.UTC(2025, 0, 1) + 7_200_000);
  });
});

describe('runChesscomSync', () => {
  it('imports every month, adds the username and stores stats', async () => {
    const f = fakeFetch(baseRoutes());
    const r = await runChesscomSync('Tester', { fetch: f.fn, sleep: noSleep });
    expect(r.error).toBeUndefined();
    expect(r.fetched).toEqual(months);
    expect(r.summary?.added).toBe(3);
    expect(r.summary?.kind).toBe('chesscom-sync');
    expect(await getUsernames()).toEqual([{ platform: 'chesscom', name: 'Tester' }]);
    expect((await db.games.toArray()).every((g) => g.myResult === 'win')).toBe(true);
    expect((await db.chesscomStats.get('tester'))?.data.chess_rapid?.last?.rating).toBe(1010);
    expect(await db.chesscomMonths.count()).toBe(2);
  });

  it('skips finished months on the next sync', async () => {
    await runChesscomSync('tester', { fetch: fakeFetch(baseRoutes()).fn, sleep: noSleep });
    // Both test months ended long ago, so neither is fetched again.
    const f = fakeFetch(baseRoutes());
    const r = await runChesscomSync('tester', { fetch: f.fn, sleep: noSleep });
    expect(r.upToDate).toBe(true);
    expect(f.calls.some((c) => c.includes('/games/2024'))).toBe(false);
    expect(await db.games.count()).toBe(3);
  });

  it('does not bring back a deleted game, unless every game is asked for again', async () => {
    const opts = () => ({ fetch: fakeFetch(baseRoutes()).fn, sleep: noSleep });
    await runChesscomSync('tester', opts());
    const [a, b] = (await db.gameFacts.toArray()).filter((g) => g.playedAt.startsWith('2024-01'));
    await deleteGames(db, [a.id, b.id]);
    // one was stored from a file under another id: found by its link
    await db.deletedGames.delete(a.id);
    await db.deletedGames.put({ id: 'other', link: a.link });
    await db.chesscomMonths.clear(); // as if the month were not over: it is fetched again
    expect((await runChesscomSync('tester', opts())).summary?.added ?? 0).toBe(0);
    expect(await db.games.count()).toBe(1);
    expect((await runChesscomSync('tester', { ...opts(), full: true })).summary?.added).toBe(2);
    expect(await db.deletedGames.get(b.id)).toBeUndefined();
  });

  it('leaves no line in the history for a sync that found nothing new', async () => {
    await runChesscomSync('tester', { fetch: fakeFetch(baseRoutes()).fn, sleep: noSleep });
    const again = { fetch: fakeFetch(baseRoutes()).fn, sleep: noSleep, full: true };
    expect((await runChesscomSync('tester', again)).summary).toMatchObject({ added: 0, duplicates: 3 });
    expect(await db.imports.count()).toBe(1);
  });

  it('retries a 429 and keeps what was fetched when a month fails', async () => {
    const routes = baseRoutes();
    routes[url('games/2024/01')] = [{ status: 429 }, { status: 200, body: { games: [game(1), game(2)] } }];
    routes[url('games/2024/02')] = 'throw';
    const r = await runChesscomSync('tester', { fetch: fakeFetch(routes).fn, sleep: noSleep });
    expect(r.fetched).toEqual(['2024/01']);
    expect(r.error).toMatch(/Stopped at 2024\/02/);
    expect(r.summary?.added).toBe(2);
    expect((await db.imports.toArray()).at(-1)).toMatchObject({ added: 2, finished: false, error: r.error });
    expect((await db.chesscomMonths.toArray()).map((m) => m.month)).toEqual(['2024/01']);
  });

  it('reports an unknown player without touching settings', async () => {
    const f = fakeFetch({});
    await expect(runChesscomSync('nobody', { fetch: f.fn, sleep: noSleep })).rejects.toThrow(
      /No Chess.com player named "nobody"/,
    );
    expect(await getUsernames()).toEqual([]);
  });

  it('stores each month before the next is asked for, so stopping there loses nothing', async () => {
    const abort = new AbortController();
    const f = fakeFetch(baseRoutes());
    const fn = async (u: string) => {
      if (u.endsWith('games/2024/02')) {
        abort.abort(); // the user cancels during the second month
        throw new Error('aborted');
      }
      return f.fn(u);
    };
    await expect(runChesscomSync('tester', { fetch: fn, sleep: noSleep, signal: abort.signal })).rejects.toThrow();
    expect(await db.games.count()).toBe(2);
    expect((await db.chesscomMonths.toArray()).map((m) => m.month)).toEqual(['2024/01']);
    expect(await db.imports.toArray()).toMatchObject([{ added: 2 }]);
    const r = await runChesscomSync('tester', { fetch: fakeFetch(baseRoutes()).fn, sleep: noSleep });
    expect(r.fetched).toEqual(['2024/02']);
    expect(await db.games.count()).toBe(3);
  });

  it("leaves the usernames alone for someone else's games", async () => {
    await runChesscomSync('tester', { fetch: fakeFetch(baseRoutes()).fn, sleep: noSleep, mine: false });
    expect(await getUsernames()).toEqual([]);
    expect((await db.games.toArray()).every((g) => g.myResult === undefined)).toBe(true);
  });
});
