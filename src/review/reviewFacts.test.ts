import 'fake-indexeddb/auto';
import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { deleteReviews, putGames, putReviews } from '../db/gameFacts';
import { ChessDB, type Game } from '../db/schema';
import { buildReview } from './buildReview';
import { REVIEW_METHODS } from './methods';
import { buildReviewFact, evalFacts, fillReviewFacts, REVIEW_FACTS_VERSION, reviewFactsWork } from './reviewFacts';
import type { PlyAnalysis, StoredReview } from './types';

/** a short game with made-up evals */
function reviewed(seed: number, cps?: number[]): { moves: string[]; plies: PlyAnalysis[] } {
  const chess = new Chess();
  const moves: string[] = [];
  const plies: PlyAnalysis[] = [];
  for (let i = 0; i <= 40; i++) {
    const legal = chess.moves({ verbose: true });
    const pick = (k: number) => legal[(seed * 7 + i * 3 + k) % legal.length];
    const lines = [0, 1].map((k) => ({
      multipv: k + 1,
      depth: 8,
      cp: (cps?.[i] ?? ((seed * 37 + i * 53) % 300) - 150) - k * 30,
      pv: [pick(k).from + pick(k).to],
    }));
    plies.push({ fen: chess.fen(), lines });
    if (i === 40 || chess.isGameOver()) break;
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
    white: 'a',
    black: 'b',
  }) as unknown as Game;

const review = (gameId: string, plies: PlyAnalysis[], createdAt = '2026-01-02T00:00:00Z'): StoredReview => ({
  gameId,
  engine: 'lite',
  depth: 16,
  multipv: 3,
  version: 2,
  createdAt,
  plies,
});

const plyOf = (cp: number): PlyAnalysis => ({ fen: '', lines: [{ multipv: 1, depth: 8, cp, pv: [] }] });

describe('review facts', () => {
  it('agree with the full review for every method', () => {
    const r = reviewed(3);
    const g = game('a', r.moves);
    const f = buildReviewFact(g, review('a', r.plies));
    expect(f.v).toBe(REVIEW_FACTS_VERSION);
    for (const m of REVIEW_METHODS) {
      const full = buildReview(g, r.plies, m);
      for (const [c, side] of [
        ['w', full.white],
        ['b', full.black],
      ] as const) {
        const s = f.m![m][c];
        expect(s.acc).toBe(side.accuracy);
        expect(s.acpl).toBe(full.acpl[c]);
        expect(s.blunders).toBe(side.counts.blunder);
        expect(s.mistakes).toBe(side.counts.mistake);
        expect(s.inacc).toBe(side.counts.inaccuracy);
        expect(s.movesByPhase.reduce((a, b) => a + b)).toBe(full.moves.filter((x) => x.color === c).length);
        const errs = full.moves.filter((x) => x.color === c && ['mistake', 'miss', 'blunder'].includes(x.cls));
        expect(s.errByPhase.reduce((a, b) => a + b)).toBe(errs.length);
        expect(s.firstError).toBe(errs[0]?.ply);
        expect(s.phaseAcc).toEqual([
          full.phaseAccuracy.opening[c],
          full.phaseAccuracy.middlegame[c],
          full.phaseAccuracy.endgame[c],
        ]);
      }
    }
  });

  it('count the moves and errors made in time trouble', () => {
    const r = reviewed(3);
    // White has 5 s left from its 5th move on (under 10 s of a 60 s game), Black always 50 s
    const clk = (ply: number) => (ply % 2 === 0 ? 50 : ply >= 9 ? 5 : 55);
    const pgn = r.moves.map((m, i) => `${m} {[%clk 0:00:${String(clk(i + 1)).padStart(2, '0')}]}`).join(' ');
    const g = { ...game('a', r.moves), pgn, timeControl: '60' };
    const f = buildReviewFact(g, review('a', r.plies));
    const full = buildReview(g, r.plies, 'lichess');
    const white = full.moves.filter((x) => x.color === 'w');
    // the clock before White's move is the one after its previous move: under 10 s from its 6th move (ply 11)
    const low = white.filter((x) => x.ply >= 11);
    expect(f.m!.lichess.w.movesLow).toBe(low.length);
    expect(f.m!.lichess.w.errLow).toBe(low.filter((x) => ['mistake', 'miss', 'blunder'].includes(x.cls)).length);
    expect(f.m!.lichess.b.movesLow).toBe(0);
    expect(buildReviewFact(game('a', r.moves), review('a', r.plies)).m!.lichess.w.movesLow).toBeUndefined();
    expect(f.endWin).toBeDefined();
  });

  it('have no method part when the plies do not replay', () => {
    const r = reviewed(3);
    const f = buildReviewFact(game('a', ['e4', 'Ke7', 'Qh5', 'Kf6']), review('a', r.plies));
    expect(f.m).toBeUndefined();
  });

  it('find when each side stood winning and the move that threw it', () => {
    // White wins a piece at ply 3, then blunders it back with its move at ply 7
    const cps = [20, 20, 30, 450, 460, 470, 480, -100, -90];
    const e = evalFacts(cps.map(plyOf));
    expect(e.wWinning).toBe(3);
    expect(e.wThrow?.ply).toBe(7);
    expect(e.wThrow?.loss).toBeGreaterThan(40);
    expect(e.bWinning).toBeUndefined();
    expect(e.win20).toBeUndefined();
  });
});

describe('filling review facts', () => {
  it('builds missing and stale facts and drops orphans', async () => {
    const db = new ChessDB('review-facts-test');
    const a = reviewed(1);
    const b = reviewed(2);
    await putGames(db, [game('a', a.moves), game('b', b.moves)]);
    await putReviews(db, [review('a', a.plies), review('b', b.plies)]);
    expect((await reviewFactsWork(db)).build.sort()).toEqual(['a', 'b']);
    expect(await fillReviewFacts(db)).toBe(2);
    expect(await reviewFactsWork(db)).toEqual({ build: [], orphans: [] });

    // a new analysis of 'a' makes its fact stale; deleting 'b' leaves an orphan
    await putReviews(db, [review('a', a.plies, '2026-02-01T00:00:00Z')]);
    await deleteReviews(db, ['b']);
    expect(await reviewFactsWork(db)).toEqual({ build: ['a'], orphans: ['b'] });
    expect(await fillReviewFacts(db)).toBe(1);
    expect(await db.reviewFacts.toCollection().primaryKeys()).toEqual(['a']);
    expect((await db.reviewFacts.get('a'))?.createdAt).toBe('2026-02-01T00:00:00Z');

    // a fact from an older version is rebuilt
    await db.reviewFacts.update('a', { v: 0 });
    expect((await reviewFactsWork(db)).build).toEqual(['a']);
    // one from a newer version is not: this tab may be the old one
    await db.reviewFacts.update('a', { v: REVIEW_FACTS_VERSION + 1 });
    expect((await reviewFactsWork(db)).build).toEqual([]);
    db.close();
  });
});
