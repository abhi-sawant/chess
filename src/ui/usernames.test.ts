import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { putGames } from '../db/gameFacts';
import { db, type Game } from '../db/schema';
import { cleanUsername, gamesPerUsername } from './usernames';

const game = (id: string, over: Partial<Game>): Game => ({
  id,
  platform: 'chesscom',
  playedAt: '2026-01-01T10:00:00Z',
  timeControl: '600',
  timeClass: 'rapid',
  white: 'Anna',
  black: 'Ben',
  result: '1-0',
  termination: 'checkmate',
  moves: ['e4'],
  pgn: '',
  opening: { eco: '', name: '', family: '', plies: 0 },
  myColor: 'white',
  myResult: 'win',
  ...over,
});

describe('usernames', () => {
  it('drops the @ of a pasted name', () => {
    expect([' @Anna ', '@ Anna', 'Anna'].map(cleanUsername)).toEqual(['Anna', 'Anna', 'Anna']);
  });

  it('counts the games of each one, whatever its capitals', async () => {
    await putGames(db, [
      game('a', {}),
      game('b', { white: 'Carl', black: 'anna', myColor: 'black', myResult: 'loss' }),
      game('c', { platform: 'lichess' }),
      game('d', { myColor: undefined, myResult: undefined }),
    ]);
    const names = [
      { platform: 'chesscom' as const, name: 'ANNA' },
      { platform: 'lichess' as const, name: 'anna' },
      { platform: 'other' as const, name: 'anna' },
    ];
    expect(await gamesPerUsername(db, names)).toEqual([2, 1, 0]);
  });
});
