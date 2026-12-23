import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, getUsernames } from '../db/schema';
import { gamesUrl, LichessError, normalizeUsername, streamGames, type LichessGame } from './lichess';
import { CORRESPONDENCE_OVERLAP, runLichessSync } from './lichessSync';

const pgn = (n: number, white = 'Tester', black = `opp${n}`, extra = '') =>
  `[Event "Rated Blitz game"]\n[Site "https://lichess.org/abc${n}"]\n[White "${white}"]\n[Black "${black}"]\n[Result "1-0"]\n[UTCDate "2024.01.0${n}"]\n[UTCTime "10:00:0${n}"]\n[WhiteElo "1500"]\n[BlackElo "1490"]\n[TimeControl "300+3"]\n[Termination "Normal"]\n${extra}\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. ${['a3', 'a4', 'h3'][n - 1]} 1-0\n`;
const game = (n: number, createdAt = 1_700_000_000_000 + n * 1000): LichessGame => ({
  id: `abc${n}`,
  createdAt,
  pgn: pgn(n),
});
const ndjson = (games: LichessGame[]) => games.map((g) => JSON.stringify(g)).join('\n') + '\n';
const noSleep = async () => {};

type Reply = { status: number; body?: string } | 'throw';
/**
 * A fake fetch that answers from a queue (the last reply repeats) and records every request. `slow` answers the separate
 * request for correspondence games.
 */
function fakeFetch(replies: Reply[], slow: Reply = { status: 200 }) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const r = url.includes('perfType=correspondence') ? slow : replies.length > 1 ? replies.shift()! : replies[0];
    if (r === 'throw') throw new TypeError('Failed to fetch');
    return new Response(r.body ?? '', { status: r.status });
  };
  return { fn, calls };
}

beforeEach(async () => {
  await Promise.all([db.games.clear(), db.imports.clear(), db.settings.clear(), db.lichessSync.clear()]);
});

describe('lichess client', () => {
  it('validates usernames', () => {
    expect(normalizeUsername(' @DrNykterstein ')).toBe('drnykterstein');
    expect(() => normalizeUsername('bad name')).toThrow(LichessError);
  });

  it('builds an oldest-first export url that resumes from a timestamp', () => {
    const u = new URL(gamesUrl('tester', 123));
    expect(u.pathname).toBe('/api/games/user/tester');
    expect(u.searchParams.get('sort')).toBe('dateAsc');
    expect(u.searchParams.get('since')).toBe('123');
    expect(u.searchParams.get('pgnInJson')).toBe('true');
    expect(new URL(gamesUrl('tester')).searchParams.has('since')).toBe(false);
  });

  it('refuses to run without a token and sends nothing', async () => {
    const { fn, calls } = fakeFetch([{ status: 200 }]);
    await expect(streamGames('tester', { token: '  ', fetch: fn }, () => {})).rejects.toMatchObject({
      kind: 'no-token',
    });
    expect(calls).toHaveLength(0);
  });

  it('streams games, sends the token and skips blank and bad lines', async () => {
    const body = `${JSON.stringify(game(1))}\n\nnot json\n${JSON.stringify({ id: 'x' })}\n${JSON.stringify(game(2))}`; // no trailing newline
    const { fn, calls } = fakeFetch([{ status: 200, body }]);
    const got: string[] = [];
    const bad: string[] = [];
    await streamGames('Tester', { token: ' lip_abc ', fetch: fn, onBad: (l) => bad.push(l) }, (g) => got.push(g.id));
    expect(got).toEqual(['abc1', 'abc2']);
    expect(bad).toHaveLength(2);
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer lip_abc');
    expect(headers.Accept).toBe('application/x-ndjson');
  });

  it('maps 401 and 404 to readable errors without retrying', async () => {
    const a = fakeFetch([{ status: 401 }]);
    await expect(streamGames('tester', { token: 't', fetch: a.fn, sleep: noSleep }, () => {})).rejects.toMatchObject({
      kind: 'auth',
    });
    expect(a.calls).toHaveLength(1);
    const b = fakeFetch([{ status: 404 }]);
    await expect(streamGames('tester', { token: 't', fetch: b.fn, sleep: noSleep }, () => {})).rejects.toMatchObject({
      kind: 'not-found',
    });
  });

  it('waits a minute after a 429, then succeeds', async () => {
    const { fn, calls } = fakeFetch([{ status: 429 }, { status: 200, body: ndjson([game(1)]) }]);
    const waits: number[] = [];
    const got: string[] = [];
    await streamGames(
      'tester',
      {
        token: 't',
        fetch: fn,
        sleep: async (ms) => {
          waits.push(ms);
        },
      },
      (g) => got.push(g.id),
    );
    expect(waits).toEqual([60_000]);
    expect(calls).toHaveLength(2);
    expect(got).toEqual(['abc1']);
  });

  it('gives up after repeated 429s and network errors', async () => {
    const a = fakeFetch([{ status: 429 }]);
    await expect(streamGames('tester', { token: 't', fetch: a.fn, sleep: noSleep }, () => {})).rejects.toMatchObject({
      kind: 'rate-limit',
    });
    expect(a.calls).toHaveLength(3);
    const b = fakeFetch(['throw']);
    await expect(streamGames('tester', { token: 't', fetch: b.fn, sleep: noSleep }, () => {})).rejects.toMatchObject({
      kind: 'network',
    });
    expect(b.calls).toHaveLength(3);
  });
});

describe('runLichessSync', () => {
  it('imports games, adds the username and resumes after the newest game', async () => {
    const first = fakeFetch([{ status: 200, body: ndjson([game(1), game(2)]) }]);
    const r1 = await runLichessSync('@Tester', { token: 't', fetch: first.fn, sleep: noSleep });
    expect(r1).toMatchObject({ username: 'tester', downloaded: 2, upToDate: false });
    expect(r1.summary?.added).toBe(2);
    expect(r1.summary?.kind).toBe('lichess-sync');
    expect(new URL(first.calls[0].url).searchParams.has('since')).toBe(false);

    expect(await getUsernames()).toEqual([{ platform: 'lichess', name: 'Tester' }]);
    const games = await db.games.toArray();
    expect(games).toHaveLength(2);
    expect(
      games.every(
        (g) => g.platform === 'lichess' && g.myColor === 'white' && g.myResult === 'win' && g.timeClass === 'blitz',
      ),
    ).toBe(true);
    expect(games[0].url).toBe('https://lichess.org/abc1');

    const row = await db.lichessSync.get('tester');
    expect(row?.since).toBe(game(2).createdAt + 1);
    expect(row?.games).toBe(2);

    // second run: resumes from the cursor, nothing new
    const second = fakeFetch([{ status: 200, body: '' }]);
    const r2 = await runLichessSync('tester', { token: 't', fetch: second.fn, sleep: noSleep });
    expect(new URL(second.calls[0].url).searchParams.get('since')).toBe(String(game(2).createdAt + 1));
    expect(r2).toMatchObject({ downloaded: 0, upToDate: true, summary: undefined });
    expect((await db.lichessSync.get('tester'))?.since).toBe(game(2).createdAt + 1);

    // a full re-download ignores the cursor and finds only duplicates
    const third = fakeFetch([{ status: 200, body: ndjson([{ ...game(1), rated: false }, game(2)]) }]);
    const r3 = await runLichessSync('tester', { token: 't', fetch: third.fn, sleep: noSleep, full: true });
    expect(new URL(third.calls[0].url).searchParams.has('since')).toBe(false);
    expect(r3.summary).toMatchObject({ added: 0, duplicates: 2 });
    // but it does fill in that a game stored before the flag was kept was casual
    expect((await db.gameFacts.bulkGet(games.map((g) => g.id))).map((f) => f?.rated)).toEqual(
      games.map((g) => !g.url!.endsWith('abc1')),
    );
    expect(await db.games.count()).toBe(2);
  });

  it('does not add the username or touch the cursor when the request is refused', async () => {
    const { fn } = fakeFetch([{ status: 404 }]);
    await expect(runLichessSync('nobody', { token: 't', fetch: fn, sleep: noSleep })).rejects.toMatchObject({
      kind: 'not-found',
    });
    expect(await getUsernames()).toEqual([]);
    expect(await db.lichessSync.count()).toBe(0);
  });

  it('keeps what arrived when the stream breaks part-way', async () => {
    const encoder = new TextEncoder();
    const broken = async (url: string) => {
      expect(url).not.toContain('correspondence');
      let sent = false;
      const body = new ReadableStream<Uint8Array>({
        pull(c) {
          if (!sent) {
            sent = true;
            c.enqueue(encoder.encode(ndjson([game(1)])));
          } else c.error(new TypeError('network error'));
        },
      });
      return new Response(body, { status: 200 });
    };
    const r = await runLichessSync('tester', { token: 't', fetch: broken, sleep: noSleep });
    expect(r.downloaded).toBe(1);
    expect(r.error).toMatch(/dropped/);
    expect(r.summary?.added).toBe(1);
    expect((await db.lichessSync.get('tester'))?.since).toBe(game(1).createdAt + 1);
  });

  const since = (url: string) => new URL(url).searchParams.get('since');

  it('finds a correspondence game that ended after newer games were synced, without listing the known ones again', async () => {
    const t0 = Date.now() - 100 * 86_400_000;
    const early = game(1, t0);
    const late = game(2, t0 + 1000); // started before the first sync, still running then
    const run = (live: LichessGame[], slow: LichessGame[]) => {
      const f = fakeFetch([{ status: 200, body: ndjson(live) }], { status: 200, body: ndjson(slow) });
      return runLichessSync('tester', { token: 't', fetch: f.fn, sleep: noSleep }).then((r) => ({ r, calls: f.calls }));
    };
    const first = await run([game(3)], [early]);
    expect(first.r).toMatchObject({ downloaded: 2 });
    expect(since(first.calls[1].url)).toBeNull(); // the first time from the beginning

    const again = await run([], [early]);
    expect(again.r).toMatchObject({ downloaded: 0, upToDate: true, summary: undefined });
    expect(await db.imports.count()).toBe(1); // no line in the history for a sync that found nothing
    const from = Number(since(again.calls[1].url));
    expect(Date.now() - from).toBeGreaterThanOrEqual(CORRESPONDENCE_OVERLAP);
    expect(Date.now() - from).toBeLessThan(CORRESPONDENCE_OVERLAP + 60_000);

    const third = await run([], [early, late]);
    expect(third.r).toMatchObject({ downloaded: 1, upToDate: false });
    expect(await db.games.count()).toBe(3);
    expect((await db.lichessSync.get('tester'))?.games).toBe(3);
  });

  it('does not count correspondence games again that a version without the separate request had synced', async () => {
    const f = fakeFetch([{ status: 200, body: ndjson([game(1), game(2)]) }], { status: 200, body: '' });
    await runLichessSync('tester', { token: 't', fetch: f.fn, sleep: noSleep });
    await db.lichessSync.update('tester', { correspondence: undefined });
    const g = fakeFetch([{ status: 200, body: '' }], { status: 200, body: ndjson([game(1), game(2)]) });
    const r = await runLichessSync('tester', { token: 't', fetch: g.fn, sleep: noSleep });
    expect(since(g.calls[1].url)).toBeNull();
    expect(r).toMatchObject({ downloaded: 0, upToDate: true });
    expect((await db.lichessSync.get('tester'))?.games).toBe(2);
  });

  it('stores games and the resume point while it downloads', async () => {
    const encoder = new TextEncoder();
    const abort = new AbortController();
    const many = Array.from({ length: 450 }, (_, i) => {
      const at = `[UTCDate "2024.02.01"]\n[UTCTime "${new Date(i * 1000).toISOString().slice(11, 19)}"]`;
      return { ...game(1, 1000 + i), id: `g${i}`, pgn: pgn(1).replace(/\[UTCDate.*\n\[UTCTime.*/, at) };
    });
    let part = 0;
    const endless = async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          async pull(c) {
            if (part++ === 0) c.enqueue(encoder.encode(ndjson(many)));
            else {
              await new Promise((r) => setTimeout(r)); // the user cancels here
              abort.abort();
              c.error(new Error('aborted'));
            }
          },
        }),
      );
    const run = runLichessSync('tester', { token: 't', fetch: endless, sleep: noSleep, signal: abort.signal });
    await expect(run).rejects.toThrow();
    expect(await db.games.count()).toBe(400);
    expect((await db.lichessSync.get('tester'))?.since).toBe(1000 + 399 + 1);
    expect((await db.imports.toArray())[0]).toMatchObject({ added: 400, unmatched: 0 });
  });

  it("leaves the usernames alone for someone else's games", async () => {
    const { fn } = fakeFetch([{ status: 200, body: ndjson([game(1)]) }]);
    await runLichessSync('tester', { token: 't', fetch: fn, sleep: noSleep, mine: false });
    expect(await getUsernames()).toEqual([]);
    expect((await db.games.toArray())[0].myColor).toBeUndefined();
  });
});
