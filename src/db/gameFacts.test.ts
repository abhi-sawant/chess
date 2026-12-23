import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PuzzleCard } from '../puzzles/types';
import type { StoredReview } from '../review/types';
import {
  addGames,
  canUndo,
  clearGames,
  clearReviews,
  deleteGames,
  deleteLibrary,
  deleteReviews,
  ensureFacts,
  gamesOfImport,
  putGames,
  putReviews,
  refreshFacts,
  removeGames,
  restoreGames,
  toFact,
} from './gameFacts';
import { db, type Game } from './schema';

function game(i: number, over: Partial<Game> = {}): Game {
  return {
    id: `g${i}`,
    platform: 'lichess',
    playedAt: `2026-01-${String(i + 1).padStart(2, '0')}T10:00:00.000Z`,
    timeControl: '600',
    timeClass: 'rapid',
    white: 'me',
    black: `opp${i}`,
    result: '1-0',
    termination: 'checkmate',
    moves: ['e4', 'e5'],
    pgn: '1. e4 e5 1-0',
    opening: { eco: 'C20', name: "King's Pawn Game", family: "King's Pawn Game", plies: 2 },
    myColor: 'white',
    myResult: 'win',
    myRating: 1500,
    oppRating: 1480,
    opponent: `opp${i}`,
    ...over,
  };
}

const facts = () => db.gameFacts.orderBy('id').toArray();

describe('gameFacts', () => {
  beforeEach(async () => {
    await clearGames(db);
  });

  it('keeps only the fields the stats read', () => {
    const f = toFact(game(1));
    expect(f).not.toHaveProperty('pgn');
    expect(f).not.toHaveProperty('moves');
    expect(f.opening).toEqual({ eco: 'C20', name: "King's Pawn Game", family: "King's Pawn Game" });
  });

  it('follows adds, updates, deletes and clear', async () => {
    await addGames(db, [game(1), game(2), game(3)]);
    expect((await facts()).map((f) => f.id)).toEqual(['g1', 'g2', 'g3']);

    await putGames(db, [game(2, { myResult: 'loss' })]); // e.g. usernames changed
    expect((await db.gameFacts.get('g2'))?.myResult).toBe('loss');

    await deleteGames(db, ['g1']);
    expect((await facts()).map((f) => f.id)).toEqual(['g2', 'g3']);

    await clearGames(db);
    expect(await db.gameFacts.count()).toBe(0);
    expect(await db.games.count()).toBe(0);
  });

  it('rolls both tables back together when a write fails', async () => {
    await addGames(db, [game(1)]);
    await expect(addGames(db, [game(2), game(1)])).rejects.toThrow(); // g1 already exists
    expect(await db.games.count()).toBe(1);
    expect(await db.gameFacts.count()).toBe(1);
  });

  it('rebuilds the facts when they drift from the games', async () => {
    await db.games.bulkPut([game(1), game(2)]); // a write that bypassed the helpers
    expect(await db.gameFacts.count()).toBe(0);
    await ensureFacts(db);
    expect((await facts()).map((f) => f.id)).toEqual(['g1', 'g2']);
  });
});

const review = (gameId: string) => ({ gameId, version: 2, plies: [] }) as unknown as StoredReview;
const flags = async () => (await facts()).map((f) => f.reviewed);

describe('reviewed flag on the facts', () => {
  beforeEach(async () => {
    await clearGames(db);
    await db.reviews.clear();
  });

  it('follows the review helpers', async () => {
    await addGames(db, [game(0), game(1), game(2)]);
    expect(await flags()).toEqual([0, 0, 0]);
    await putReviews(db, [review('g0'), review('g2')]);
    expect(await flags()).toEqual([1, 0, 1]);
    await deleteReviews(db, ['g0']);
    expect(await flags()).toEqual([0, 0, 1]);
    await clearReviews(db);
    expect(await flags()).toEqual([0, 0, 0]);
    expect(await db.reviews.count()).toBe(0);
  });

  it('keeps the flag when a game is rewritten, and sets it for a game added after its review', async () => {
    await addGames(db, [game(0)]);
    await putReviews(db, [review('g0'), review('g1')]); // g1 has no game yet
    await putGames(db, [game(0, { myResult: 'loss' })]);
    await addGames(db, [game(1)]);
    expect(await flags()).toEqual([1, 1]);
  });

  it('forgets the site sync history with the games, so the next sync fetches them again', async () => {
    await addGames(db, [game(0)]);
    const at = '2026-01-02T00:00:00.000Z';
    await db.chesscomMonths.put({ id: 'me/2026/01', username: 'me', month: '2026/01', fetchedAt: at, games: 1 });
    await db.lichessSync.put({ username: 'me', since: 1, fetchedAt: at, games: 1 });
    await clearGames(db);
    expect(await db.games.count()).toBe(0);
    expect(await db.gameFacts.count()).toBe(0);
    expect(await db.chesscomMonths.count()).toBe(0);
    expect(await db.lichessSync.count()).toBe(0);
  });

  it('deletes everything that belongs to the games in one go, and keeps the other settings', async () => {
    await addGames(db, [game(0)]);
    await putReviews(db, [review('g0'), review('orphan')]);
    await db.annotations.put({ gameId: 'g0', tree: {} as never, shapes: {}, updatedAt: 'x' });
    await db.gameMarks.put({ gameId: 'g0', star: true, note: '', updatedAt: 'x' });
    await db.settings.put({ key: 'bulkQueue', value: { ids: ['g0'], engine: 'lite', depth: 16, savedAt: 'x' } });
    await db.settings.put({ key: 'usernames', value: [{ platform: 'lichess', name: 'me' }] });
    await db.puzzleCards.bulkPut([{ id: 'g-g0-12' }, { id: 'abc' }] as PuzzleCard[]);
    await deleteLibrary(db);
    expect(await db.puzzleCards.toCollection().primaryKeys()).toEqual(['abc']);
    await db.puzzleCards.clear();
    const left = [db.games, db.gameFacts, db.reviews, db.reviewFacts, db.annotations, db.gameMarks, db.imports];
    expect(await Promise.all(left.map((t) => t.count()))).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(await db.settings.get('bulkQueue')).toBeUndefined();
    expect(await db.settings.get('usernames')).toBeDefined();
  });

  it('deletes games with all that belongs to them, and puts them back', async () => {
    await addGames(db, [game(0, { importId: 7 }), game(1, { importId: 7 }), game(2)]);
    await putReviews(db, [review('g0'), review('g2')]);
    await db.annotations.put({ gameId: 'g1', tree: {} as never, shapes: {}, updatedAt: 'x' });
    await db.gameMarks.put({ gameId: 'g1', star: true, note: 'Castle first', updatedAt: 'x' });
    await db.puzzleCards.bulkPut([{ id: 'g-g1-12' }, { id: 'g-g2-12' }, { id: 'abc' }] as PuzzleCard[]);
    const tables = [db.games, db.gameFacts, db.reviews, db.annotations, db.puzzleCards, db.gameMarks];
    const all = () => Promise.all(tables.map((t) => t.toArray()));
    const before = await all();
    const ids = await gamesOfImport(db, 7);
    expect(ids).toEqual(['g0', 'g1']);
    const removed = await removeGames(db, ids);
    expect(await Promise.all(tables.map((t) => t.count()))).toEqual([1, 1, 1, 0, 2, 0]);
    expect(await db.deletedGames.count()).toBe(2);
    await restoreGames(db, removed!);
    expect(await all()).toEqual(before);
    expect(await db.deletedGames.count()).toBe(0);
    expect(canUndo({ games: 6000, reviews: 0 })).toBe(false);
    await db.annotations.clear();
    await db.gameMarks.clear();
    await db.reviews.clear();
  });

  it('stores search text and move count', async () => {
    expect(toFact(game(3))).toMatchObject({ q: 'opp3 kings pawn game c20', plies: 2, reviewed: 0 });
    // a game that isn't yours is found by either player
    expect(toFact(game(3, { opponent: undefined })).q).toBe('me opp3 kings pawn game c20');
  });

  it('puts right games that an older version read wrongly, with their facts, when they are refreshed', async () => {
    await putGames(db, [game(1), game(2)]);
    await db.games.update('g1', { platform: 'other', timeControl: '40/7200:3600', timeClass: 'daily' });
    await db.settings.put({ key: 'factsVersion', value: 3 });
    await refreshFacts(db);
    expect((await db.games.get('g1'))?.timeClass).toBe('classical');
    expect((await facts()).map((f) => f.timeClass)).toEqual(['classical', 'rapid']);
  });

  it('counts as no write to the games when it repairs none', async () => {
    await putGames(db, [game(1), game(2)]);
    await db.settings.put({ key: 'factsVersion', value: 3 });
    const parts = new Set<string>();
    const seen = (p: object) => Object.keys(p).forEach((k) => parts.add(k.split('/')[3]));
    Dexie.on('storagemutated', seen);
    await refreshFacts(db);
    Dexie.on('storagemutated').unsubscribe(seen);
    expect([...parts].sort()).toEqual(['gameFacts', 'settings']);
  });

  it('refreshes from the games as they are when it writes, not as they were when it read them', async () => {
    await putGames(db, [game(1), game(2), game(3)]);
    await db.settings.put({ key: 'factsVersion', value: 3 });
    const transaction = db.transaction.bind(db) as (...args: unknown[]) => Promise<unknown>;
    const spy = vi.spyOn(db, 'transaction').mockImplementationOnce((async (...args: unknown[]) => {
      await deleteGames(db, ['g1']);
      await putGames(db, [game(2, { opponent: 'someone else' })]);
      await putReviews(db, [{ gameId: 'g3', createdAt: '2026-02-01' } as StoredReview]);
      return transaction(...args);
    }) as unknown as typeof db.transaction);
    await refreshFacts(db);
    spy.mockRestore();
    expect((await facts()).map((f) => [f.id, f.opponent, f.reviewed])).toEqual([
      ['g2', 'someone else', 0],
      ['g3', 'opp3', 1],
    ]);
    await clearReviews(db);
  });
});
