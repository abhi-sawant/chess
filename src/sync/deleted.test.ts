import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { addGames, deleteReviews, putReviews } from '../db/gameFacts';
import { ChessDB, type Game } from '../db/schema';
import type { StoredReview } from '../review/types';
import type { DeletedItem } from './api';
import { groupDeleted, loadDeleted, restoreDeleted } from './deleted';
import { inAccount, runSync } from './engine';
import { FakeServer } from './fakeServer';

const at = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();

it('groups by local day, latest first, and leaves out games that are not here', () => {
  const items: DeletedItem[] = [
    { kind: 'review', key: 'a', deletedAt: at(20, 1) },
    { kind: 'review', key: 'b', deletedAt: at(22, 9) },
    { kind: 'annotation', key: 'a', deletedAt: at(20, 23) },
    { kind: 'review', key: 'gone', deletedAt: at(22, 9) },
  ];
  const r = groupDeleted(items, new Set(['a', 'b']));
  expect(r.elsewhere).toBe(1);
  expect(r.groups.map((g) => [g.day, g.kinds, g.items.map((i) => i.key)])).toEqual([
    ['2026-12-22', { review: 1 }, ['b']],
    ['2026-12-20', { review: 1, annotation: 1 }, ['a', 'a']],
  ]);
});

it('loads every page and restores in batches', async () => {
  const db = new ChessDB('deleted-pages');
  const pages: DeletedItem[][] = [
    [{ kind: 'review', key: 'x', deletedAt: at(20, 1) }],
    [{ kind: 'annotation', key: 'x', deletedAt: at(20, 1) }],
  ];
  const asked: number[] = [];
  const deleted = async (_t: string, after: number) => {
    asked.push(after);
    return { items: pages[after], cursor: after + 1, more: after === 0 };
  };
  expect(await loadDeleted({ deleted }, 't', db, new Set(['annotation']))).toEqual({ groups: [], elsewhere: 1 });
  expect(asked).toEqual([0, 1]);
  const sizes: number[] = [];
  const restore = async (_t: string, items: unknown[]) => ({ restored: sizes.push(items.length) && items.length });
  const many = Array.from({ length: 2300 }, (_, i) => ({ kind: 'review' as const, key: `${i}` }));
  expect(await restoreDeleted({ restore }, 't', many)).toBe(2300);
  expect(sizes).toEqual([1000, 1000, 300]);
  await db.delete();
});

it('a restored review comes back on every device', async () => {
  const server = new FakeServer();
  const [a, b] = [new ChessDB('deleted-a'), new ChessDB('deleted-b')];
  const sync = (db: ChessDB) => runSync({ db, api: server.api(1), userId: 1 });
  const game = {
    id: 'g',
    platform: 'chesscom',
    playedAt: '2026-01-01T10:00:00Z',
    timeClass: 'rapid',
    white: 'me',
    black: 'opp',
    result: '1-0',
    moves: ['e4'],
    pgn: '1. e4 1-0',
  } as Game;
  const review: StoredReview = {
    gameId: 'g',
    engine: 'lite',
    depth: 16,
    multipv: 3,
    version: 2,
    createdAt: '2026-01-02T00:00:00.000Z',
    plies: [],
  };
  await addGames(a, [game]);
  await putReviews(a, [review]);
  for (const db of [a, b, a]) await sync(db);
  // the prompt before a delete promises a way back only for what the account has
  expect(await inAccount(a, 1, 'review')).toBe(true);
  expect(await inAccount(a, 2, 'review')).toBe(false);
  expect(await inAccount(a, 1, 'review', { off: new Set(['review']) })).toBe(false);
  await a.reviews.update('g', { createdAt: '2026-01-03T00:00:00.000Z' });
  expect(await inAccount(a, 1, 'review')).toBe(false);
  await putReviews(a, [review]);
  await deleteReviews(a, ['g']);
  for (const db of [a, b]) await sync(db);
  expect([await a.reviews.count(), await b.reviews.count()]).toEqual([0, 0]);

  expect(server.restore(1, [{ kind: 'review', key: 'g' }])).toBe(1);
  for (const db of [a, b, a, b]) await sync(db);
  for (const db of [a, b]) {
    expect(await db.reviews.toArray()).toEqual([review]);
    expect((await db.gameFacts.get('g'))?.reviewed).toBe(1);
  }
  expect(server.live(1, 'review')).toHaveLength(1);
  for (const db of [a, b]) await db.delete();
});
