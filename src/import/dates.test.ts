import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { addGames, toFact } from '../db/gameFacts';
import { ChessDB, type Game } from '../db/schema';
import { closestDate, isRealDate } from './dates';
import { normalizeGame } from './normalizeGame';

const pgn = (date: string, time = '10:00:00') =>
  `[White "me"]\n[Black "you"]\n[Result "1-0"]\n[UTCDate "${date}"]\n[UTCTime "${time}"]\n\n1. e4 e5 1-0`;

describe('impossible dates', () => {
  it('tells real dates from impossible ones', () => {
    expect(['2026-01-31T10:00:00Z', '2026-01-31T10:00:00.000Z', '2024-02-29'].every(isRealDate)).toBe(true);
    const bad = ['2026-31-12T10:00:00Z', '2026-02-30T10:00:00Z', '2026-01-01T25:00:00Z', '', undefined];
    expect(bad.some(isRealDate)).toBe(false);
  });

  it('finds the closest real date', () => {
    expect(closestDate('2026-31-12T10:00:00Z')).toBe('2026-12-31T00:00:00Z');
    expect(closestDate('2026-02-30T10:00:00Z')).toBe('2026-02-01T00:00:00Z');
    expect(closestDate('2026-01-05T25:61:00Z')).toBe('2026-01-05T00:00:00Z');
    expect(closestDate('2026-99-99T10:00:00Z')).toBe('2026-01-01T00:00:00Z');
    expect(closestDate('soon')).toBeUndefined();
  });

  it('are never stored on import, and leave the id of a good date alone', () => {
    expect(normalizeGame(pgn('2026.31.12')).playedAt).toBe('2026-12-31T00:00:00Z');
    expect(normalizeGame(pgn('2026.12.31')).playedAt).toBe('2026-12-31T10:00:00Z');
    // two games of the same players and moves on different bad dates stay two games
    expect(normalizeGame(pgn('2026.31.12')).id).not.toBe(normalizeGame(pgn('2026.30.12')).id);
  });

  const stored = (id: string, playedAt: string): Game => ({ ...normalizeGame(pgn('2026.01.01')), id, playedAt });

  it('are repaired in games that arrive from a backup or a sync', async () => {
    const db = new ChessDB('dates-write');
    await addGames(db, [stored('a', '2026-31-12T10:00:00Z')]);
    expect((await db.games.get('a'))?.playedAt).toBe('2026-12-31T00:00:00Z');
    expect((await db.gameFacts.get('a'))?.playedAt).toBe('2026-12-31T00:00:00Z');
    db.close();
  });

  it('are repaired in a library stored by an older version, keeping everything else', async () => {
    const name = 'dates-upgrade';
    const old = new Dexie(name);
    old.version(16).stores({
      games: 'id',
      gameFacts:
        'id, playedAt, [platform+playedAt], [timeClass+playedAt], [myResult+playedAt], [timeClass+myResult+playedAt], [reviewed+playedAt], [reviewed+myResult+playedAt], [myResult+opening.family]',
      imports: '++id, at',
      settings: 'key',
      reviews: 'gameId, createdAt, version, scored',
      reviewFacts: 'gameId, createdAt, v',
      annotations: 'gameId, updatedAt',
      openingDrills: 'id, due, slug, updatedAt',
      puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId',
      puzzleRuns: '++id, mode, at',
      chesscomMonths: 'id, username',
      chesscomStats: 'username',
      syncMeta: 'id',
      lichessSync: 'username',
    });
    const games = [stored('a', '2026-31-12T10:00:00Z'), stored('b', '2026-03-04T10:00:00Z')];
    await old.table('games').bulkPut(games);
    await old.table('gameFacts').bulkPut(games.map((g) => toFact(g, 1)));
    old.close();

    const db = new ChessDB(name);
    expect((await db.games.get('a'))?.playedAt).toBe('2026-12-31T00:00:00Z');
    expect(await db.gameFacts.get('a')).toMatchObject({ playedAt: '2026-12-31T00:00:00Z', reviewed: 1 });
    expect(await db.games.get('b')).toEqual(games[1]);
    db.close();
  });
});
