import 'fake-indexeddb/auto';
import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { putGames, putReviews } from '../db/gameFacts';
import { ChessDB, type Game } from '../db/schema';
import { buildReview } from './buildReview';
import { REVIEW_METHODS } from './methods';
import { fillScores, unscoredIds } from './scoresFill';
import { SCORES_VERSION, savedAccuracy, type PlyAnalysis, type StoredReview } from './types';

/** a short game with made-up evals */
function reviewed(seed: number): { moves: string[]; plies: PlyAnalysis[] } {
  const chess = new Chess();
  const moves: string[] = [];
  const plies: PlyAnalysis[] = [];
  for (let i = 0; i <= 20; i++) {
    const legal = chess.moves({ verbose: true });
    const pick = (k: number) => legal[(seed * 7 + i * 3 + k) % legal.length];
    const lines = [0, 1].map((k) => ({
      multipv: k + 1,
      depth: 8,
      cp: ((seed * 37 + i * 53 + k * 11) % 300) - 150,
      pv: [pick(k).from + pick(k).to],
    }));
    plies.push({ fen: chess.fen(), lines });
    if (i === 20) break;
    moves.push(chess.move(pick(0).san).san);
  }
  return { moves, plies };
}

const game = (id: string, moves: string[]) =>
  ({
    id,
    moves,
    opening: { eco: '', name: '', family: '', plies: 0 },
    platform: 'chesscom',
    playedAt: '2026-01-01',
    white: { name: 'a' },
    black: { name: 'b' },
  }) as unknown as Game;

describe('filling in saved scores', () => {
  it('scores older reviews by every method, once, keeping their analysis and stamp', async () => {
    const db = new ChessDB('scores-fill-test');
    const a = reviewed(1);
    const b = reviewed(2);
    await putGames(db, [game('a', a.moves), game('b', b.moves)]);
    // 'a' was saved before scores, with one accuracy; 'b' already has them
    const old: StoredReview = {
      gameId: 'a',
      engine: 'lite',
      depth: 16,
      multipv: 3,
      version: 2,
      createdAt: '2026-01-02T00:00:00Z',
      plies: a.plies,
      accuracy: { white: 1, black: 2 },
    };
    const scored: StoredReview = {
      ...old,
      gameId: 'b',
      plies: b.plies,
      accuracy: undefined,
      scores: { lichess: { white: 5, black: 6 } },
      scored: SCORES_VERSION,
    };
    await putReviews(db, [old, scored]);
    expect(await unscoredIds(db)).toEqual(['a']);

    expect(await fillScores(db)).toBe(1);
    const r = (await db.reviews.get('a'))!;
    expect(r).toMatchObject({ scored: SCORES_VERSION, createdAt: old.createdAt, plies: a.plies });
    expect(r.accuracy).toBeUndefined();
    for (const m of REVIEW_METHODS) {
      const full = buildReview(game('a', a.moves), a.plies, m);
      expect(savedAccuracy(r, m)).toEqual({ white: full.white.accuracy, black: full.black.accuracy });
    }
    // the other review is untouched, and a second pass has nothing to do
    expect((await db.reviews.get('b'))?.scores).toEqual({ lichess: { white: 5, black: 6 } });
    expect(await fillScores(db)).toBe(0);
    // nor has a tab still open after an update, once the new version scored them
    await db.reviews.toCollection().modify({ scored: SCORES_VERSION + 1 });
    expect(await fillScores(db)).toBe(0);
    db.close();
  });

  it("waits for a review's game instead of marking it done", async () => {
    const db = new ChessDB('scores-fill-nogame');
    const a = reviewed(3);
    const legacy: StoredReview = {
      gameId: 'a',
      engine: 'lite',
      depth: 16,
      multipv: 3,
      version: 2,
      createdAt: '2026-01-02T00:00:00Z',
      plies: a.plies,
      accuracy: { white: 80, black: 70 },
    };
    await putReviews(db, [legacy]);
    expect(await fillScores(db)).toBe(0);
    expect(await db.reviews.get('a')).toEqual(legacy);
    // the game arrives (a later sync page): the next pass scores it
    await putGames(db, [game('a', a.moves)]);
    expect(await fillScores(db)).toBe(1);
    expect((await db.reviews.get('a'))?.scored).toBe(SCORES_VERSION);
    db.close();
  });
});
