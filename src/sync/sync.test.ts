import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { addGames } from '../db/gameFacts';
import { ChessDB, type Game } from '../db/schema';
import { closeOpenRuns, saveRun } from '../puzzles/store';
import type { PuzzleAttempt, PuzzleRun } from '../puzzles/types';
import { SCORES_VERSION, type StoredReview } from '../review/types';
import { schedule } from '../openings/drill';
import { ApiError, type PullResult, type PushResult, type SyncApi, type WireItem } from './api';
import { decode, encode } from './codec';
import { loadSyncState, resetSyncState, runSync } from './engine';

/** In-memory version of backend/src/Sync.php (same epoch / seq rules). */
class FakeServer {
  users = new Map<number, { seq: number; epoch: number; items: Map<string, WireItem & { seq: number }> }>();
  pullLimit = 500;
  pushes = 0;
  user(id: number) {
    if (!this.users.has(id)) this.users.set(id, { seq: 0, epoch: 1, items: new Map() });
    return this.users.get(id)!;
  }
  api(userId: number): SyncApi {
    return {
      pull: async (since, epoch): Promise<PullResult> => {
        const u = this.user(userId);
        const reset = epoch !== u.epoch;
        const from = reset ? 0 : since;
        const rows = [...u.items.values()]
          .filter((i) => i.seq > from)
          .sort((a, b) => a.seq - b.seq)
          .slice(0, this.pullLimit);
        return {
          items: rows.map(({ seq: _s, ...i }) => i),
          cursor: rows.length ? rows[rows.length - 1].seq : from,
          more: rows.length === this.pullLimit,
          epoch: u.epoch,
          head: u.seq,
          reset,
        };
      },
      push: async (epoch, items): Promise<PushResult> => {
        const u = this.user(userId);
        if (epoch !== u.epoch) throw new ApiError(409, 'epoch_changed', 'reset');
        this.pushes++;
        for (const it of items) {
          u.seq++;
          u.items.set(`${it.kind}:${it.key}`, { ...it, data: it.deleted ? null : it.data, seq: u.seq });
        }
        return { cursor: u.seq, epoch: u.epoch };
      },
    };
  }
  wipe(userId: number) {
    const u = this.user(userId);
    u.items.clear();
    u.epoch++;
    u.seq = 0;
  }
  live(userId: number, kind: string) {
    return [...this.user(userId).items.values()].filter((i) => i.kind === kind && !i.deleted);
  }
}

let n = 0;
const dbs: ChessDB[] = [];
function device() {
  const d = new ChessDB(`sync-test-${++n}`);
  dbs.push(d);
  return d;
}
afterEach(async () => {
  for (const d of dbs.splice(0)) {
    d.close();
    await d.delete();
  }
});

const game = (id: string, white = 'me', black = 'opp'): Game => ({
  id,
  platform: 'chesscom',
  playedAt: '2026-01-01T10:00:00Z',
  timeControl: '600',
  timeClass: 'rapid',
  white,
  black,
  whiteElo: 1500,
  blackElo: 1400,
  result: '1-0',
  termination: 'resignation',
  moves: ['e4', 'e5'],
  pgn: '1. e4 e5 1-0',
  opening: { eco: 'C20', name: "King's Pawn Game", family: "King's Pawn Game", plies: 2 },
});
const review = (gameId: string, createdAt: string, version = 2): StoredReview => ({
  gameId,
  engine: 'lite',
  depth: 16,
  multipv: 3,
  version,
  createdAt,
  plies: [],
});
const sync = (db: ChessDB, server: FakeServer, userId = 1) => runSync({ db, api: server.api(userId), userId });

describe('codec', () => {
  it('round-trips JSON through gzip + base64', async () => {
    const v = { a: 1, s: 'ü'.repeat(1000), list: [1, 2, 3] };
    const b64 = await encode(v);
    expect(b64.length).toBeLessThan(JSON.stringify(v).length);
    expect(await decode(b64)).toEqual(v);
  });
});

describe('runSync', () => {
  it('uploads everything on first sync, then nothing when unchanged', async () => {
    const server = new FakeServer();
    const a = device();
    await a.settings.put({ key: 'usernames', value: [{ platform: 'chesscom', name: 'me' }] });
    await a.games.bulkPut([{ ...game('g1'), myColor: 'white', myResult: 'win', importId: 3 }, game('g2')]);
    await a.reviews.put(review('g1', '2026-02-01T00:00:00Z'));
    const r1 = await sync(a, server);
    expect(r1.pushed).toBe(4);
    expect(server.live(1, 'game')).toHaveLength(2);
    // my* fields and importId are not uploaded
    const wire = await decode<Game>(server.live(1, 'game').find((i) => i.key === 'g1')!.data!);
    expect(wire.myColor).toBeUndefined();
    expect(wire.importId).toBeUndefined();

    const pushes = server.pushes;
    const r2 = await sync(a, server);
    expect(r2).toMatchObject({ pushed: 0, pulled: 0 });
    expect(server.pushes).toBe(pushes);
  });

  it('a second device pulls everything and derives my* from its usernames', async () => {
    const server = new FakeServer();
    const a = device();
    await a.settings.put({ key: 'usernames', value: [{ platform: 'chesscom', name: 'me' }] });
    await a.games.bulkPut([game('g1'), game('g2', 'opp', 'me')]);
    await a.reviews.put(review('g1', '2026-02-01T00:00:00Z'));
    await a.annotations.put({
      gameId: 'g1',
      tree: { nodes: {}, seq: 1 },
      shapes: { m1: [{ from: 'e2', to: 'e4', brush: 'green' }] },
      updatedAt: '2026-02-02T00:00:00Z',
    });
    await sync(a, server);

    server.pullLimit = 2; // forces paging
    const b = device();
    const r = await sync(b, server);
    expect(r.pulled).toBe(5);
    expect(r.pushed).toBe(0);
    const g2 = await b.games.get('g2');
    expect(g2).toMatchObject({ myColor: 'black', myResult: 'loss', opponent: 'opp' });
    expect(await b.reviews.get('g1')).toMatchObject({ createdAt: '2026-02-01T00:00:00Z' });
    expect((await b.annotations.get('g1'))?.shapes.m1).toHaveLength(1);
  });

  it("carries every method's saved accuracy to the other device", async () => {
    const server = new FakeServer();
    const a = device();
    const b = device();
    await a.games.put(game('g1'));
    const scores = {
      lichess: { white: 87, black: 79 },
      chesscom: { white: 83.1, black: 74.4 },
      custom: { white: 72, black: 68 },
    };
    await a.reviews.put({ ...review('g1', '2026-02-01T00:00:00Z'), scores, scored: SCORES_VERSION });
    await sync(a, server);
    await sync(b, server);
    expect(await b.reviews.get('g1')).toMatchObject({ scores, scored: SCORES_VERSION });
  });

  it('propagates deletions both ways', async () => {
    const server = new FakeServer();
    const a = device();
    const b = device();
    await a.games.bulkPut([game('g1'), game('g2')]);
    await sync(a, server);
    await sync(b, server);
    await b.games.delete('g1');
    await sync(b, server);
    expect(server.live(1, 'game').map((i) => i.key)).toEqual(['g2']);
    await sync(a, server);
    expect(await a.games.get('g1')).toBeUndefined();
    expect(await a.games.get('g2')).toBeDefined();
  });

  it('resolves reviews changed on both devices: newer version, then newer analysis wins', async () => {
    const server = new FakeServer();
    const a = device();
    const b = device();
    await a.games.put(game('g1'));
    await a.reviews.put(review('g1', '2026-01-01T00:00:00Z', 1));
    await sync(a, server);
    await sync(b, server);
    await a.reviews.put(review('g1', '2026-03-01T00:00:00Z', 1)); // later, old format
    await b.reviews.put(review('g1', '2026-02-01T00:00:00Z', 2)); // earlier, new format
    await sync(a, server);
    await sync(b, server); // b keeps its v2 and pushes it
    await sync(a, server);
    expect((await a.reviews.get('g1'))?.version).toBe(2);
    expect((await b.reviews.get('g1'))?.version).toBe(2);
  });

  it('newer annotation wins; a local edit survives a remote delete', async () => {
    const server = new FakeServer();
    const a = device();
    const b = device();
    const ann = (updatedAt: string) => ({ gameId: 'g1', tree: { nodes: {}, seq: 0 }, shapes: {}, updatedAt });
    await a.annotations.put(ann('2026-01-01'));
    await sync(a, server);
    await sync(b, server);
    await a.annotations.put(ann('2026-01-03'));
    await b.annotations.put(ann('2026-01-02'));
    await sync(a, server);
    await sync(b, server);
    expect((await b.annotations.get('g1'))?.updatedAt).toBe('2026-01-03');

    await a.annotations.delete('g1');
    await b.annotations.put(ann('2026-01-04'));
    await sync(a, server);
    await sync(b, server);
    await sync(a, server);
    expect((await a.annotations.get('g1'))?.updatedAt).toBe('2026-01-04');
  });

  it('syncs practised opening lines; the latest practice wins', async () => {
    const server = new FakeServer();
    const a = device();
    const b = device();
    const line = {
      slug: 'italian-game',
      name: 'Italian Game',
      sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'],
      side: 'white' as const,
    };
    const first = schedule(undefined, line, 0, new Date('2026-12-01T10:00:00Z'));
    await a.openingDrills.put(first);
    await sync(a, server);
    await sync(b, server);
    expect(await b.openingDrills.get(first.id)).toEqual(first);
    // practised on both: b's later run with mistakes wins over a's earlier clean one
    await a.openingDrills.put(schedule(first, line, 0, new Date('2026-12-02T10:00:00Z')));
    await b.openingDrills.put(schedule(first, line, 3, new Date('2026-12-03T10:00:00Z')));
    await sync(a, server);
    await sync(b, server);
    await sync(a, server);
    expect((await a.openingDrills.get(first.id))?.reps).toBe(0);
    expect((await b.openingDrills.get(first.id))?.reps).toBe(0);
  });

  it('merges usernames from both devices and re-derives games', async () => {
    const server = new FakeServer();
    const a = device();
    const b = device();
    await a.settings.put({ key: 'usernames', value: [{ platform: 'chesscom', name: 'me' }] });
    await sync(a, server);
    await b.settings.put({ key: 'usernames', value: [{ platform: 'lichess', name: 'me2' }] });
    await b.games.put({ ...game('g9', 'opp', 'Me'), myColor: undefined });
    await sync(b, server);
    const row = await b.settings.get('usernames');
    expect(row?.key === 'usernames' && row.value.map((u) => u.name).sort()).toEqual(['me', 'me2']);
    expect((await b.games.get('g9'))?.myColor).toBe('black');
    await sync(a, server);
    const rowA = await a.settings.get('usernames');
    expect(rowA?.key === 'usernames' && rowA.value).toHaveLength(2);
  });

  it('syncs puzzle runs and attempts, mapping run ids between devices', async () => {
    const server = new FakeServer();
    const a = device();
    const b = device();
    await b.puzzleRuns.add({
      mode: 'rush3',
      at: '2025-01-01T00:00:00Z',
      score: 1,
      moves: 1,
      errors: 0,
      bestCombo: 1,
      highest: 900,
      ms: 1,
      puzzles: [],
    });
    const runId = await a.puzzleRuns.add({
      mode: 'storm',
      at: '2026-01-01T00:00:00Z',
      score: 5,
      moves: 9,
      errors: 1,
      bestCombo: 4,
      highest: 1500,
      ms: 180000,
      puzzles: [],
    });
    const attempt: PuzzleAttempt = {
      puzzleId: 'p1',
      at: '2026-01-01T00:01:00Z',
      mode: 'storm',
      solved: true,
      hinted: false,
      ms: 3000,
      puzzleRating: 1400,
      themes: ['fork'],
      fen: 'x',
      firstMove: 'e2e4',
      runId,
    };
    const attemptId = await a.puzzleAttempts.add(attempt);
    await a.settings.put({ key: 'puzzleRating', value: { rating: 1600, rd: 80, vol: 0.06, games: 30 } });
    await sync(a, server);
    await sync(b, server);
    const runsB = await b.puzzleRuns.toArray();
    const stormB = runsB.find((r) => r.mode === 'storm')!;
    expect(stormB.id).not.toBe(runId); // b already had a run with id 1
    const attB = (await b.puzzleAttempts.toArray())[0];
    expect(attB.runId).toBe(stormB.id);
    expect(await b.settings.get('puzzleRating')).toMatchObject({ value: { rating: 1600 } });

    // a vote is a change of the attempt
    await a.puzzleAttempts.update(attemptId, { vote: 1 });
    await sync(a, server);
    await sync(b, server);
    expect((await b.puzzleAttempts.toArray())[0].vote).toBe(1);
    expect(await b.puzzleAttempts.count()).toBe(1);
    // and b's own run reached a
    await sync(a, server);
    expect(await a.puzzleRuns.count()).toBe(2);
  });

  it('syncs a puzzle run as it grows, and links attempts that arrive before it', async () => {
    const server = new FakeServer();
    const a = device();
    const b = device();
    const at = '2026-01-01T00:00:00Z';
    const run = (score: number): PuzzleRun => ({
      mode: 'streak',
      at,
      score,
      moves: score,
      errors: 0,
      bestCombo: score,
      highest: 900,
      ms: 1,
      puzzles: Array.from({ length: score }, (_, i) => ({ id: `p${i}`, rating: 900, solved: true })),
      open: true,
    });
    const attempt = (i: number): PuzzleAttempt => ({
      puzzleId: `p${i}`,
      at: `2026-01-01T00:00:0${i}Z`,
      mode: 'streak',
      solved: true,
      hinted: false,
      ms: 1,
      puzzleRating: 900,
      themes: [],
      fen: '',
      firstMove: 'e2e4',
    });
    await saveRun(a, run(1), attempt(0));
    await sync(a, server);
    await saveRun(a, run(2), attempt(1));
    await sync(a, server); // the run now has a higher seq than its first attempt

    server.pullLimit = 1;
    await sync(b, server);
    const [got] = await b.puzzleRuns.toArray();
    expect(got).toMatchObject({ score: 2, rev: 2, open: true });
    const linked = await b.puzzleAttempts.toArray();
    expect(linked.map((x) => x.runId)).toEqual([got.id, got.id]);
    expect(linked.some((x) => 'runKey' in x)).toBe(false);

    // resumed and ended on the other device: still one run everywhere
    await saveRun(b, run(3), attempt(2));
    await closeOpenRuns(b, 'streak');
    await sync(b, server);
    await sync(a, server);
    const [back, ...more] = await a.puzzleRuns.toArray();
    expect(more).toEqual([]);
    expect(back).toMatchObject({ score: 3, rev: 4 });
    expect(back.open).toBeUndefined();
    expect(await a.puzzleAttempts.count()).toBe(3);
    expect(await sync(a, server)).toMatchObject({ pushed: 0, pulled: 0 });
  });

  it('keeps the copy of a run that got further when both sides have it', async () => {
    const server = new FakeServer();
    const a = device();
    const b = device();
    const run = { mode: 'streak', at: 't', moves: 0, errors: 0, bestCombo: 0, highest: 0, ms: 0, puzzles: [] } as const;
    await a.puzzleRuns.add({ ...run, puzzles: [], score: 5, rev: 6 });
    await b.puzzleRuns.add({ ...run, puzzles: [], score: 2, rev: 3 });
    await sync(a, server);
    await sync(b, server);
    expect((await b.puzzleRuns.toArray()).map((r) => r.score)).toEqual([5]);
    await saveRun(a, { ...run, puzzles: [], score: 6 });
    await resetSyncState(b);
    await saveRun(b, { ...run, puzzles: [], score: 5 });
    await saveRun(b, { ...run, puzzles: [], score: 7 });
    await sync(a, server);
    await sync(b, server);
    await sync(a, server);
    expect((await a.puzzleRuns.toArray()).map((r) => r.score)).toEqual([7]);
  });

  it('is not confused by an older app, which sends every run back with the stamp 1', async () => {
    const server = new FakeServer();
    const a = device();
    const c = device();
    const run = (score: number): PuzzleRun => ({
      ...{ mode: 'streak', at: 't', moves: 0, errors: 0, bestCombo: 0, highest: 0, ms: 0, puzzles: [] },
      score,
    });
    const echo = async (score: number, rev: number) => {
      const data = await encode({ ...run(score), rev });
      await server.api(1).push(1, [{ kind: 'puzzleRun', key: 'streak|t', stamp: '1', deleted: false, data }]);
    };
    await saveRun(a, run(1));
    await sync(a, server);
    await sync(c, server);
    await saveRun(a, run(2));
    await sync(a, server);
    await echo(2, 2);
    expect(await sync(a, server)).toMatchObject({ pulled: 1, pushed: 0 }); // no endless back and forth
    await sync(c, server);
    expect((await c.puzzleRuns.toArray()).map((r) => r.score)).toEqual([2]);

    // sent back late, over a newer save: the newer one stays and goes up again
    await saveRun(a, run(3));
    await sync(a, server);
    await echo(2, 2);
    expect(await sync(a, server)).toMatchObject({ pushed: 1 });
    await sync(c, server);
    for (const d of [a, c]) expect((await d.puzzleRuns.toArray()).map((r) => r.score)).toEqual([3]);
  });

  it('starts over after the cloud copy is wiped, and after an account switch', async () => {
    const server = new FakeServer();
    const a = device();
    await a.games.bulkPut([game('g1'), game('g2')]);
    await sync(a, server);
    server.wipe(1);
    const r = await sync(a, server);
    expect(r.pushed).toBe(2); // re-uploads its copy
    expect((await loadSyncState(a))?.epoch).toBe(2);

    const r2 = await sync(a, server, 2); // another account on this browser
    expect(r2.pushed).toBe(2);
    expect(server.live(2, 'game')).toHaveLength(2);
    await resetSyncState(a);
    expect(await a.syncMeta.count()).toBe(0);
  });

  it('does not pull back its own pushes when nobody else wrote', async () => {
    const server = new FakeServer();
    const a = device();
    await a.games.bulkPut([game('g1')]);
    await sync(a, server);
    const s = await loadSyncState(a);
    expect(s?.cursor).toBe(1);
    const r = await sync(a, server);
    expect(r.pulled).toBe(0);
  });
});

describe('kind-limited push', () => {
  it('only diffs the kinds that were written since the last run', async () => {
    const server = new FakeServer();
    const a = device();
    await addGames(a, [game('g1')]);
    await sync(a, server);
    expect(server.live(1, 'game')).toHaveLength(1);

    // a new game, but the caller says only reviews changed: the game is not looked at (and not pushed)
    await addGames(a, [game('g2', 'me', 'opp2')]);
    await runSync({ db: a, api: server.api(1), userId: 1, kinds: new Set(['review']) });
    expect(server.live(1, 'game')).toHaveLength(1);

    // once games are named, it goes up
    await runSync({ db: a, api: server.api(1), userId: 1, kinds: new Set(['game']) });
    expect(server.live(1, 'game')).toHaveLength(2);
  });
});
