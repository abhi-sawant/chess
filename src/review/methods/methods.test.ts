import { describe, expect, it } from 'vitest';
import { analyzeGame } from '../analyzeGame';
import { buildReview, chesscomRating, makeStoredReview, reviewMove } from '../buildReview';
import type { Analyser } from '../../engine/uci';
import { SCORES_VERSION, savedAccuracy, type PlyAnalysis, type StoredReview } from '../types';
import {
  CHESSCOM_RULES,
  chesscomAccuracy,
  classifyChesscom,
  epSlope,
  judgeChesscom,
  type ChesscomRules,
} from './chesscom';
import { REVIEW_METHODS, formatAccuracy } from './index';
import {
  forcedCp,
  lichessAcpl,
  lichessDivision,
  lichessGameAccuracy,
  lichessJudgement,
  lichessMoveAccuracy,
  lichessWinPct,
  type LichessEval,
} from './lichess';
import type { JudgedMove, MoveInput } from './types';

/**
 * Real lichess games: the per-ply evals lichess's own server analysis stored (white's view; '#n' mate, 'over:w' a
 * finished game), and the accuracy and ACPL lichess reported for them. The start position's eval isn't exported; +20
 * stands in for it.
 */
const LICHESS_GAMES = [
  {
    evals:
      '15 113 14 24 13 23 6 -1 -2 0 -98 -21 -14 25 21 218 101 252 124 366 328 309 350 338 376 498 498 670 123 141 84 92 60 158 118 468 324 568 590 997 934 994 620 #8 1064 #5 #4 #4 622 #2 #3',
    white: { accuracy: 80, acpl: 83 },
    black: { accuracy: 74, acpl: 123 },
  },
  {
    evals:
      '18 32 5 4 0 0 -26 -8 -32 9 -4 48 -37 21 -33 5 -126 -131 -147 -54 -342 -342 -364 -360 -417 -329 -329 -321 -444 -438 -450 -448 -506 -446 -447 -438 -444 -418 -432 -418 -426 -395 -399 -298 -308 22 24 19 24 91 65 67 21 43 23 23 -6 -4 -15 7 9 42 -2 3 -18 45 47 63 75 258 110 110 109 106 -597 -568 -600 -611 -600 -587 -590 -580 -618 -619 -652 -633 -631 -599 -724 -706 #-10 -1010',
    white: { accuracy: 80, acpl: 56 },
    black: { accuracy: 88, acpl: 33 },
  },
  {
    evals:
      '18 22 18 139 119 167 92 85 51 60 -205 -150 -86 -220 -118 -91 -232 -220 -312 -322 -324 -234 -331 -329 -322 -328 -335 -243',
    white: { accuracy: 73, acpl: 53 },
    black: { accuracy: 86, acpl: 33 },
  },
];

const parse = (t: string): LichessEval =>
  t.startsWith('over:')
    ? { over: t.slice(5) as 'w' | 'b' | 'draw' }
    : t.startsWith('#')
      ? { mate: Number(t.slice(1)) }
      : { cp: Number(t) };

describe('lichess method', () => {
  it("matches lichess's own accuracy and ACPL on its own evals", () => {
    for (const g of LICHESS_GAMES) {
      const cps = [{ cp: 20 }, ...g.evals.split(' ').map(parse)].map(forcedCp);
      const acc = lichessGameAccuracy(cps)!;
      expect(Math.round(acc.white)).toBe(g.white.accuracy);
      expect(Math.round(acc.black)).toBe(g.black.accuracy);
      expect(lichessAcpl(cps, true)).toBe(g.white.acpl);
      expect(lichessAcpl(cps, false)).toBe(g.black.acpl);
    }
  });

  it('scores single moves like AccuracyPercent.fromWinPercents', () => {
    expect(lichessMoveAccuracy(60, 70)).toBe(100);
    expect(lichessMoveAccuracy(60, 60)).toBe(100);
    // the +1 bonus caps tiny losses at 100
    expect(lichessMoveAccuracy(60, 59.9)).toBe(100);
    expect(lichessMoveAccuracy(70, 50)).toBeCloseTo(
      103.1668100711649 * Math.exp(-0.04354415386753951 * 20) - 3.166924740191411 + 1,
      9,
    );
    expect(lichessMoveAccuracy(100, 0)).toBe(0);
  });

  it('counts any mate as 1000 centipawns', () => {
    expect(forcedCp({ mate: 12 })).toBe(1000);
    expect(forcedCp({ mate: -1 })).toBe(-1000);
    expect(forcedCp({ over: 'b' })).toBe(-1000);
    expect(forcedCp({ cp: 4000 })).toBe(1000);
    expect(lichessWinPct(1000)).toBeCloseTo(97.5447, 3);
  });

  it('judges with the winning-chances thresholds and mate rules of Advice.scala', () => {
    const judge = (a: LichessEval, b: LichessEval, white = true) => lichessJudgement(a, b, white, 'e2e4', 'd2d4');
    expect(judge({ cp: 0 }, { cp: -50 })).toBeNull();
    expect(judge({ cp: 0 }, { cp: -60 })).toBe('inaccuracy');
    expect(judge({ cp: 0 }, { cp: -120 })).toBe('mistake');
    expect(judge({ cp: 0 }, { cp: -200 })).toBe('blunder');
    // black's point of view
    expect(judge({ cp: 0 }, { cp: 200 }, false)).toBe('blunder');
    // walking into a forced mate
    expect(judge({ cp: 100 }, { mate: -3 })).toBe('blunder');
    expect(judge({ cp: -800 }, { mate: -3 })).toBe('mistake');
    expect(judge({ cp: -1200 }, { mate: -3 })).toBe('inaccuracy');
    // letting a forced mate go
    expect(judge({ mate: 2 }, { cp: 300 })).toBe('blunder');
    expect(judge({ mate: 2 }, { cp: 1500 })).toBe('inaccuracy');
    // a slower mate is fine
    expect(judge({ mate: 2 }, { mate: 5 })).toBeNull();
    // the engine's own move is never judged
    expect(lichessJudgement({ cp: 0 }, { cp: -300 }, true, 'e2e4', 'e2e4')).toBeNull();
  });

  it('divides a game like scalachess Divider', () => {
    const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    expect(lichessDivision([start, start])).toEqual({ middle: null, end: null });
    // back rank emptied by development: middlegame from that position
    const developed = 'r3k2r/pppppppp/2nbbn2/8/8/2NBBN2/PPPPPPPP/R3K2R w KQkq - 0 8';
    expect(lichessDivision([start, developed]).middle).toBe(1);
    // few pieces left: the endgame
    const ending = '4k3/8/8/8/8/8/8/R3K2R w - - 0 40';
    expect(lichessDivision([start, developed, ending])).toEqual({ middle: 1, end: 2 });
  });
});

describe('chesscom method', () => {
  const line = (cp: number, pv: string[], multipv = 1) => ({ multipv, depth: 16, cp, pv });
  const move = (before: PlyAnalysis, after: PlyAnalysis, uci: string, ply = 9): MoveInput => ({
    ply,
    color: ply % 2 === 1 ? 'w' : 'b',
    san: '?',
    uci,
    legalMoves: 20,
    isBook: false,
    before,
    after,
  });
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';

  /** fixed rules, so these tests don't move when the fitted constants do */
  const RULES: ChesscomRules = {
    k: 0.01,
    refRating: 2000,
    defaultRating: 2000,
    bestTolerance: 0,
    lossFrom: 'next',
    bookExtra: 2,
    bookLoss: 0.05,
    namedBookLoss: 0.25,
    blunderMaterial: 0,
    blunderPlies: 4,
    brilliant: { tolerance: 0, minGain: 2, notInCheck: true, fresh: 'any', minAfter: 0.4, maxBefore: 0.95 },
    great: { gap: 0.15, punish: 1.01, mode: 'either', minBest: 0.4, maxBest: 0.98 },
    miss: { opponentLoss: 0.1, loss: 0.1, minBest: 0.5, maxAfter: 0.9 },
  };
  const p = (cp: number, pv: string[], f = fen, extra: PlyAnalysis['lines'] = []): PlyAnalysis => ({
    fen: f,
    lines: [line(cp, pv), ...extra],
  });
  const cls = (m: MoveInput, rules: Partial<ChesscomRules> = {}, prev?: JudgedMove) =>
    classifyChesscom(m, prev, { ...RULES, ...rules });

  it('scales the expected-points curve by rating, flatter for lower ratings', () => {
    expect(epSlope(2000, RULES)).toBeCloseTo(0.01);
    expect(epSlope(undefined, RULES)).toBeCloseTo(0.01);
    expect(epSlope(600, RULES)).toBeLessThan(epSlope(1200, RULES));
    expect(epSlope(1200, RULES)).toBeLessThan(0.01);
    expect(epSlope(CHESSCOM_RULES.refRating)).toBeCloseTo(CHESSCOM_RULES.k);
  });

  it("uses Chess.com's expected-points bands", () => {
    // k 0.01, best line 0 (EP 0.5): -5 loses 0.012, -15 0.037, -30 0.074, -60 0.146, -100 0.231
    const before = p(0, ['f1b5'], fen, [line(-10, ['a2a3'], 2)]);
    expect(cls(move(before, p(0, ['a7a6']), 'f1b5'))).toBe('best');
    expect(cls(move(before, p(-5, ['a7a6']), 'h2h3'))).toBe('excellent');
    expect(cls(move(before, p(-15, ['a7a6']), 'h2h3'))).toBe('good');
    expect(cls(move(before, p(-30, ['a7a6']), 'h2h3'))).toBe('inaccuracy');
    expect(cls(move(before, p(-60, ['a7a6']), 'h2h3'))).toBe('mistake');
    expect(cls(move(before, p(-100, ['a7a6']), 'h2h3'))).toBe('blunder');
    // the same loss is milder for a lower-rated player
    expect(cls({ ...move(before, p(-60, ['a7a6']), 'h2h3'), rating: 400 })).toBe('inaccuracy');
  });

  it('calls it a blunder only when material or mate is lost', () => {
    const before = p(0, ['f1b5']);
    // the engine's reply wins the e4 pawn: Nxe4
    const losing: PlyAnalysis = p(-100, ['f6e4', 'd2d3']);
    const quiet: PlyAnalysis = p(-100, ['a7a6', 'd2d3']);
    const f = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 4 4';
    expect(cls(move({ ...before, fen: f }, { ...quiet, fen: f }, 'h2h3'), { blunderMaterial: 1 })).toBe('mistake');
    expect(cls(move({ ...before, fen: f }, { ...losing, fen: f }, 'h2h3'), { blunderMaterial: 1 })).toBe('blunder');
    expect(
      cls(move({ ...before, fen: f }, { fen: f, lines: [{ multipv: 1, depth: 16, mate: -3, pv: ['a7a6'] }] }, 'h2h3'), {
        blunderMaterial: 1,
      }),
    ).toBe('blunder');
    // a line that stops after the opponent takes a defended knight is an even trade, not material lost
    const g = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 4 4';
    expect(cls(move(p(0, ['f1b5'], g), p(-100, ['f6d5'], g), 'c3d5'), { blunderMaterial: 1 })).toBe('mistake');
    // throwing a win away into a stalemate is a blunder
    const stalemate: PlyAnalysis = { fen: g, lines: [], terminalWhiteWin: 50 };
    expect(cls(move(p(800, ['f1b5'], g), stalemate, 'h2h3'), { blunderMaterial: 1 })).toBe('blunder');
  });

  it('calls the best move that leaves a piece for the taking brilliant', () => {
    const f = 'rnbqkbnr/ppp2ppp/3p4/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3';
    const before = p(20, ['f3e5'], f, [line(0, ['d2d4'], 2)]);
    expect(cls(move(before, p(20, ['d6e5'], f), 'f3e5'))).toBe('brilliant');
    // not when it is not the engine's move, or when the mover is already completely winning
    expect(cls(move(p(60, ['d2d4'], f), p(20, ['d6e5'], f), 'f3e5'))).not.toBe('brilliant');
    expect(cls(move(p(900, ['f3e5'], f), p(900, ['d6e5'], f), 'f3e5'))).not.toBe('brilliant');
    // a quiet best move is not
    expect(cls(move(p(20, ['d2d4'], f), p(20, ['e5d4'], f), 'd2d4'))).toBe('best');
  });

  it('wants a fresh offer with the shipped rules, not a piece that was already hanging', () => {
    const f = 'rnbqkbnr/ppp2ppp/3p4/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3';
    const fresh = move(p(20, ['f3e5'], f, [line(0, ['d2d4'], 2)]), p(20, ['d6e5'], f), 'f3e5');
    expect(classifyChesscom(fresh, undefined)).toBe('brilliant');
    // the c3 knight hangs to the b4 pawn before and after Nf3: nothing new is offered
    const h = 'rnbqkbnr/p1pppppp/8/8/1p2P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 3';
    const stale = move(p(20, ['g1f3'], h, [line(10, ['c3d5'], 2)]), p(20, ['b4c3'], h), 'g1f3');
    expect(classifyChesscom(stale, undefined)).toBe('best');
  });

  it('calls the only good move great', () => {
    const before = p(50, ['f1b5'], fen, [line(-150, ['d2d4'], 2)]);
    expect(cls(move(before, p(50, ['a7a6']), 'f1b5'))).toBe('great');
    expect(cls(move(p(50, ['f1b5'], fen, [line(40, ['d2d4'], 2)]), p(50, ['a7a6']), 'f1b5'))).toBe('best');
  });

  it('extends the book a few plies past the named opening for moves that lose little', () => {
    const m = { ...move(p(0, ['f1b5']), p(-5, ['a7a6']), 'h2h3', 9), bookPlies: 8 };
    expect(cls(m)).toBe('book');
    expect(cls({ ...m, ply: 11 })).toBe('excellent');
    expect(cls({ ...move(p(0, ['f1b5']), p(-60, ['a7a6']), 'h2h3', 9), bookPlies: 8 })).toBe('mistake');
  });

  it('keeps a dubious named move Book, but not one that simply loses', () => {
    const named = (cp: number) => ({ ...move(p(0, ['f1b5']), p(cp, ['a7a6']), 'h2h3', 5), isBook: true, bookPlies: 8 });
    expect(cls(named(-100))).toBe('book'); // loses 0.231
    expect(cls(named(-200))).toBe('blunder');
  });

  it('calls it a miss when the opponent just blundered and the move lets it go', () => {
    // 1.e4 g5?? hands white +5; white then plays h3, worth about what it had before
    const f1 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const f2 = 'rnbqkbnr/pppppp1p/8/6p1/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    const prevIn = move(p(0, ['e7e5'], f1), p(500, ['d1h5'], f2), 'g7g5', 2);
    const prev: JudgedMove = { ...prevIn, ...judgeChesscom(prevIn) };
    const m = move(p(500, ['d1h5'], f2), p(10, ['a7a6'], f2), 'h2h3', 3);
    expect(cls(m, {}, prev)).toBe('miss');
    expect(cls(m)).toBe('blunder');
    // the analysis board passes the move before too
    const bare = (x: MoveInput) => ({ ply: x.ply, san: x.san, uci: x.uci, legalMoves: 20, isBook: false });
    expect(reviewMove(bare(m), m.before, m.after, 'chesscom', { move: bare(prevIn), before: prevIn.before }).cls).toBe(
      'miss',
    );
    expect(reviewMove(bare(m), m.before, m.after, 'chesscom').cls).not.toBe('miss');
  });

  it("uses only Chess.com's own ratings", () => {
    expect(chesscomRating({ platform: 'chesscom', whiteElo: 800, blackElo: 900 }, 'b')).toBe(900);
    expect(chesscomRating({ platform: 'lichess', whiteElo: 1800 }, 'w')).toBeUndefined();
  });

  it('averages with a power mean that leans towards the bad moves', () => {
    expect(chesscomAccuracy([100, 100])).toBeCloseTo(100);
    expect(chesscomAccuracy([])).toBe(100);
    const scores = [100, 100, 100, 20];
    expect(chesscomAccuracy(scores)).toBeLessThan(80);
    expect(chesscomAccuracy(scores)).toBeGreaterThan(chesscomAccuracy(scores, 0.2));
  });
});

describe('review methods', () => {
  const moves = ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'];
  const engine: Analyser = {
    analyse: async (f) => {
      const mating = f.startsWith('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3');
      const lines = mating
        ? [{ multipv: 1, depth: 10, mate: 1, pv: ['h5f7'] }]
        : [
            { multipv: 1, depth: 10, cp: 20, pv: ['e2e4', 'e7e5'] },
            { multipv: 2, depth: 10, cp: 0, pv: ['d2d4'] },
          ];
      return { bestmove: lines[0].pv[0], lines };
    },
    stop() {},
    terminate() {},
  };
  const opening = { eco: '', name: '', family: '', plies: 0 };

  it('builds a review with every method and keeps the blunder a blunder', async () => {
    const plies = await analyzeGame({ moves }, engine, { depth: 8, multipv: 2 });
    for (const method of REVIEW_METHODS) {
      const r = buildReview({ moves, opening }, plies, method);
      expect(r.method).toBe(method);
      expect(r.moves).toHaveLength(7);
      expect(r.moves[5].cls).toBe('blunder');
      expect(r.white.accuracy).toBeGreaterThan(r.black.accuracy);
      expect(r.acpl.b).toBeGreaterThan(r.acpl.w);
    }
    // lichess has no verdict for the other moves
    expect(buildReview({ moves, opening }, plies, 'lichess').moves[0].cls).toBe('none');
  });

  it("saves every method's accuracy, the same as the full review gives", async () => {
    const plies = await analyzeGame({ moves }, engine, { depth: 8, multipv: 2 });
    const stored = makeStoredReview({ id: 'g', moves, opening }, plies, 'lite', 16);
    expect(stored.scored).toBe(SCORES_VERSION);
    for (const method of REVIEW_METHODS) {
      const full = buildReview({ moves, opening }, plies, method);
      expect(savedAccuracy(stored, method)).toEqual({ white: full.white.accuracy, black: full.black.accuracy });
    }
    // a review saved before scores: only the method it was scored with (none: the original one)
    const old: StoredReview = { ...stored, scores: undefined, scored: undefined, accuracy: { white: 80, black: 70 } };
    expect(savedAccuracy(old, 'custom')).toEqual({ white: 80, black: 70 });
    expect(savedAccuracy(old, 'lichess')).toBeUndefined();
    expect(savedAccuracy({ ...old, method: 'lichess' }, 'lichess')).toEqual({ white: 80, black: 70 });
  });

  it('shows lichess accuracy as a whole number', () => {
    expect(formatAccuracy('lichess', 86.6)).toBe('87');
    expect(formatAccuracy('chesscom', 86.64)).toBe('86.6');
  });
});
