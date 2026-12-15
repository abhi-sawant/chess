import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { addGames, clearGames } from '../db/gameFacts';
import { db, type Game } from '../db/schema';
import { rederiveGames } from './rederive';

const g = (i: number, white: string): Game => ({
  id: `g${i}`,
  platform: 'chesscom',
  playedAt: `2026-01-${String(i + 1).padStart(2, '0')}T10:00:00.000Z`,
  timeControl: '600',
  timeClass: 'rapid',
  white,
  black: 'zed',
  whiteElo: 1500,
  blackElo: 1400,
  result: '1-0',
  termination: 'checkmate',
  moves: ['e4'],
  pgn: '',
  opening: { eco: 'C20', name: 'X', family: 'X', plies: 1 },
});

describe('rederiveGames', () => {
  beforeEach(() => clearGames(db));

  it('rewrites only the games whose my* fields change', async () => {
    await addGames(db, [g(0, 'me'), g(1, 'other'), g(2, 'me')]);
    expect(await rederiveGames(db, [{ platform: 'chesscom', name: 'Me' }])).toBe(2);
    const rows = await db.games.orderBy('id').toArray();
    expect(rows.map((r) => r.myResult)).toEqual(['win', undefined, 'win']);
    expect((await db.gameFacts.get('g0'))?.myResult).toBe('win');
    // nothing changes the second time, so nothing is written
    expect(await rederiveGames(db, [{ platform: 'chesscom', name: 'Me' }])).toBe(0);
    // dropping the name clears the two games again
    expect(await rederiveGames(db, [])).toBe(2);
  });
});
