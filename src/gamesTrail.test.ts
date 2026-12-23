import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { db, type Game } from './db/schema';
import { putGames, putReviews } from './db/gameFacts';
import { leaveGames } from './gamesFilter';
import { nextToReview, stepsAround } from './gamesTrail';
import type { StoredReview } from './review/types';

const game = (n: number, myResult: Game['myResult'] = 'loss') =>
  ({
    id: `g${n}`,
    platform: 'chesscom',
    playedAt: `2026-01-0${n}T10:00:00.000Z`,
    timeControl: '600',
    timeClass: 'rapid',
    white: 'me',
    black: 'you',
    result: '0-1',
    termination: 'resignation',
    moves: Array<string>(20).fill('x'),
    pgn: '',
    opening: { eco: '', name: '', family: '', plies: 0 },
    myColor: 'white',
    myResult,
  }) as Game;

describe('going from one review to the next', () => {
  it('follows the list the user came from, also once a game has left it', async () => {
    await putGames(db, [game(1), game(2), game(3, 'win'), game(4)]);
    expect(await stepsAround('g2')).toBeNull(); // no list opened yet
    leaveGames('?review=todo');
    expect(await stepsAround('g4')).toEqual({ at: 1, of: 3, prev: undefined, next: 'g2' });
    expect(await nextToReview('g4')).toBe('g2');
    await putReviews(db, [{ gameId: 'g4', createdAt: '2026-01-05', version: 2, plies: [] } as unknown as StoredReview]);
    expect(await nextToReview('g1')).toBe('g2');
    expect(await stepsAround('g2')).toEqual({ at: 2, of: 3, prev: 'g4', next: 'g1' });
    expect(await stepsAround('g3')).toBeNull(); // not in that list
    leaveGames('?result=win');
    expect(await stepsAround('g3')).toBeNull(); // the only one
    leaveGames('');
    expect(await stepsAround('g3')).toMatchObject({ at: 2, of: 4 });
  });
});
