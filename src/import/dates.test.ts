import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { addGames, toFact } from '../db/gameFacts';
import { ChessDB, type Game } from '../db/schema';
import { closestDate, dayLabel, isRealDate, playedAtOf } from './dates';
import { fingerprint } from './fingerprint';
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

  /** A library as version 2 of the app left it, opened by this one. */
  async function upgraded(name: string, games: Game[]) {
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
    await old.table('games').bulkPut(games);
    await old.table('gameFacts').bulkPut(games.map((g) => toFact(g, 1)));
    old.close();
    return new ChessDB(name);
  }

  it('are repaired in a library stored by an older version, keeping everything else', async () => {
    const games = [stored('a', '2026-31-12T10:00:00Z'), stored('b', '2026-03-04T10:00:00Z')];
    const db = await upgraded('dates-upgrade', games);
    expect((await db.games.get('a'))?.playedAt).toBe('2026-12-31T00:00:00Z');
    expect(await db.gameFacts.get('a')).toMatchObject({ playedAt: '2026-12-31T00:00:00Z', reviewed: 1 });
    expect(await db.games.get('b')).toEqual(games[1]);
    db.close();
  });

  it('games stored at the time of their import get the date their file does give', async () => {
    const imported = (id: string, date: string): Game => ({
      ...normalizeGame(pgn(date)),
      id,
      playedAt: '2026-12-01T09:08:07.654Z',
      partialDate: undefined,
    });
    const db = await upgraded('dates-import-time', [
      imported('month', '2023.05.??'),
      imported('none', '????.??.??'),
      stored('ok', '2026-03-04T10:00:00Z'),
    ]);
    expect(await db.games.get('month')).toMatchObject({ playedAt: '2023-05-01T12:00:00Z', partialDate: 'month' });
    expect(await db.gameFacts.get('month')).toMatchObject({ playedAt: '2023-05-01T12:00:00Z', partialDate: 'month' });
    expect((await db.gameFacts.get('none'))?.partialDate).toBe('none');
    expect((await db.games.get('ok'))?.playedAt).toBe('2026-03-04T10:00:00Z');
    // the same when such a copy arrives later, from the account or a backup
    await addGames(db, [imported('late', '2022.??.??')]);
    expect(await db.games.get('late')).toMatchObject({ playedAt: '2022-01-01T12:00:00Z', partialDate: 'year' });
    db.close();
  });
});

describe('partial dates', () => {
  it('keep what is known, and never become today', () => {
    expect(playedAtOf({ UTCDate: '2023.05.26', UTCTime: '14:54:16' })).toEqual({ playedAt: '2023-05-26T14:54:16Z' });
    expect(playedAtOf({ UTCDate: '????.??.??', Date: '2023.05.26' })).toEqual({ playedAt: '2023-05-26T00:00:00Z' });
    expect(playedAtOf({ Date: '2023.05.??' })).toEqual({ playedAt: '2023-05-01T12:00:00Z', partialDate: 'month' });
    expect(playedAtOf({ Date: '1851.??.??' })).toEqual({ playedAt: '1851-01-01T12:00:00Z', partialDate: 'year' });
    for (const tags of [{}, { Date: '????.??.??' }, { Date: '0000.00.00' }, { Date: '-' }])
      expect(playedAtOf(tags)).toEqual({ playedAt: '1970-01-01T00:00:00Z', partialDate: 'none' });
  });

  it('do not change the id, so a file imported before is still recognised', () => {
    const { id } = normalizeGame(pgn('????.??.??'));
    expect(normalizeGame(pgn('????.??.??')).id).toBe(id);
    expect(id).toBe(fingerprint('me', 'you', '', ['e4', 'e5']));
  });

  it('show only the known part', () => {
    expect(dayLabel({ playedAt: '2023-05-01T12:00:00Z', partialDate: 'month' })).not.toMatch(/\b0?1\b/);
    expect(dayLabel({ playedAt: '2023-01-01T12:00:00Z', partialDate: 'year' })).toBe('2023');
    expect(dayLabel({ playedAt: '1970-01-01T00:00:00Z', partialDate: 'none' })).toBe('No date');
  });
});
