import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { clockFact, troubleAt } from './clockFacts';
import { FACTS_VERSION, putGames, refreshFacts, toFact } from './gameFacts';
import { ChessDB, type Game } from './schema';

/** A PGN body with one clock comment per ply. */
function pgn(moves: string[], clocks: number[]) {
  const fmt = (s: number) =>
    `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  return `[Event "x"]\n[TimeControl "60"]\n\n${moves.map((m, i) => `${i % 2 ? '' : `${i / 2 + 1}. `}${m} {[%clk ${fmt(clocks[i])}]}`).join(' ')}`;
}

describe('clock facts', () => {
  it('needs a base time and clock comments', () => {
    expect(clockFact({ pgn: '1. e4 e5', timeControl: '60', moves: ['e4', 'e5'] })).toBeUndefined();
    expect(
      clockFact({ pgn: pgn(['e4', 'e5'], [59, 58]), timeControl: '1/86400', moves: ['e4', 'e5'] }),
    ).toBeUndefined();
  });

  it('summarises each side: end, lowest, time trouble and checkpoints', () => {
    // 22 plies: White burns its clock, Black keeps 50 s
    const moves = Array.from({ length: 22 }, (_, i) => (i % 2 ? 'Nf6' : 'Nf3'));
    const clocks = moves.map((_, i) => (i % 2 ? 50 : Math.max(1, 58 - i * 3)));
    const f = clockFact({ pgn: pgn(moves, clocks), timeControl: '60', moves })!;
    expect(f.base).toBe(60);
    expect(troubleAt(60)).toBe(10);
    expect(f.w.end).toBe(1);
    expect(f.w.min).toBe(1);
    // White's clock after ply i+1 is 58 - 3i: first under 10 at i = 18 (ply 19)
    expect(f.w.low).toBe(19);
    expect(f.w.left).toEqual([58 - 18 * 3, null, null, null]);
    expect(f.b.low).toBeUndefined();
    expect(f.b.left[0]).toBe(50);
  });

  it('counts running out of time as time trouble, even in one long think', () => {
    const moves = ['e4', 'e5', 'Nf3'];
    const over = { pgn: pgn(moves, [58, 57, 50]), timeControl: '60', moves, result: '1-0' as const };
    const f = clockFact({ ...over, termination: 'timeout' })!;
    expect([f.w.low, f.b.low, f.b.min]).toEqual([undefined, 4, 57]);
    expect(clockFact({ ...over, termination: 'resignation' })!.b.low).toBeUndefined();
  });
});

describe('refreshing facts', () => {
  it('rewrites facts from an older version once, keeping the reviewed flag', async () => {
    const db = new ChessDB('refresh-facts-test');
    const moves = ['e4', 'e5', 'Nf3', 'Nc6'];
    const game = {
      id: 'a',
      platform: 'lichess',
      playedAt: '2026-01-01T00:00:00Z',
      timeControl: '60',
      timeClass: 'bullet',
      white: 'me',
      black: 'you',
      result: '1-0',
      termination: 'resignation',
      moves,
      pgn: pgn(moves, [59, 59, 57, 58]),
      opening: { eco: '', name: '', family: '', plies: 0 },
    } as Game;
    await db.games.put(game);
    const { clk: _clk, ...old } = toFact(game, 1);
    await db.gameFacts.put(old);
    expect(await refreshFacts(db)).toBe(1);
    const f = (await db.gameFacts.get('a'))!;
    expect(f.reviewed).toBe(1);
    expect(f.clk?.w.end).toBe(57);
    expect((await db.settings.get('factsVersion'))?.value).toBe(FACTS_VERSION);
    expect(await refreshFacts(db)).toBe(0);

    // a newer version of the app wrote the facts, then this one, still open in another tab, wrote a game
    const version = async () => (await db.settings.get('factsVersion'))?.value;
    for (const newer of [FACTS_VERSION + 1, FACTS_VERSION + 0.5]) {
      await db.settings.put({ key: 'factsVersion', value: newer });
      expect(await refreshFacts(db)).toBe(0);
      expect(await version()).toBe(newer);
      await putGames(db, [game]);
      expect(await version()).toBe(FACTS_VERSION);
    }
    db.close();
  });
});
