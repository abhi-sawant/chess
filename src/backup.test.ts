import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildBackup, describeRestore, inspectBackup, restoreBackup } from './backup';
import { addGames, clearGames, clearReviews, putReviews } from './db/gameFacts';
import { db, type Annotation, type Game } from './db/schema';
import type { PuzzleAttempt, PuzzleRun, PuzzleSet } from './puzzles/types';
import type { SyncApi, WireItem } from './sync/api';
import { resetSyncState, runSync } from './sync/engine';
import type { StoredReview } from './review/types';
import { schedule } from './openings/drill';

const game = (i: number): Game => ({
  id: `g${String(i).padStart(3, '0')}`,
  platform: 'lichess',
  playedAt: `2026-01-01T10:${String(i % 60).padStart(2, '0')}:00.000Z`,
  timeControl: '600',
  timeClass: 'rapid',
  white: 'me',
  black: `opp${i}`,
  result: '1-0',
  termination: 'checkmate',
  moves: ['e4', 'e5'],
  pgn: '1. e4 e5 1-0',
  opening: { eco: 'C20', name: 'KP', family: 'KP', plies: 2 },
  myColor: 'white',
  myResult: 'win',
});

describe('streaming backup', () => {
  beforeEach(async () => {
    await clearGames(db);
    await clearReviews(db);
    await db.annotations.clear();
    await db.openingDrills.clear();
  });

  it('round-trips practised opening lines', async () => {
    const line = {
      slug: 'italian-game',
      name: 'Italian Game',
      sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'],
      side: 'white' as const,
    };
    const drill = schedule(undefined, line, 0, new Date('2026-12-01T10:00:00Z'));
    await db.openingDrills.put(drill);
    const blob = await buildBackup();
    await db.openingDrills.clear();
    await restoreBackup(new File([blob], 'b.jsonl'));
    expect(await db.openingDrills.get(drill.id)).toEqual(drill);
  });

  it('round-trips stars and lessons, and keeps both when they were made on two devices', async () => {
    const mark = { gameId: 'g1', star: true, note: '', updatedAt: '2026-12-01T10:00:00.000Z' };
    await db.gameMarks.bulkPut([mark, { ...mark, gameId: 'g2' }]);
    const file = new File([await buildBackup()], 'b.jsonl');
    await db.gameMarks.delete('g1');
    await db.gameMarks.put({ ...mark, gameId: 'g2', star: false, note: 'Castle first', updatedAt: '2026-12-02' });
    expect((await restoreBackup(file)).added.mark).toBe(1);
    expect(await db.gameMarks.get('g1')).toEqual(mark);
    expect((await db.gameMarks.get('g2'))?.note).toBe('Castle first');
    await db.gameMarks.clear();
  });

  it('round-trips the puzzles on repeat, and keeps the later review', async () => {
    const card = {
      id: '00008',
      rating: 1500,
      reps: 1,
      interval: 3,
      ease: 2.5,
      lapses: 0,
      due: '2026-12-04T00:00:00.000Z',
      lastAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    };
    await db.puzzleCards.bulkPut([card, { ...card, id: '00009' }]);
    const file = new File([await buildBackup()], 'b.jsonl');
    await db.puzzleCards.delete('00008');
    const later = { ...card, id: '00009', interval: 8, updatedAt: '2026-12-04T10:00:00.000Z' };
    await db.puzzleCards.put(later);
    expect((await restoreBackup(file)).added.card).toBe(1);
    expect(await db.puzzleCards.toArray()).toEqual([card, later]);
    await db.puzzleCards.clear();
  });

  it('round-trips the repertoire and the saved analyses, and keeps the later change', async () => {
    const move = { id: 'white|x', side: 'white' as const, epd: 'x', san: 'e4', path: [], updatedAt: '2026-12-01' };
    const saved = {
      id: 'a1',
      name: 'Mine',
      tree: { nodes: { m0: {} }, seq: 1 } as never,
      nodeId: 'm0',
      shapes: {},
      createdAt: '2026-12-01',
      updatedAt: '2026-12-01',
    };
    await db.repertoire.bulkPut([move, { ...move, id: 'black|x', side: 'black' }]);
    await db.analyses.put(saved);
    const file = new File([await buildBackup()], 'b.jsonl');
    await db.repertoire.delete('black|x');
    await db.repertoire.put({ ...move, san: 'd4', updatedAt: '2026-12-02' });
    await db.analyses.clear();
    expect((await restoreBackup(file)).added).toMatchObject({ repertoire: 1, analysis: 1 });
    expect((await db.repertoire.get('white|x'))?.san).toBe('d4');
    expect(await db.analyses.toArray()).toEqual([saved]);
    await db.repertoire.clear();
    await db.analyses.clear();
  });

  it('round-trips puzzle sets', async () => {
    const set = {
      id: 's1',
      angle: 'mix',
      target: 1500,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:05:00.000Z',
      puzzles: [{ id: '00008', fen: '', moves: ['e2e4'] }],
      cycles: [{ at: '2026-12-01T10:00:00.000Z', results: [{ ok: true, ms: 5000 }] }],
    } as unknown as PuzzleSet;
    await db.puzzleSets.put(set);
    const file = new File([await buildBackup()], 'b.jsonl');
    await db.puzzleSets.clear();
    expect((await restoreBackup(file)).added.set).toBe(1);
    expect(await db.puzzleSets.toArray()).toEqual([set]);
    await db.puzzleSets.clear();
  });

  it('restores practised lines saved before each side had its own card', async () => {
    const line = {
      slug: 'italian-game',
      name: 'Italian Game',
      sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'],
      side: 'black' as const,
    };
    const drill = schedule(undefined, line, 0, new Date('2026-12-01T10:00:00Z'));
    const file = [
      { format: 'chess-stats-backup', version: 4, usernames: [] },
      { t: 'drill', v: { ...drill, id: 'italian-game|e4 e5 Nf3 Nc6 Bc4' } },
    ];
    const restore = () => restoreBackup(new File([file.map((x) => JSON.stringify(x)).join('\n')], 'b.jsonl'));
    await restore();
    await restore();
    expect(await db.openingDrills.toArray()).toEqual([drill]);
  });

  it('round-trips games, reviews and annotations across page boundaries', async () => {
    const games = Array.from({ length: 1203 }, (_, i) => game(i));
    await addGames(db, games);
    await putReviews(db, [
      { gameId: 'g001', version: 2, plies: [], accuracy: { white: 90, black: 80 } } as unknown as StoredReview,
    ]);
    await db.annotations.put({ gameId: 'g002', tree: {} as never, shapes: {}, updatedAt: 'x' });
    const blob = await buildBackup();
    await clearGames(db);
    await clearReviews(db);
    await db.annotations.clear();

    const r = await restoreBackup(new File([blob], 'b.jsonl'));
    expect(r).toMatchObject({ added: { game: 1203, review: 1, annotation: 1 }, damaged: 0, missing: 0 });
    expect(await db.games.count()).toBe(1203);
    expect(await db.gameFacts.count()).toBe(1203);
    expect((await db.reviews.get('g001'))?.accuracy).toEqual({ white: 90, black: 80 });
    expect((await db.gameFacts.get('g001'))?.reviewed).toBe(1);
    expect(await db.annotations.count()).toBe(1);
  });

  it('still restores the old single-object format', async () => {
    const old = { version: 2, usernames: [], games: [game(1), game(2)], puzzleAttempts: [], puzzleRuns: [] };
    const r = await restoreBackup(new File([JSON.stringify(old)], 'old.json'));
    expect(r.added.game).toBe(2);
    expect(await db.games.count()).toBe(2);
  });

  it('rejects other files', async () => {
    await expect(restoreBackup(new File(['{"hello":1}'], 'x.json'))).rejects.toThrow('Not a Chess Stats backup');
  });
});

const asFile = (lines: unknown[]) =>
  new File([lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n'], 'b.jsonl');
const header = (version: number, over = {}) => ({
  format: 'chess-stats-backup',
  version,
  exportedAt: '2026-06-01T00:00:00.000Z',
  usernames: [],
  ...over,
});
const run = (at: string, over: Partial<PuzzleRun> = {}) =>
  ({ mode: 'storm', at, score: 5, puzzles: [], ...over }) as unknown as PuzzleRun;
const attempt = (at: string, over: Partial<PuzzleAttempt> = {}) =>
  ({ puzzleId: 'p1', at, mode: 'rated', solved: true, themes: [], ...over }) as unknown as PuzzleAttempt;
const note = (gameId: string, updatedAt: string) =>
  ({ gameId, tree: { from: updatedAt }, shapes: {}, updatedAt }) as unknown as Annotation;
const review = (gameId: string, createdAt: string, version = 2) =>
  ({ gameId, version, createdAt, plies: [] }) as unknown as StoredReview;
const rating = (games: number) => ({ rating: 1500 + games, rd: 80, vol: 0.06, games });

/** A cloud copy with the server's rules (backend/src/Sync.php), for one account. */
function cloud() {
  let seq = 0;
  const items = new Map<string, WireItem & { seq: number }>();
  const api: SyncApi = {
    pull: async (since) => {
      const rows = [...items.values()].filter((i) => i.seq > since).sort((a, b) => a.seq - b.seq);
      return { items: rows, cursor: seq, more: false, epoch: 1, head: seq, reset: false };
    },
    push: async (_epoch, batch) => {
      for (const i of batch) items.set(`${i.kind}:${i.key}`, { ...i, data: i.deleted ? null : i.data, seq: ++seq });
      return { cursor: seq, epoch: 1 };
    },
  };
  return { api, items, deleted: () => [...items.values()].filter((i) => i.deleted).map((i) => `${i.kind}:${i.key}`) };
}

describe('restoring over newer data', () => {
  const OLD = '2026-05-01T00:00:00.000Z';
  const NEW = '2026-07-01T00:00:00.000Z';

  beforeEach(async () => {
    await clearGames(db);
    await clearReviews(db);
    await db.annotations.clear();
    await db.openingDrills.clear();
    await db.puzzleAttempts.clear();
    await db.puzzleRuns.clear();
    await db.settings.clear();
    await resetSyncState(db);
  });

  /** an old state, its backup, and then newer work on top of it */
  async function oldBackupThenNewWork() {
    await addGames(db, [game(1), game(2)]);
    await putReviews(db, [review('g001', OLD), review('g002', OLD)]);
    await db.annotations.bulkPut([note('g001', OLD), note('g002', OLD)]);
    const oldRun = await db.puzzleRuns.add(run(OLD));
    await db.puzzleAttempts.bulkAdd([attempt(OLD, { runId: oldRun }), attempt(OLD, { puzzleId: 'p2', vote: 1 })]);
    await db.settings.put({ key: 'puzzleRating', value: rating(2) });
    await db.settings.put({ key: 'usernames', value: [{ platform: 'lichess', name: 'old' }] });
    const file = new File([await buildBackup()], 'b.jsonl');

    await addGames(db, [game(3)]);
    await putReviews(db, [review('g001', NEW), review('g003', NEW)]);
    await db.annotations.bulkPut([note('g001', NEW), note('g003', NEW)]);
    await db.puzzleAttempts.where('puzzleId').equals('p2').modify({ vote: -1 });
    const newRun = await db.puzzleRuns.add(run(NEW));
    await db.puzzleAttempts.add(attempt(NEW, { runId: newRun }));
    await db.settings.put({ key: 'puzzleRating', value: rating(3) });
    await db.settings.put({ key: 'usernames', value: [{ platform: 'lichess', name: 'me' }] });
    return file;
  }
  const state = async () => ({
    games: await db.games.toCollection().primaryKeys(),
    reviews: (await db.reviews.toArray()).map((r) => [r.gameId, r.createdAt]),
    notes: (await db.annotations.toArray()).map((a) => [a.gameId, a.updatedAt]),
    runs: await db.puzzleRuns.toArray(),
    attempts: await db.puzzleAttempts.toArray(),
    rating: await db.settings.get('puzzleRating'),
  });

  it('keeps every newer record, here and in the cloud copy after the next sync', async () => {
    const file = await oldBackupThenNewWork();
    const c = cloud();
    await runSync({ db, api: c.api, userId: 1 });
    const before = await state();

    const r = await restoreBackup(file);
    expect(await state()).toEqual(before);
    expect(r).toMatchObject({ updated: 0, kept: 9, damaged: 0, missing: 0 });

    await runSync({ db, api: c.api, userId: 1 });
    expect(c.deleted()).toEqual([]);
    expect(await state()).toEqual(before);
    expect(c.items.get(`annotation:g001`)?.stamp).toBe(NEW);
    expect(c.items.get(`review:g001`)?.stamp).toBe(NEW);
  });

  it('brings back what is missing, with attempts pointing at their run', async () => {
    const file = await oldBackupThenNewWork();
    await db.annotations.delete('g002');
    await db.puzzleAttempts.clear();
    await db.puzzleRuns.clear();
    const mine = await db.puzzleRuns.add(run(NEW)); // takes a fresh id
    await db.puzzleAttempts.add(attempt(NEW, { runId: mine }));

    const r = await restoreBackup(file);
    expect(r.added).toMatchObject({ game: 0, annotation: 1, run: 1, attempt: 2 });
    const runs = await db.puzzleRuns.toArray();
    const runAt = (at: string) => runs.find((x) => x.at === at)!.id;
    const linked = (await db.puzzleAttempts.toArray()).filter((a) => a.puzzleId === 'p1');
    expect(linked.map((a) => [a.at, a.runId]).sort()).toEqual([
      [OLD, runAt(OLD)],
      [NEW, runAt(NEW)],
    ]);
  });

  it('takes the copy in the file when that one is newer', async () => {
    await addGames(db, [game(1)]);
    await putReviews(db, [review('g001', OLD)]);
    await db.annotations.put(note('g001', OLD));
    await db.puzzleAttempts.add(attempt(OLD));
    await db.settings.put({ key: 'puzzleRating', value: rating(1) });
    const r = await restoreBackup(
      asFile([
        header(4, { puzzleRating: rating(9) }),
        { t: 'review', v: review('g001', NEW) },
        { t: 'annotation', v: note('g001', NEW) },
        { t: 'attempt', v: attempt(OLD, { vote: 1 }) },
      ]),
    );
    expect(r.updated).toBe(3);
    const now = await state();
    expect([now.reviews, now.notes]).toEqual([[['g001', NEW]], [['g001', NEW]]]);
    expect(now.attempts).toMatchObject([{ vote: 1 }]);
    expect(now.rating).toMatchObject({ value: rating(9) });
  });

  it('merges the usernames and matches every game to them, also the ones already here', async () => {
    const plain = (i: number, white: string): Game => ({ ...game(i), white, myColor: undefined, myResult: undefined });
    await addGames(db, [plain(1, 'Second')]);
    await db.settings.put({ key: 'usernames', value: [{ platform: 'lichess', name: 'first' }] });
    const usernames = [
      { platform: 'lichess', name: 'FIRST' },
      { platform: 'lichess', name: 'second' },
    ];
    await restoreBackup(asFile([header(3, { usernames }), { t: 'game', v: plain(2, 'first') }]));
    expect((await db.settings.get('usernames'))?.value).toEqual([
      { platform: 'lichess', name: 'first' },
      { platform: 'lichess', name: 'second' },
    ]);
    expect((await db.gameFacts.toArray()).map((f) => f.myColor)).toEqual(['white', 'white']);
  });

  it('restores every older version, puzzle progress included', async () => {
    const puzzles = { puzzleAttempts: [attempt(OLD, { id: 7, runId: 4 })], puzzleRuns: [run(OLD, { id: 4 })] };
    await db.puzzleRuns.add(run(NEW));
    for (const file of [
      asFile([{ version: 1, usernames: [], games: [game(1)] }]),
      asFile([{ version: 2, games: [game(2)], puzzleRating: rating(4), ...puzzles }]),
      asFile([header(3), { t: 'game', v: game(3) }]),
      asFile([header(4), { t: 'game', v: game(4) }]),
    ]) {
      expect((await inspectBackup(file)).counts.game).toBe(1);
      expect((await restoreBackup(file)).added.game).toBe(1);
    }
    expect(await db.games.count()).toBe(4);
    expect(await db.puzzleRuns.count()).toBe(2);
    const old = (await db.puzzleRuns.toArray()).find((r) => r.at === OLD)!;
    expect(await db.puzzleAttempts.toArray()).toMatchObject([{ at: OLD, runId: old.id }]);
    expect((await db.settings.get('puzzleRating'))?.value).toEqual(rating(4));
  });
});

describe('damaged backups', () => {
  beforeEach(async () => {
    await clearGames(db);
    await db.puzzleAttempts.clear();
    await db.puzzleRuns.clear();
    await clearReviews(db);
  });

  it('shows the date and the counts before anything is stored', async () => {
    await addGames(db, [game(1), game(2)]);
    const file = await buildBackup();
    await clearGames(db);
    const info = await inspectBackup(file);
    expect(info.counts).toMatchObject({ game: 2, review: 0 });
    expect(info.missing).toBe(0);
    expect(Date.parse(info.exportedAt!)).toBeGreaterThan(0);
    expect(await db.games.count()).toBe(0);
  });

  it('says what is missing from a file that was cut off between two lines', async () => {
    await addGames(db, [game(1), game(2), game(3)]);
    const text = await (await buildBackup()).text();
    await clearGames(db);
    const cut = new File([text.split('\n').slice(0, 2).join('\n') + '\n'], 'cut.jsonl');
    expect((await inspectBackup(cut)).missing).toBe(2);
    const r = await restoreBackup(cut);
    expect(r).toMatchObject({ added: { game: 1 }, damaged: 0, missing: 2 });
    expect(describeRestore(r)).toBe('Restored 1 game. The file is incomplete: 2 records are missing from it.');
  });

  it('skips lines it cannot read and restores the rest', async () => {
    const r = await restoreBackup(
      asFile([
        header(5),
        { t: 'game', v: game(1) },
        '{"t":"game","v":{"id":"g0',
        { t: 'game', v: { id: 'x' } },
        { t: 'game', v: game(2) },
      ]),
    );
    expect(r).toMatchObject({ added: { game: 2 }, damaged: 2 });
    expect(await db.games.count()).toBe(2);
    expect(describeRestore(r)).toContain('2 damaged lines were skipped.');
  });

  it('refuses a file from a newer version and one that is not a backup, without storing anything', async () => {
    await expect(restoreBackup(asFile([header(99), { t: 'game', v: game(1) }]))).rejects.toThrow('newer version');
    await expect(restoreBackup(asFile(['{"version":2,"games":[']))).rejects.toThrow('Nothing was restored');
    expect(await db.games.count()).toBe(0);
  });
});
