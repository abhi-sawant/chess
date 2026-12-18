import { describe, expect, it } from 'vitest';
import { gameAccuracy, moveAccuracy } from './accuracy';
import { analyzeGame, gameFens } from './analyzeGame';
import { buildReview } from './buildReview';
import { classify, type ClassifyInput } from './classify';
import type { Analyser } from '../engine/uci';
import { formatScore, winPct } from './winProbability';

describe('winPct', () => {
  it('is 50 at equality and symmetric', () => {
    expect(winPct({ cp: 0 })).toBeCloseTo(50);
    expect(winPct({ cp: 200 }) + winPct({ cp: -200 })).toBeCloseTo(100);
  });
  it('maps mates to extremes', () => {
    expect(winPct({ mate: 3 })).toBe(100);
    expect(winPct({ mate: -1 })).toBe(0);
  });
  it('formats scores', () => {
    expect(formatScore({ cp: 35 })).toBe('+0.35');
    expect(formatScore({ cp: -120 })).toBe('-1.20');
    expect(formatScore({ mate: -2 })).toBe('-M2');
  });
});

const base: ClassifyInput = {
  playedUci: 'e2e4',
  bestUci: 'e2e4',
  winBest: 50,
  winAfter: 50,
  legalMoves: 20,
  isBook: false,
  isSacrifice: false,
};

describe('classify', () => {
  it('best move', () => expect(classify(base).cls).toBe('best'));
  it('forced when one legal move', () =>
    expect(classify({ ...base, legalMoves: 1, playedUci: 'a' }).cls).toBe('forced'));
  it('book', () => expect(classify({ ...base, isBook: true }).cls).toBe('book'));
  it('great = best and only good move', () => expect(classify({ ...base, winSecond: 20 }).cls).toBe('great'));
  it('not great if already crushing', () =>
    expect(classify({ ...base, winBest: 95, winAfter: 95, winSecond: 50 }).cls).toBe('best'));
  it('brilliant needs a sacrifice and a non-losing result', () => {
    expect(classify({ ...base, isSacrifice: true }).cls).toBe('brilliant');
    expect(classify({ ...base, isSacrifice: true, winAfter: 20, winBest: 20 }).cls).not.toBe('brilliant');
  });
  it('grades losses', () => {
    const c = (loss: number, before = 50) =>
      classify({ ...base, playedUci: 'x', winBest: before, winAfter: before - loss }).cls;
    expect(c(1)).toBe('excellent');
    expect(c(4)).toBe('good');
    expect(c(8)).toBe('inaccuracy');
    expect(c(15)).toBe('mistake');
    expect(c(40)).toBe('blunder');
  });
  it('miss: dropped a clear advantage but not lost', () =>
    expect(classify({ ...base, playedUci: 'x', winBest: 85, winAfter: 60 }).cls).toBe('miss'));
});

describe('accuracy', () => {
  it('is ~100 for perfect moves and falls with loss', () => {
    expect(moveAccuracy(0)).toBe(100);
    expect(moveAccuracy(30)).toBeLessThan(moveAccuracy(10));
  });
  it('perfect game scores ~100', () => {
    expect(gameAccuracy(Array<number>(10).fill(100))).toBeCloseTo(100, 0);
  });
  it('is the plain mean of move accuracies, so one blunder does not dominate', () => {
    expect(gameAccuracy([100, 100, 100, 0])).toBe(75);
    expect(gameAccuracy([])).toBe(100);
  });
});

// Fake engine: scholar's-mate style game, evals scripted per FEN
const fakeEngine = (evalFor: (fen: string) => { cp?: number; mate?: number; best: string }): Analyser => ({
  analyse: async (fen) => {
    const e = evalFor(fen);
    return {
      bestmove: e.best,
      lines: [{ multipv: 1, depth: 10, cp: e.cp, mate: e.mate, pv: [e.best] }],
    };
  },
  stop() {},
  terminate() {},
});

describe('analyzeGame + buildReview', () => {
  const moves = ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'];

  it('analyses every position and treats checkmate as terminal', async () => {
    const calls: string[] = [];
    const engine = fakeEngine((fen) => {
      calls.push(fen);
      return { cp: 0, best: 'e2e4' };
    });
    const plies = await analyzeGame({ moves }, engine, { depth: 8, multipv: 1 });
    expect(plies).toHaveLength(moves.length + 1);
    expect(calls).toHaveLength(moves.length); // final mate position skipped
    expect(plies.at(-1)?.terminalWhiteWin).toBe(100);
  });

  it('can be cancelled', async () => {
    const ctrl = new AbortController();
    const engine = fakeEngine(() => {
      ctrl.abort();
      return { cp: 0, best: 'e2e4' };
    });
    await expect(analyzeGame({ moves }, engine, { depth: 8, multipv: 1, signal: ctrl.signal })).rejects.toThrow(
      'cancelled',
    );
  });

  it('flags a blunder and credits the winner', async () => {
    const fens = gameFens(moves);
    // eval after 2.Qh5 stays equal, after 3...Nf6?? (index 6) white is winning
    const score = (fen: string) => (fen === fens[6] ? { cp: 900, best: 'h5f7' } : { cp: 0, best: 'e2e4' });
    const plies = await analyzeGame({ moves }, fakeEngine(score), { depth: 8, multipv: 1 });
    const r = buildReview({ moves, opening: { eco: '', name: '', family: '', plies: 0 } }, plies, 'custom');
    const blunder = r.moves[5]; // 3...Nf6
    expect(blunder.san).toBe('Nf6');
    expect(['mistake', 'blunder', 'miss']).toContain(blunder.cls);
    expect(blunder.loss).toBeGreaterThan(30);
    expect(r.white.accuracy).toBeGreaterThan(r.black.accuracy);
    expect(r.moves.at(-1)?.winAfter).toBe(100);
  });

  it('marks opening moves as book', async () => {
    const plies = await analyzeGame(
      { moves },
      fakeEngine(() => ({ cp: 0, best: 'e2e4' })),
      { depth: 8, multipv: 1 },
    );
    const r = buildReview({ moves, opening: { eco: 'C20', name: 'x', family: 'x', plies: 2 } }, plies, 'custom');
    expect(r.moves[0].cls).toBe('book');
    expect(r.moves[1].cls).toBe('book');
  });
});
