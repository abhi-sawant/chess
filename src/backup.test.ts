import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildBackup, restoreBackup } from './backup';
import { addGames, clearGames, clearReviews, putReviews } from './db/gameFacts';
import { db, type Game } from './db/schema';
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
    expect(r).toMatchObject({ games: 1203, reviews: 1 });
    expect(await db.games.count()).toBe(1203);
    expect(await db.gameFacts.count()).toBe(1203);
    expect((await db.reviews.get('g001'))?.accuracy).toEqual({ white: 90, black: 80 });
    expect((await db.gameFacts.get('g001'))?.reviewed).toBe(1);
    expect(await db.annotations.count()).toBe(1);
  });

  it('still restores the old single-object format', async () => {
    const old = { version: 2, usernames: [], games: [game(1), game(2)], puzzleAttempts: [], puzzleRuns: [] };
    const r = await restoreBackup(new File([JSON.stringify(old)], 'old.json'));
    expect(r.games).toBe(2);
    expect(await db.games.count()).toBe(2);
  });

  it('rejects other files', async () => {
    await expect(restoreBackup(new File(['{"hello":1}'], 'x.json'))).rejects.toThrow('Not a Chess Stats backup');
  });
});
