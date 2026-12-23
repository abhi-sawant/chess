import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { REVIEW_VERSION, SCORES_VERSION, type StoredReview } from '../review/types';
import { addGames, putReviews } from './gameFacts';
import { checkLibrary, sameValue } from './libraryCheck';
import { ChessDB, type Game } from './schema';

const game = (id: string): Game => ({
  id,
  platform: 'lichess',
  playedAt: '2026-01-02T10:00:00.000Z',
  timeControl: '600',
  timeClass: 'rapid',
  white: 'me',
  black: 'opp',
  result: '1-0',
  termination: 'checkmate',
  moves: ['e4', 'e5'],
  pgn: '1. e4 e5 1-0',
  opening: { eco: 'C20', name: "King's Pawn Game", family: "King's Pawn Game", plies: 2 },
  myColor: 'white',
  myResult: 'win',
  opponent: 'opp',
});
const review = (gameId: string): StoredReview => ({
  gameId,
  engine: 'lite',
  depth: 16,
  multipv: 3,
  version: REVIEW_VERSION,
  createdAt: '2026-01-03T10:00:00.000Z',
  plies: [],
});

it('finds nothing in a library that is right, and repairs one that is not', async () => {
  const db = new ChessDB('library-check');
  await db.settings.put({ key: 'usernames', value: [{ platform: 'lichess', name: 'me' }] });
  await addGames(db, ['a', 'b', 'c', 'd', 'e'].map(game));
  await putReviews(db, [review('a'), review('elsewhere')]);
  await checkLibrary(db); // scores the reviews
  const clean = { games: 5, reviews: 2, fixedGames: 0, fixedReviews: 0, withoutGame: 1 };
  expect(await checkLibrary(db)).toEqual(clean);

  await db.gameFacts.update('a', { reviewed: 0 });
  await db.gameFacts.delete('b');
  await db.gameFacts.put({ ...(await db.gameFacts.get('c'))!, id: 'gone' });
  await db.gameFacts.update('c', { myResult: 'loss' });
  await db.games.update('d', { myColor: undefined, myResult: undefined, opponent: undefined });
  await db.reviews.update('a', { scored: SCORES_VERSION - 1 });
  await db.reviewFacts.put({ ...(await db.reviewFacts.get('a'))!, gameId: 'gone' });

  const steps: number[] = [];
  expect(await checkLibrary(db, (n) => steps.push(n))).toEqual({ ...clean, fixedGames: 5, fixedReviews: 2 });
  expect(steps).toEqual([5]);
  expect((await db.gameFacts.toArray()).map((f) => [f.id, f.reviewed, f.myResult])).toEqual([
    ['a', 1, 'win'],
    ['b', 0, 'win'],
    ['c', 0, 'win'],
    ['d', 0, 'win'],
    ['e', 0, 'win'],
  ]);
  expect((await db.games.get('d'))?.opponent).toBe('opp');
  expect(await checkLibrary(db)).toEqual(clean);

  // written by a newer version of the app, in another tab
  await db.settings.put({ key: 'factsVersion', value: 9999 });
  await expect(checkLibrary(db)).rejects.toThrow('Reload');
  db.close();
  await db.delete();
});

it('sameValue takes a missing field for undefined', () => {
  expect(sameValue({ a: 1, b: undefined, c: [1, { d: 2 }] }, { c: [1, { d: 2 }], a: 1 })).toBe(true);
  expect(sameValue({ a: 1 }, { a: 2 })).toBe(false);
  expect(sameValue({ a: null }, { a: {} })).toBe(false);
  expect(sameValue(undefined, {})).toBe(false);
});
