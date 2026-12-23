import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { addGames, deleteGames, removeGames, restoreGames } from '../db/gameFacts';
import { ChessDB, type Game, type OpeningDrill } from '../db/schema';
import { newSet, withResult } from '../puzzles/sets';
import { addSolve, closeOpenRuns, saveRun } from '../puzzles/store';
import type { PuzzleAttempt, PuzzleCard, PuzzleRun } from '../puzzles/types';
import { SCORES_VERSION, type StoredReview } from '../review/types';
import { schedule } from '../openings/drill';
import { removeLine, resetLine } from '../openings/drillStore';
import { ApiError } from './api';
import { decode, encode } from './codec';
import { PUZZLE_KINDS } from './choices';
import { countUnsynced, forgetSynced, loadSyncState, mergeQuestion, resetSyncState, runSync } from './engine';
import { FakeServer } from './fakeServer';
import { makePref, type SyncedPref } from './prefs';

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

  it('syncs the puzzles on repeat; the latest review wins', async () => {
    const server = new FakeServer();
    const a = device();
    const b = device();
    const card = (interval: number, updatedAt: string) => ({
      id: '00008',
      rating: 1500,
      reps: 1,
      interval,
      ease: 2.5,
      lapses: 0,
      due: '2026-12-04T00:00:00.000Z',
      lastAt: updatedAt,
      updatedAt,
    });
    await a.puzzleCards.put(card(1, '2026-12-01T10:00:00.000Z'));
    await sync(a, server);
    await sync(b, server);
    expect(await b.puzzleCards.toArray()).toEqual(await a.puzzleCards.toArray());
    await a.puzzleCards.put(card(3, '2026-12-02T10:00:00.000Z'));
    await b.puzzleCards.put(card(0, '2026-12-03T10:00:00.000Z'));
    for (const d of [a, b, a]) await sync(d, server);
    expect((await a.puzzleCards.get('00008'))?.interval).toBe(0);
    expect((await b.puzzleCards.get('00008'))?.interval).toBe(0);
  });

  it('syncs the repertoire and the saved analyses; the latest change wins, and what is removed goes', async () => {
    const server = new FakeServer();
    const a = device();
    const b = device();
    const move = (san: string, updatedAt: string) => ({
      id: 'white|x w - -',
      side: 'white' as const,
      epd: 'x w - -',
      san,
      path: ['e4', 'e5'],
      updatedAt,
    });
    const analysis = (name: string, updatedAt: string) => ({
      id: 'a1',
      name,
      tree: { nodes: {}, seq: 1 },
      nodeId: 'm0',
      shapes: {},
      createdAt: '2026-12-01',
      updatedAt,
    });
    await a.repertoire.put(move('Nf3', '2026-12-01'));
    await a.analyses.put(analysis('Mine', '2026-12-01'));
    for (const d of [a, b]) await sync(d, server);
    expect(await b.repertoire.toArray()).toEqual(await a.repertoire.toArray());
    expect(await b.analyses.toArray()).toEqual(await a.analyses.toArray());
    await a.repertoire.put(move('Bc4', '2026-12-03'));
    await b.repertoire.put(move('d4', '2026-12-02'));
    await b.analyses.put(analysis('Renamed', '2026-12-02'));
    for (const d of [a, b, a]) await sync(d, server);
    for (const d of [a, b]) {
      expect((await d.repertoire.toArray()).map((r) => r.san)).toEqual(['Bc4']);
      expect((await d.analyses.toArray()).map((r) => r.name)).toEqual(['Renamed']);
    }
    await a.repertoire.clear();
    await a.analyses.clear();
    for (const d of [a, b]) await sync(d, server);
    expect([await b.repertoire.count(), await b.analyses.count()]).toEqual([0, 0]);
  });

  it('syncs puzzle sets; the copy that got further wins', async () => {
    const server = new FakeServer();
    const a = device();
    const b = device();
    const puzzles = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }] as never;
    const set = newSet(puzzles, 'mix', 1500, new Date('2026-12-01T10:00:00Z'));
    await a.puzzleSets.add(set);
    await sync(a, server);
    await sync(b, server);
    expect(await b.puzzleSets.toArray()).toEqual([set]);
    // a played two puzzles, b one of them later
    const one = withResult(set, 0, 'p1', { ok: true, ms: 1000 }, new Date('2026-12-02T10:00:00Z'));
    await a.puzzleSets.put(withResult(one, 0, 'p2', { ok: true, ms: 1000 }, new Date('2026-12-02T10:01:00Z')));
    await b.puzzleSets.put(withResult(set, 0, 'p1', { ok: false, ms: 9000 }, new Date('2026-12-03T10:00:00Z')));
    for (const d of [a, b, a]) await sync(d, server);
    expect((await b.puzzleSets.get(set.id))?.cycles[0].results).toHaveLength(2);
    expect(await b.puzzleSets.toArray()).toEqual(await a.puzzleSets.toArray());
  });

  describe('practised lines of an older app, one card for both sides', () => {
    const line = {
      slug: 'italian-game',
      name: 'Italian Game',
      sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'],
      side: 'black' as const,
    };
    const card = schedule(undefined, line, 0, new Date('2026-12-01T10:00:00Z'));
    const OLD_ID = 'italian-game|e4 e5 Nf3 Nc6 Bc4';
    const old: OpeningDrill = { ...card, id: OLD_ID };
    /** what an older app pushes: the card under its old key */
    const pushOld = async (server: FakeServer, d: OpeningDrill) =>
      server
        .api(1)
        .push(server.user(1).epoch, [
          { kind: 'openingDrill', key: d.id, stamp: d.updatedAt, deleted: false, data: await encode(d) },
        ]);
    const ids = async (d: ChessDB) => (await d.openingDrills.toArray()).map((x) => x.id);

    it('the upgrade moves the cards, and the sync neither deletes nor doubles them', async () => {
      const name = `sync-test-${++n}`;
      const v17 = new Dexie(name);
      v17.version(17).stores({ openingDrills: 'id, due, slug, updatedAt', syncMeta: 'id', settings: 'key' });
      await v17.table('openingDrills').put(old);
      await v17.table('syncMeta').put({ id: `openingDrill:${OLD_ID}`, stamp: old.updatedAt });
      await v17.table('settings').put({ key: 'syncState', value: { userId: 1, epoch: 1, cursor: 1 } });
      v17.close();
      const server = new FakeServer();
      await pushOld(server, old);

      const a = new ChessDB(name);
      dbs.push(a);
      expect(await a.openingDrills.toArray()).toEqual([card]);
      await sync(a, server);
      // the older app keeps its copy in the cloud
      expect(
        server
          .live(1, 'openingDrill')
          .map((i) => i.key)
          .sort(),
      ).toEqual([OLD_ID, card.id].sort());
      expect((await sync(a, server)).pushed).toBe(0);

      // a new browser gets one card out of the two
      const b = device();
      expect((await sync(b, server)).pushed).toBe(0);
      expect(await b.openingDrills.toArray()).toEqual([card]);
      expect((await sync(b, server)).pushed).toBe(0);
    });

    it('later practice in the older app is taken over, but never undoes progress made here', async () => {
      const server = new FakeServer();
      const a = device();
      await pushOld(server, old);
      await sync(a, server);
      expect(await ids(a)).toEqual([card.id]);
      // practised on here
      let mine = card;
      for (let i = 0; i < 3; i++) mine = schedule(mine, line, 0, new Date(mine.due));
      await a.openingDrills.put(mine);
      await sync(a, server);
      // the older app practises its outdated copy
      const at = '2027-02-01T10:00:00.000Z';
      await pushOld(server, {
        ...old,
        interval: 3,
        reps: 2,
        due: '2027-02-04T10:00:00.000Z',
        lastAt: at,
        updatedAt: at,
      });
      await sync(a, server);
      expect(await a.openingDrills.toArray()).toEqual([{ ...mine, lastAt: at, updatedAt: at }]);
      await sync(a, server);
      const b = device();
      await sync(b, server);
      expect(await b.openingDrills.toArray()).toEqual(await a.openingDrills.toArray());
    });

    it('a removed line is gone everywhere, also with the older app’s copy in the cloud', async () => {
      const server = new FakeServer();
      const [a, b] = [device(), device()];
      await pushOld(server, old);
      await sync(a, server);
      await sync(b, server);
      const undo = await removeLine(card, a);
      await undo();
      expect(await ids(a)).toEqual([card.id]);
      await sync(a, server);
      await sync(b, server);
      expect(await ids(b)).toEqual([card.id]);

      await removeLine((await a.openingDrills.get(card.id))!, a);
      await sync(a, server);
      await sync(b, server);
      expect(await ids(b)).toEqual([]);
      const c = device();
      await sync(c, server);
      expect(await ids(c)).toEqual([]);
    });

    it('a reset line starts over on every device', async () => {
      const server = new FakeServer();
      const [a, b] = [device(), device()];
      await a.openingDrills.put(card);
      await sync(a, server);
      await sync(b, server);
      const undo = await resetLine(card, a);
      await sync(a, server);
      await sync(b, server);
      expect(await b.openingDrills.get(card.id)).toMatchObject({ reps: 0, interval: 0, lapses: 0 });
      await new Promise((r) => setTimeout(r, 5));
      await undo();
      await sync(a, server);
      await sync(b, server);
      expect(await b.openingDrills.get(card.id)).toMatchObject({ reps: 1, interval: 1, due: card.due });
    });

    it('the sides stay apart', async () => {
      const server = new FakeServer();
      const a = device();
      const white = schedule(undefined, { ...line, side: 'white' }, 3, new Date('2026-12-05T10:00:00Z'));
      await a.openingDrills.put(white);
      await pushOld(server, old);
      await sync(a, server);
      expect((await ids(a)).sort()).toEqual([card.id, white.id].sort());
      expect(await a.openingDrills.get(white.id)).toEqual(white);
    });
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

  it('counts the rated puzzles of both devices after both were offline', async () => {
    const server = new FakeServer();
    const [a, b] = [device(), device()];
    const solve = (db: ChessDB, id: string, hour: number, solved: boolean) =>
      addSolve(db, {
        puzzleId: id,
        at: `2026-02-01T${String(hour).padStart(2, '0')}:00:00.000Z`,
        mode: 'rated',
        solved,
        hinted: false,
        ms: 1,
        puzzleRating: 1500,
        puzzleRd: 80,
        themes: [],
        fen: '',
        firstMove: '',
      });
    const rating = async (db: ChessDB) => {
      const row = await db.settings.get('puzzleRating');
      return row?.key === 'puzzleRating' ? row.value : undefined;
    };
    await solve(a, 'first', 1, true);
    await sync(a, server);
    await sync(b, server);
    await solve(a, 'a1', 2, true);
    await solve(a, 'a2', 4, true);
    await solve(b, 'b1', 3, false);
    await sync(a, server);
    await sync(b, server);
    await sync(a, server);
    expect((await rating(a))!.games).toBe(4);
    expect(await rating(b)).toEqual(await rating(a));
    // and it stays put
    expect((await sync(b, server)).pushed).toBe(0);
    expect((await sync(a, server)).pushed).toBe(0);
  });

  it('settles the puzzle rating also after a download that was interrupted', async () => {
    const server = new FakeServer();
    const [a, b] = [device(), device()];
    const solve = (db: ChessDB, id: string, hour: number, solved: boolean) =>
      addSolve(db, {
        puzzleId: id,
        at: `2026-02-01T0${hour}:00:00.000Z`,
        mode: 'rated',
        solved,
        hinted: false,
        ms: 1,
        puzzleRating: 1500,
        themes: [],
        fen: '',
        firstMove: '',
      });
    await solve(a, 'a1', 1, true);
    await solve(a, 'a2', 3, true);
    await solve(b, 'b1', 2, false);
    await sync(a, server);
    // the connection breaks after the page that brought the attempts
    server.pullLimit = 3;
    const api = server.api(1);
    let pages = 0;
    const broken = {
      ...api,
      pull: (...p: Parameters<typeof api.pull>) => (pages++ ? Promise.reject(new Error('offline')) : api.pull(...p)),
    };
    await expect(runSync({ db: b, api: broken, userId: 1 })).rejects.toThrow('offline');
    expect(await b.puzzleAttempts.count()).toBe(3);
    await sync(b, server);
    const row = await b.settings.get('puzzleRating');
    expect(row).toMatchObject({ value: { games: 3 } });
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
    // which account it was stays known, so that signing in to another one asks first
    expect(await loadSyncState(a)).toEqual({ userId: 2, epoch: 0, cursor: 0 });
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

describe('a device that ran an older version', () => {
  /** What 2.x left behind: a cursor past items it did not understand, and no list of what it knew. */
  async function forgetKnown(db: ChessDB) {
    const { known: _known, ...old } = (await loadSyncState(db))!;
    await db.syncState.put({ ...old, id: 'account' });
  }

  it('pulls once more for the kinds it skipped, and keeps local edits and deletes', async () => {
    const server = new FakeServer();
    const a = device();
    const b = device();
    const line = { slug: 'x', name: 'X', sans: ['e4'], side: 'white' as const };
    const drill = schedule(undefined, line, 0, new Date('2026-12-01T10:00:00Z'));
    const ann = (updatedAt: string) => ({ gameId: 'g1', tree: { nodes: {}, seq: 0 }, shapes: {}, updatedAt });
    await addGames(a, [game('g1'), game('g2')]);
    await a.annotations.put(ann('2026-01-01'));
    await a.openingDrills.put(drill);
    await sync(a, server);
    await sync(b, server);
    await b.openingDrills.clear();
    await b.syncMeta.delete(`openingDrill:${drill.id}`);
    await forgetKnown(b);

    await b.games.delete('g2');
    await b.annotations.put(ann('2026-01-02'));
    await sync(b, server);
    expect(await b.openingDrills.get(drill.id)).toEqual(drill);
    expect(await b.games.get('g2')).toBeUndefined();
    expect((await b.annotations.get('g1'))?.updatedAt).toBe('2026-01-02');
    expect(server.live(1, 'game').map((i) => i.key)).toEqual(['g1']);
    expect(await sync(b, server)).toMatchObject({ pulled: 0, pushed: 0 }); // once is enough
  });

  it('never deletes in the account what was turned off before its first sync', async () => {
    const server = new FakeServer();
    const b = device();
    await addGames(b, [game('g1')]);
    await b.reviews.put(review('g1', '2026-02-01T00:00:00Z'));
    await sync(b, server);
    await forgetKnown(b);
    await runSync({ db: b, api: server.api(1), userId: 1, scope: { off: new Set(['review']) } });
    await b.reviews.clear();
    await sync(b, server);
    expect(server.live(1, 'review')).toHaveLength(1);
    expect(await b.reviews.count()).toBe(1);
  });

  it('does not take a setting it does not know for one that was deleted here', async () => {
    const server = new FakeServer();
    const a = device();
    const data = await encode({ x: 1 });
    await server.api(1).push(1, [{ kind: 'setting', key: 'future', stamp: 's', deleted: false, data }]);
    expect(await sync(a, server)).toMatchObject({ pulled: 1, pushed: 0 });
    expect(await countUnsynced(a)).toBe(0);
    expect(server.live(1, 'setting')).toHaveLength(1);
  });

  it('moves the sync state out of the settings', async () => {
    const name = `sync-test-${++n}`;
    const old = new Dexie(name);
    old.version(17).stores({ settings: 'key', openingDrills: 'id, due, slug, updatedAt', syncMeta: 'id' });
    const state = { userId: 7, epoch: 2, cursor: 40, lastSyncedAt: '2026-12-01T00:00:00Z' };
    await old.table('settings').bulkPut([
      { key: 'syncState', value: state },
      { key: 'usernames', value: [] },
    ]);
    old.close();
    const now = new ChessDB(name);
    dbs.push(now);
    expect(await loadSyncState(now)).toEqual(state);
    expect(await now.settings.toCollection().primaryKeys()).toEqual(['usernames']);
  });
});

describe('deleting', () => {
  it('a delete on one device survives a sync of the other at the same moment', async () => {
    const server = new FakeServer();
    const a = device();
    await addGames(a, [game('g1'), game('g2')]);
    await sync(a, server);
    // the server sends g1 again (the cursor was not moved past it); it was deleted here meanwhile
    await a.syncState.update('account', { cursor: 0 });
    await a.games.delete('g1');
    await sync(a, server);
    expect(await a.games.get('g1')).toBeUndefined();
    expect(server.live(1, 'game').map((i) => i.key)).toEqual(['g2']);
  });

  it('lets the other device fetch the games again after everything was deleted', async () => {
    const server = new FakeServer();
    const a = device();
    const b = device();
    await addGames(a, [game('g1'), game('g2')]);
    await sync(a, server);
    await sync(b, server);
    await b.chesscomMonths.put({ id: 'me/2026/01', username: 'me', month: '2026/01', fetchedAt: '', games: 2 });
    await b.lichessSync.put({ username: 'me', since: 5, fetchedAt: '', games: 2 });
    await deleteGames(a, ['g1']);
    await sync(a, server);
    await sync(b, server);
    expect(await b.chesscomMonths.count()).toBe(1); // still a game left: the months stay fetched
    await deleteGames(a, ['g2']);
    await sync(a, server);
    await sync(b, server);
    expect(await b.games.count()).toBe(0);
    expect(await b.chesscomMonths.count()).toBe(0);
    expect(await b.lichessSync.count()).toBe(0);
  });

  it('only in this browser: the next sync brings the games back instead of deleting them everywhere', async () => {
    const server = new FakeServer();
    const a = device();
    await addGames(a, [game('g1')]);
    await a.reviews.put(review('g1', '2026-02-01T00:00:00Z'));
    await sync(a, server);
    await forgetSynced(a, ['game']);
    await deleteGames(a, ['g1']);
    expect((await loadSyncState(a))?.lastSyncedAt).toBeUndefined();
    expect(await sync(a, server)).toMatchObject({ pushed: 0 });
    expect(await a.games.count()).toBe(1);
    expect(server.live(1, 'game')).toHaveLength(1);
  });

  it('deleted games go from the other device with all that belongs to them, and come back after an undo', async () => {
    const server = new FakeServer();
    const [a, b] = [device(), device()];
    await addGames(a, [game('g1'), game('g2')]);
    await a.reviews.bulkPut([review('g1', '2026-02-01T00:00:00Z'), review('g2', '2026-02-01T00:00:00Z')]);
    await a.annotations.put({ gameId: 'g1', tree: {} as never, shapes: {}, updatedAt: '2026-02-01T00:00:00Z' });
    await a.puzzleCards.put({ id: 'g-g1-12', due: '2026-02-01', updatedAt: '2026-01-01' } as PuzzleCard);
    await a.gameMarks.put({ gameId: 'g1', star: true, note: '', updatedAt: '2026-02-01T00:00:00Z' });
    await sync(a, server);
    await sync(b, server);
    const counts = () =>
      Promise.all([b.games, b.gameFacts, b.reviews, b.annotations, b.puzzleCards, b.gameMarks].map((t) => t.count()));
    expect(await counts()).toEqual([2, 2, 2, 1, 1, 1]);
    const removed = await removeGames(a, ['g1']);
    await sync(a, server);
    await sync(b, server);
    expect(await counts()).toEqual([1, 1, 1, 0, 0, 0]);
    // a site sync there leaves the game out too
    expect(await b.deletedGames.toCollection().primaryKeys()).toEqual(['g1']);
    await restoreGames(a, removed!);
    await sync(a, server);
    await sync(b, server);
    expect(await counts()).toEqual([2, 2, 2, 1, 1, 1]);
    expect(await b.deletedGames.count()).toBe(0);
  });

  it('a star from one device and a lesson from another end up together on both', async () => {
    const server = new FakeServer();
    const [a, b] = [device(), device()];
    await addGames(a, [game('g1')]);
    await sync(a, server);
    await sync(b, server);
    await a.gameMarks.put({ gameId: 'g1', star: true, note: '', updatedAt: '2026-02-01T00:00:00.000Z' });
    await b.gameMarks.put({ gameId: 'g1', star: false, note: 'Castle', updatedAt: '2026-02-02T00:00:00.000Z' });
    await sync(a, server);
    await sync(b, server);
    await sync(a, server);
    for (const d of [a, b]) expect(await d.gameMarks.get('g1')).toMatchObject({ star: true, note: 'Castle' });
    // taking both away takes them away there too
    await a.gameMarks.clear();
    await sync(a, server);
    await sync(b, server);
    expect(await b.gameMarks.count()).toBe(0);
  });

  it('puzzles reset while signed out come back too, those on repeat included', async () => {
    const server = new FakeServer();
    const a = device();
    await a.puzzleCards.put({ id: 'abc', due: '2026-02-01', updatedAt: '2026-01-01' } as PuzzleCard);
    await sync(a, server);
    await forgetSynced(a, PUZZLE_KINDS);
    await a.puzzleCards.clear();
    await sync(a, server);
    expect(await a.puzzleCards.count()).toBe(1);
    expect(server.live(1, 'puzzleCard')).toHaveLength(1);
  });
});

describe('mergeQuestion', () => {
  it('asks when two libraries would be combined', () => {
    const some = { game: 3 };
    const none = { game: 0, review: 0 };
    expect(mergeQuestion(1, undefined, some, some)).toBe('both');
    expect(mergeQuestion(1, undefined, some, undefined)).toBe('both'); // the server did not say
    expect(mergeQuestion(1, 2, some, none)).toBe('other');
    expect(mergeQuestion(1, 2, some, some)).toBe('other');
  });
  it('does not ask when there is nothing to combine, or the same account comes back', () => {
    const some = { game: 3 };
    expect(mergeQuestion(1, undefined, some, {})).toBeNull();
    expect(mergeQuestion(1, undefined, some, { setting: 2 })).toBeNull();
    expect(mergeQuestion(1, undefined, { game: 0 }, some)).toBeNull();
    expect(mergeQuestion(1, 2, { game: 0 }, some)).toBeNull();
    expect(mergeQuestion(1, 1, some, some)).toBeNull();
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

describe('an item the server refuses', () => {
  it('does not hold up the others, and is sent again only when it changed', async () => {
    const server = new FakeServer();
    server.refuse = (i) => i.key === 'g7' || (i.kind === 'review' && i.stamp === '2026-02-01T00:00:00Z');
    const a = device();
    await addGames(
      a,
      Array.from({ length: 20 }, (_, i) => game(`g${i}`)),
    );
    await a.reviews.put(review('g1', '2026-02-01T00:00:00Z'));
    const rejected = new Map<string, string>();
    const run = () => runSync({ db: a, api: server.api(1), userId: 1, rejected });
    const r = await run();
    expect(r).toMatchObject({ pushed: 19, rejected: { game: 1, review: 1 } });
    expect(server.live(1, 'game')).toHaveLength(19);
    const pushes = server.pushes;
    expect(await run()).toMatchObject({ pushed: 0, rejected: { game: 1, review: 1 } });
    expect(server.pushes).toBe(pushes);
    expect(await countUnsynced(a)).toBe(2);
    await a.reviews.put(review('g1', '2026-02-02T00:00:00Z'));
    await a.games.delete('g7');
    expect(await run()).toMatchObject({ pushed: 1, rejected: {} });
  });

  it('asks once per kind that a server from before this version does not know', async () => {
    const server = new FakeServer();
    const a = device();
    await a.puzzleCards.bulkPut(
      Array.from({ length: 100 }, (_, i) => ({ id: `p${i}`, updatedAt: '2026-01-01' }) as PuzzleCard),
    );
    await addGames(a, [game('g1')]);
    let asked = 0;
    const api = server.api(1);
    const push: typeof api.push = async (epoch, items) => {
      asked++;
      if (items.some((i) => i.kind === 'puzzleCard'))
        throw new ApiError(400, 'bad_item', 'Item 0 has an unknown kind.'); // the words of backend/src/Sync.php
      return api.push(epoch, items);
    };
    const r = await runSync({ db: a, api: { ...api, push }, userId: 1 });
    expect(r).toMatchObject({ pushed: 1, rejected: { puzzleCard: 100 } });
    expect(asked).toBe(2);
    // the server was updated, and the page loaded again
    expect(await sync(a, server)).toMatchObject({ pushed: 100, rejected: {} });
  });

  it('comes after the small personal data', async () => {
    const server = new FakeServer();
    const a = device();
    await addGames(a, [game('g1')]);
    await a.annotations.put({ gameId: 'g1', tree: { nodes: {}, seq: 0 }, shapes: {}, updatedAt: '2026-01-01' });
    await a.settings.put({ key: 'usernames', value: [] });
    await sync(a, server);
    expect([...server.user(1).items.values()].map((i) => i.kind)).toEqual(['setting', 'annotation', 'game']);
  });
});

describe('preferences', () => {
  /** One browser's copy of a preference; `fields` are those its version of the app has. */
  function pref(stored: Record<string, unknown>, fields: Record<string, unknown> = { arrows: true, lines: 3 }) {
    const box = { v: stored };
    const p: SyncedPref = makePref(
      'board',
      fields,
      () => ({ ...fields, ...box.v }),
      (v) => (box.v = { ...box.v, ...v }),
    );
    return { box, prefs: [p] };
  }
  const run = (db: ChessDB, server: FakeServer, prefs: SyncedPref[]) =>
    runSync({ db, api: server.api(1), userId: 1, scope: { prefs } });

  it('follow the account, and leave what is not synced alone', async () => {
    const server = new FakeServer();
    const [a, b] = [device(), device()];
    const mine = pref({ lines: 5, token: 'secret' });
    const other = pref({ token: 'mine' });
    await run(a, server, mine.prefs);
    expect(await decode(server.live(1, 'pref')[0].data!)).toEqual({ arrows: true, lines: 5 });
    await run(b, server, other.prefs);
    expect(other.box.v).toEqual({ arrows: true, lines: 5, token: 'mine' });
    other.box.v.arrows = false;
    await run(b, server, other.prefs);
    await run(a, server, mine.prefs);
    expect(mine.box.v).toEqual({ arrows: false, lines: 5, token: 'secret' });
  });

  it('defaults in the account do not undo a choice made here', async () => {
    const server = new FakeServer();
    await run(device(), server, pref({}).prefs);
    const mine = pref({ lines: 1 });
    await run(device(), server, mine.prefs);
    expect(mine.box.v.lines).toBe(1);
    expect(await decode(server.live(1, 'pref')[0].data!)).toEqual({ arrows: true, lines: 1 });
  });

  it('two versions of the app with different fields do not send them back and forth', async () => {
    const server = new FakeServer();
    const [a, b] = [device(), device()];
    const newer = pref({ extra: 2, lines: 4 }, { arrows: true, lines: 3, extra: 1 });
    const older = pref({});
    await run(a, server, newer.prefs);
    await run(b, server, older.prefs);
    expect(older.box.v.lines).toBe(4);
    older.box.v.lines = 2;
    await run(b, server, older.prefs);
    await run(a, server, newer.prefs);
    expect(newer.box.v).toMatchObject({ lines: 2, extra: 2 });
    for (const [db, p] of [
      [a, newer],
      [b, older],
      [a, newer],
    ] as const)
      expect(await run(db, server, p.prefs)).toMatchObject({ pushed: 0 });
  });
});

describe('choosing what syncs', () => {
  it('leaves a kind alone, and merges it when it is turned on again', async () => {
    const server = new FakeServer();
    const [a, b] = [device(), device()];
    const off = new Set(['review', 'setting:puzzleRating']);
    const run = (scoped = true) =>
      runSync({ db: b, api: server.api(1), userId: 1, scope: scoped ? { off } : undefined });
    await addGames(a, [game('g1'), game('g2')]);
    await a.reviews.put(review('g1', '2026-02-01T00:00:00Z'));
    await sync(a, server);
    await run(false);
    expect(await b.reviews.count()).toBe(1);

    await b.reviews.clear(); // to save space: the account must keep them
    await b.reviews.put(review('g2', '2026-02-01T00:00:00Z'));
    await b.settings.put({ key: 'puzzleRating', value: { rating: 1600, rd: 80, vol: 0.06, games: 9 } });
    expect(await run()).toMatchObject({ pushed: 0 });
    expect(await countUnsynced(b, { off })).toBe(0);
    expect(server.live(1, 'review').map((i) => i.key)).toEqual(['g1']);
    expect(server.live(1, 'setting')).toHaveLength(0);

    await run(false);
    expect((await b.reviews.toCollection().primaryKeys()).sort()).toEqual(['g1', 'g2']);
    expect(server.live(1, 'review')).toHaveLength(2);
    expect(server.live(1, 'setting')).toHaveLength(1);
  });
});

it('a removed username does not come back when two devices sync at the same moment', async () => {
  const server = new FakeServer();
  const a = device();
  const name = (n: string) => ({ platform: 'chesscom' as const, name: n });
  await a.settings.put({ key: 'usernames', value: [name('one'), name('two')] });
  await sync(a, server);
  await a.syncState.update('account', { cursor: 0 }); // the server sends the list again
  await a.settings.put({ key: 'usernames', value: [name('one')] });
  await sync(a, server);
  expect(await a.settings.get('usernames')).toMatchObject({ value: [name('one')] });
  expect(await decode(server.live(1, 'setting')[0].data!)).toEqual([name('one')]);
});
