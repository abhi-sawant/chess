import { Chess } from 'chess.js';
import { materialDiff, moveWins, uciToMove } from '../moves';
import { acplOf } from '../rating';
import type { Cls, Score } from '../types';
import { moverPct, scoreOfPly, whiteWinOfPly } from '../winProbability';
import { exchangeGain, offerOf } from './offer';
import { phaseSummary } from './custom';
import type { JudgedMove, MoveInput, MoveJudgement, ReviewScorer } from './types';

/**
 * A Chess.com-style review. Chess.com publishes its move classes and the expected-points limits of the plain ones, but
 * not its accuracy formula, its rating curve or any number for Brilliant, Great and Miss.
 *
 * Classes work on Chess.com's scale, expected points (EP, 0..1): a logistic curve on the engine's centipawns whose slope
 * depends on the player's rating, as Chess.com says it does (`epSlope`). The plain classes use the published limits of
 * EP lost: Best 0, Excellent up to 0.02, Good 0.05, Inaccuracy 0.10, Mistake 0.20, more Blunder, which since December
 * 2022 must also lose material or allow mate. The rest follow what is published and what the labels show:
 * - Book runs a few plies past the named openings.
 * - Brilliant is the best move (or nearly) leaving a piece the opponent can win by exchange (`offer.ts`), not played in
 *   check and not leaving the mover worse.
 * - Great is the best move when the next one is much worse.
 * - Miss is a clear loss right after the opponent's own error.
 * Their limits are fitted to Chess.com's own labels (see CHESSCOM_RULES).
 *
 * Accuracy: the shape of the public CAPS2 reverse-engineering efforts (a lichess-style curve on the win% lost, a
 * centipawn floor so moves in decided positions still count, a power mean that leans towards the bad moves), with the
 * constants fitted to real Chess.com accuracies. See CHESSCOM_FIT for the data and the error. Both the accuracy and the
 * classes measure a move's loss as the drop between consecutive positions' evals (as lichess does): it fitted
 * Chess.com's numbers better than the eval of the move's own engine line.
 */

/** Chess.com's published limits of expected points lost, per class. */
export const CHESSCOM_BANDS = { excellent: 0.02, good: 0.05, inaccuracy: 0.1, mistake: 0.2 };

export interface ChesscomRules {
  /** EP slope per centipawn at `refRating`, fitted on this app's engine to Chess.com's labels */
  k: number;
  refRating: number;
  /** used when the game has no rating for the mover */
  defaultRating: number;
  /** a move this close to the engine's own (in EP) still counts as Best */
  bestTolerance: number;
  /**
   * How a move's loss is measured: against the eval of the engine's line for it, when the engine listed the move
   * ('line'), or always against the next position's eval ('next').
   */
  lossFrom: 'line' | 'next';
  /** Chess.com's opening book runs past the named openings: moves up to this many plies later, losing at most `bookLoss` */
  bookExtra: number;
  bookLoss: number;
  /** a named opening move that loses more than this is judged like any other: some named gambits simply lose */
  namedBookLoss: number;
  /**
   * Since December 2022 a Blunder must also lose material or allow mate (else it is a Mistake): at least
   * `blunderMaterial` lost by the end of the engine's reply line, read to at most `blunderPlies` plies with its last
   * exchange settled. 0 turns the test off.
   */
  blunderMaterial: number;
  blunderPlies: number;
  brilliant: {
    /** EP the move may lose against the engine's best */
    tolerance: number;
    /** material the opponent can win by exchange after the move, net of what the move captured */
    minGain: number;
    /** never when the mover was in check */
    notInCheck: boolean;
    /** 'any' offer, only a 'new' one (more than before the move), or 'newOrMoved' (also when the moved piece is it) */
    fresh: 'any' | 'new' | 'newOrMoved';
    /** the mover's EP after the move, at least */
    minAfter: number;
    /** the mover's EP with the best move, at most (not already completely winning) */
    maxBefore: number;
  };
  great: {
    /** the second-best move is worse by at least this much EP (the only good move) */
    gap: number;
    /** or the opponent's previous move lost at least this much EP (punishing a mistake) */
    punish: number;
    mode: 'gap' | 'punish' | 'either' | 'both';
    /** the mover's EP with the best move: not when losing, not when already completely winning */
    minBest: number;
    maxBest: number;
  };
  miss: {
    /** the opponent's previous move lost at least this much EP */
    opponentLoss: number;
    /** and this move loses at least this much */
    loss: number;
    /** the mover had at least this much with the best move */
    minBest: number;
    /** and is left with at most this much */
    maxAfter: number;
  };
}

/**
 * Fitted to Chess.com's own Game Review labels: 320 games (22,354 moves) from the open-brilly-finder study's re-reviews
 * (titled players; Chess.com's label, eval and best move for every move), each analysed as the app does (Stockfish 19
 * Lite, depth 16, MultiPV 3). Coordinate descent on half the games; on the other half 60.5% of moves get exactly
 * Chess.com's label (the earlier hand-set rules: about 48%; public clones report about 60%), F1 by class: Brilliant 76,
 * Book 83, Best 72, Blunder 65, Miss 58, Mistake 57, Excellent 50, Great 43, Inaccuracy 37, Good 28. The plain classes
 * are mostly engine noise: Chess.com's best move is not always ours. Re-fit rather than hand-tune.
 *
 * `namedBookLoss` was fitted alone, on the 1,662 named book moves of those games: Chess.com calls none of the 14 that
 * lose over 0.25 Book, and 957 of its 1,521 Book labels lose under 0.02. A limit of 0.2 already takes 15 real ones away.
 *
 * All the players were rated about 2500, so `k` is the slope at that rating; `epSlope` makes it flatter for lower
 * ratings, as Chess.com says it is more generous there.
 */
export const CHESSCOM_RULES: ChesscomRules = {
  k: 0.0095,
  refRating: 2500,
  defaultRating: 1500,
  bestTolerance: 0,
  lossFrom: 'next',
  bookExtra: 3,
  bookLoss: 0.1,
  namedBookLoss: 0.25,
  blunderMaterial: 1,
  blunderPlies: 6,
  brilliant: { tolerance: 0.03, minGain: 1, notInCheck: true, fresh: 'newOrMoved', minAfter: 0.5, maxBefore: 1.01 },
  great: { gap: 0.12, punish: 1.01, mode: 'either', minBest: 0.5, maxBest: 0.98 },
  miss: { opponentLoss: 0.15, loss: 0.1, minBest: 0.4, maxAfter: 0.9 },
};

/**
 * Relative steepness of Chess.com's EP curve by rating: the only published fit to Chess.com's labels (meintsot's
 * chess-review, 51 Game Reviews), linear in rating between 100 and 3000. Only its ratio is used; the level is ours.
 */
const ratingCurve = (rating: number) => 1.75e-6 * Math.min(3000, Math.max(100, rating)) + 2.0e-3;

/** EP slope per centipawn for a player of this rating. */
export function epSlope(rating: number | undefined, rules: ChesscomRules = CHESSCOM_RULES): number {
  return (rules.k * ratingCurve(rating ?? rules.defaultRating)) / ratingCurve(rules.refRating);
}

const expectedPoints = (cp: number, k: number) => 1 / (1 + Math.exp(-k * cp));

/**
 * Accuracy constants, fitted to the accuracies Chess.com gave for 374 real games (748 player-sides, 373 of them rapid,
 * rated 313-1021, median 626), each analysed as the app does (Stockfish 19 Lite, depth 16, MultiPV 3). A grid over the
 * loss definition, curve, floor, power and book/forced handling picked the same constants on both halves of the data;
 * held-out mean absolute error 3.3 accuracy points, bias under 0.4 (the earlier constants: 3.4; lichess's formula on
 * the same evals: 8.8). Accuracy is very sensitive to the engine, so a few points of disagreement on a single game are
 * expected. Re-fit rather than hand-tune.
 *
 * `decay` is per win% point lost, `floorPerPawn` the win% points counted per pawn of centipawn loss.
 */
export const CHESSCOM_FIT = {
  decay: 0.08,
  floorPerPawn: 3.5,
  /** a missed forced mate counts at least this many win% points */
  missedMate: 40,
  /** moves in a position the mover is already being mated in score at most this */
  matedCap: 50,
  /** exponent of the power mean of the move scores (1 = plain mean, lower leans towards the bad moves) */
  power: 0.35,
};

const CP_CAP = 1500;

/** mover-perspective centipawns, mates as ±1500 */
function moverCp(s: Score | undefined, color: 'w' | 'b'): number {
  if (!s) return 0;
  const sign = color === 'w' ? 1 : -1;
  if (s.mate !== undefined) return s.mate === 0 ? 0 : (s.mate > 0 ? CP_CAP : -CP_CAP) * sign;
  return Math.max(-CP_CAP, Math.min(CP_CAP, s.cp ?? 0)) * sign;
}

function moverMate(s: Score | undefined, color: 'w' | 'b'): number | undefined {
  if (s?.mate === undefined) return undefined;
  return color === 'w' ? s.mate : -s.mate;
}

/**
 * The score a move gets towards the game accuracy, 0..100: 100 for the engine's move, otherwise a curve on the win%
 * lost between the position before and after it, with the centipawn floor and the mate rules.
 */
export function chesscomMoveScore(m: MoveInput, fit = CHESSCOM_FIT): number {
  const best = m.before.lines[0];
  if (!best || best.pv[0] === m.uci) return 100;
  const bestScore: Score = { cp: best.cp, mate: best.mate };
  const nextScore = scoreOfPly(m.after);
  const winLoss = moverPct(whiteWinOfPly(m.before), m.color) - moverPct(whiteWinOfPly(m.after), m.color);
  const cpLoss = Math.max(0, moverCp(bestScore, m.color) - moverCp(nextScore, m.color));
  let l = Math.max(0, winLoss, (fit.floorPerPawn * cpLoss) / 100);
  const played = m.before.lines.find((x) => x.pv[0] === m.uci);
  const mateBest = moverMate(bestScore, m.color);
  const matePlayed = moverMate(played && m.after.terminalWhiteWin === undefined ? played : nextScore, m.color);
  if (mateBest !== undefined && mateBest > 0 && !(matePlayed !== undefined && matePlayed > 0)) {
    l = Math.max(l, fit.missedMate);
  }
  let s = l <= 0 ? 100 : Math.max(0, Math.min(100, 103.1668 * Math.exp(-fit.decay * l) - 3.1669 + 1));
  if (mateBest !== undefined && mateBest < 0) s = Math.min(s, fit.matedCap);
  return s;
}

/** One side's accuracy: the power mean of its move scores. Forced moves don't count. */
export function chesscomAccuracy(scores: number[], power = CHESSCOM_FIT.power): number {
  if (!scores.length) return 100;
  const m = scores.reduce((a, s) => a + Math.max(1, s) ** power, 0) / scores.length;
  return m ** (1 / power);
}

/** The mover's centipawns with the best move and with the move played (same-depth line when the engine listed it). */
function cpPair(m: Pick<MoveInput, 'before' | 'after' | 'uci' | 'color'>, lossFrom: ChesscomRules['lossFrom']) {
  const best = m.before.lines[0];
  const bestScore: Score = best ? { cp: best.cp, mate: best.mate } : scoreOfPly(m.before);
  const matched = lossFrom === 'line' ? m.before.lines.find((l) => l.pv[0] === m.uci) : undefined;
  const playedScore: Score =
    matched && m.after.terminalWhiteWin === undefined ? { cp: matched.cp, mate: matched.mate } : scoreOfPly(m.after);
  return { best: moverCp(bestScore, m.color), played: moverCp(playedScore, m.color), top: best?.pv[0] === m.uci };
}

/** EP the opponent's previous move threw away, on the mover's curve. */
function opponentLoss(prev: JudgedMove | undefined, k: number): number {
  if (!prev) return 0;
  const p = prev.before.lines[0];
  const best = moverCp(p ? { cp: p.cp, mate: p.mate } : scoreOfPly(prev.before), prev.color);
  const played = moverCp(scoreOfPly(prev.after), prev.color);
  return Math.max(0, expectedPoints(best, k) - expectedPoints(played, k));
}

/** Chess.com-style classification with the given rules (the app uses CHESSCOM_RULES; the calibration tries others). */
export function classifyChesscom(
  m: MoveInput,
  prev: JudgedMove | undefined,
  rules: ChesscomRules = CHESSCOM_RULES,
  offer: typeof offerOf = offerOf,
): Cls {
  if (m.legalMoves === 1) return 'forced';
  const k = epSlope(m.rating, rules);
  const cp = cpPair(m, rules.lossFrom);
  const epBest = expectedPoints(cp.best, k);
  const epPlayed = expectedPoints(cp.played, k);
  const loss = Math.max(0, epBest - epPlayed);
  const T = CHESSCOM_BANDS;
  if (
    m.isBook
      ? loss <= rules.namedBookLoss
      : m.bookPlies !== undefined && m.ply <= m.bookPlies + rules.bookExtra && loss <= rules.bookLoss
  ) {
    return 'book';
  }

  // Brilliant and Great stay on the curve they were fitted on: Chess.com says they are more generous for lower ratings,
  // but a flatter curve would make them rarer there, and there is no data to scale them by
  const ref = { best: expectedPoints(cp.best, rules.k), played: expectedPoints(cp.played, rules.k) };
  const B = rules.brilliant;
  if (
    (cp.top || ref.best - ref.played <= B.tolerance) &&
    ref.played >= B.minAfter &&
    ref.best <= B.maxBefore &&
    !m.uci[4]
  ) {
    const o = offer(m.before.fen, m.uci);
    const fresh = B.fresh === 'any' || o.gain > o.gainBefore || (B.fresh === 'newOrMoved' && o.moved);
    if (o.gain - o.captured >= B.minGain && fresh && !(B.notInCheck && o.inCheck)) return 'brilliant';
  }
  if (cp.top) {
    const G = rules.great;
    if (ref.best >= G.minBest && ref.best <= G.maxBest) {
      const second = m.before.lines[1];
      const gapOk =
        second !== undefined &&
        ref.best - expectedPoints(moverCp({ cp: second.cp, mate: second.mate }, m.color), rules.k) >= G.gap;
      const punishOk = opponentLoss(prev, rules.k) >= G.punish;
      const great =
        G.mode === 'gap'
          ? gapOk
          : G.mode === 'punish'
            ? punishOk
            : G.mode === 'either'
              ? gapOk || punishOk
              : gapOk && punishOk;
      if (great) return 'great';
    }
  }
  if (cp.top || loss <= rules.bestTolerance) return 'best';
  const M = rules.miss;
  if (loss >= M.loss && epBest >= M.minBest && epPlayed <= M.maxAfter && opponentLoss(prev, k) >= M.opponentLoss) {
    return 'miss';
  }
  if (loss <= T.excellent) return 'excellent';
  if (loss <= T.good) return 'good';
  if (loss <= T.inaccuracy) return 'inaccuracy';
  if (loss <= T.mistake) return 'mistake';
  if (rules.blunderMaterial > 0 && !losesMaterialOrMate(m, rules)) return 'mistake';
  return 'blunder';
}

/**
 * Does the engine's reply line after the move win material from the mover, or mate them? A move that ends the game
 * (a stalemate or a dead draw thrown away) counts: the big loss is not positional.
 */
function losesMaterialOrMate(m: MoveInput, rules: ChesscomRules): boolean {
  if (m.after.terminalWhiteWin !== undefined) return true;
  const reply = m.after.lines[0];
  if (reply?.mate !== undefined && (m.color === 'w' ? reply.mate < 0 : reply.mate > 0)) return true;
  try {
    const chess = new Chess(m.before.fen);
    const base = materialDiff(chess, m.color);
    let last = chess.move(uciToMove(m.uci));
    for (const u of (reply?.pv ?? []).slice(0, rules.blunderPlies)) last = chess.move(uciToMove(u));
    let end = materialDiff(chess, m.color);
    // a line that stops in the middle of an exchange: settle the last capture with a static exchange
    if (last.captured) end += (chess.turn() === m.color ? 1 : -1) * exchangeGain(chess, last.to);
    return base - end >= rules.blunderMaterial;
  } catch {
    return true;
  }
}

/**
 * Could this move be a Mistake, Miss or Blunder? Arithmetic on the evals only (no board), for callers that want to skip
 * the rest cheaply; `classifyChesscom` gives the answer.
 */
export function chesscomMayBeError(m: MoveInput, rules: ChesscomRules = CHESSCOM_RULES): boolean {
  const k = epSlope(m.rating, rules);
  const cp = cpPair(m, rules.lossFrom);
  const loss = expectedPoints(cp.best, k) - expectedPoints(cp.played, k);
  return !cp.top && loss >= Math.min(rules.miss.loss, CHESSCOM_BANDS.inaccuracy);
}

export function judgeChesscom(m: MoveInput, prev?: JudgedMove): MoveJudgement {
  const { winBest, winAfter } = moveWins(m.before, m.after, m.uci, m.color);
  return {
    cls: classifyChesscom(m, prev),
    loss: Math.max(0, winBest - winAfter),
    accuracy: m.legalMoves === 1 ? 100 : chesscomMoveScore(m),
    winBefore: winBest,
    winAfter,
  };
}

const side = (moves: JudgedMove[]) => chesscomAccuracy(moves.filter((m) => m.cls !== 'forced').map((m) => m.accuracy));

export const chesscomScorer: ReviewScorer = {
  judge: judgeChesscom,
  summarize(moves, plies, bookPlies) {
    return {
      accuracy: { w: side(moves.filter((m) => m.color === 'w')), b: side(moves.filter((m) => m.color === 'b')) },
      ...phaseSummary(moves, plies, bookPlies, side),
      acpl: { w: acplOf(moves, 'w'), b: acplOf(moves, 'b') },
    };
  },
};
