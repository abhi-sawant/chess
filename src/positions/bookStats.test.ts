import { expect, it } from 'vitest';
import type { GameFact } from '../db/gameFacts';
import { bookStats } from './bookStats';

it('sums up who leaves the book, when and how', () => {
  const game = (id: string, myColor: 'white' | 'black', myResult: 'win' | 'loss', playedAt: string) =>
    ({ id, myColor, myResult, playedAt }) as GameFact;
  const games = [
    game('a', 'white', 'win', '2024-01-01'),
    game('b', 'white', 'loss', '2024-01-03'),
    game('c', 'white', 'win', '2024-01-02'),
    game('d', 'black', 'win', '2024-01-04'),
    game('e', 'white', 'win', '2024-01-05'),
  ];
  const s = bookStats(games, [
    { id: 'a', ply: 5, from: 1, to: 2 },
    // the same way out, a move later by another order
    { id: 'b', ply: 7, from: 1, to: 2 },
    { id: 'c', ply: 9, from: 3, to: 4 },
    // the same move, but it was the opponent's
    { id: 'd', ply: 5, from: 1, to: 2 },
    { id: 'gone', ply: 5, from: 1, to: 2 },
  ]);
  expect(s).toMatchObject({ games: 5, me: 3, opp: 1, move: 4 });
  expect(s.exits).toEqual([{ gameId: 'b', ply: 7, mine: true, games: 2, pct: 50 }]);
});
