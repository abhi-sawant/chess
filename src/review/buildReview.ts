import { Chess, type Move } from 'chess.js';
import type { Game } from '../db/schema';
import { DEFAULT_REVIEW_METHOD, REVIEW_METHODS, SCORERS } from './methods';
import type { JudgedMove, MethodSummary, MoveInput } from './methods/types';
import { uciToSan, withDrawnEnd } from './moves';
import {
  CLS_ORDER,
  SCORES_VERSION,
  REVIEW_MULTIPV,
  REVIEW_VERSION,
  type Cls,
  type GameReview,
  type MoveReview,
  type PlyAnalysis,
  type ReviewMethod,
  type SideAccuracy,
  type StoredReview,
} from './types';
import { scoreOfPly, whiteWinOfPly } from './winProbability';

export { isSacrifice, materialDiff, moveWins, uciToMove, uciToSan, withDrawnEnd } from './moves';

const emptyCounts = () =>
  Object.fromEntries([...CLS_ORDER, 'forced', 'none'].map((k) => [k, 0])) as Record<Cls, number>;

/** The review of one move: the method's verdict plus the engine lines around it. */
export function moveReview(m: MoveInput, j: Omit<JudgedMove, keyof MoveInput>): MoveReview {
  const { before, after, uci } = m;
  const best = before.lines[0];
  const bestUci = best?.pv[0];
  return {
    ply: m.ply,
    color: m.color,
    san: m.san,
    uci,
    fenBefore: before.fen,
    fenAfter: after.fen,
    cls: j.cls,
    loss: j.loss,
    accuracy: j.accuracy,
    winBefore: j.winBefore,
    winAfter: j.winAfter,
    scoreAfter: scoreOfPly(after),
    bestUci,
    bestSan: bestUci && bestUci !== uci ? uciToSan(before.fen, bestUci) : undefined,
    bestScore: best ? { cp: best.cp, mate: best.mate } : undefined,
    bestPv: best?.pv ?? [],
    playedPv: [uci, ...(after.lines[0]?.pv ?? [])],
    alternatives: before.lines.flatMap((l) => {
      const san = l.pv[0] ? uciToSan(before.fen, l.pv[0]) : undefined;
      return san ? [{ uci: l.pv[0], san, score: { cp: l.cp, mate: l.mate }, pv: l.pv }] : [];
    }),
  };
}

/**
 * What a review reads from a game. The ratings and platform are optional: only the Chess.com-style method uses them.
 * The result tells a game that ended in a repetition from one that was played on, or lost, after it.
 */
export type ReviewGame = Pick<Game, 'moves' | 'opening'> &
  Partial<Pick<Game, 'whiteElo' | 'blackElo' | 'platform' | 'result'>>;

/**
 * A player's rating for the Chess.com-style method: only Chess.com's own, as its rating curve is fitted on Chess.com
 * ratings (other sites' pools are not comparable; without one it uses its default).
 */
export function chesscomRating(game: Partial<Pick<Game, 'whiteElo' | 'blackElo' | 'platform'>>, color: 'w' | 'b') {
  return game.platform === 'chesscom' ? (color === 'w' ? game.whiteElo : game.blackElo) : undefined;
}

type BareMove = { ply: number; san: string; uci: string; legalMoves: number; isBook: boolean };

/**
 * Judge one move from the engine output of the positions before and after it, outside a game (the analysis board).
 * `prev` is the move before it (the other side's) with its positions, when both are evaluated: the Chess.com-style
 * method needs it for Miss.
 */
export function reviewMove(
  mv: BareMove,
  before: PlyAnalysis,
  after: PlyAnalysis,
  method: ReviewMethod = DEFAULT_REVIEW_METHOD,
  prev?: { move: BareMove; before: PlyAnalysis },
): MoveReview {
  const scorer = SCORERS[method];
  const input: MoveInput = { ...mv, color: mv.ply % 2 === 1 ? 'w' : 'b', before, after };
  let prevJudged: JudgedMove | undefined;
  if (prev) {
    const p: MoveInput = {
      ...prev.move,
      color: prev.move.ply % 2 === 1 ? 'w' : 'b',
      before: prev.before,
      after: before,
    };
    prevJudged = { ...p, ...scorer.judge(p) };
  }
  return moveReview(input, scorer.judge(input, prevJudged));
}

/** Replays the game once: what the methods judge each move by, and the evaluations used. Throws if they don't match. */
function moveInputs(game: ReviewGame, plies: PlyAnalysis[]): { inputs: MoveInput[]; slice: PlyAnalysis[] } {
  const n = Math.min(game.moves.length, plies.length - 1);
  const slice = plies.slice(0, n + 1);
  const chess = new Chess();
  const inputs: MoveInput[] = [];
  for (let i = 1; i <= n; i++) {
    const legalMoves = chess.moves().length;
    const m: Move = chess.move(game.moves[i - 1]);
    if (i === game.moves.length) slice[i] = withDrawnEnd(chess, game.result, slice[i]);
    const color = i % 2 === 1 ? 'w' : 'b';
    inputs.push({
      ply: i,
      color,
      san: m.san,
      uci: m.from + m.to + (m.promotion ?? ''),
      legalMoves,
      isBook: i <= game.opening.plies,
      before: slice[i - 1],
      after: slice[i],
      rating: chesscomRating(game, color),
      bookPlies: game.opening.plies,
    });
  }
  return { inputs, slice };
}

/** Turn raw engine output into move classifications, accuracy and summaries. Pure and cheap: safe to re-run. */
export function buildReview(game: ReviewGame, plies: PlyAnalysis[], method: ReviewMethod): GameReview {
  const scorer = SCORERS[method];
  const { inputs, slice } = moveInputs(game, plies);
  const judged: JudgedMove[] = [];
  inputs.forEach((input, i) => judged.push({ ...input, ...scorer.judge(input, judged[i - 1]) }));
  const sum = scorer.summarize(judged, slice, game.opening.plies);
  const moves = judged.map((j) => moveReview(j, j));
  const counts = (color: 'w' | 'b') => {
    const c = emptyCounts();
    for (const m of moves) if (m.color === color) c[m.cls]++;
    return c;
  };

  return {
    method,
    moves,
    scores: slice.map(scoreOfPly),
    whiteWin: slice.map(whiteWinOfPly),
    white: { counts: counts('w'), accuracy: sum.accuracy.w },
    black: { counts: counts('b'), accuracy: sum.accuracy.b },
    phases: sum.phases,
    phaseAccuracy: sum.phaseAccuracy,
    acpl: sum.acpl,
  };
}

/**
 * Every method's judgement of every move, and its summary, replaying the game once. Throws if the plies don't replay
 * against the moves.
 */
export function judgeAllMethods(
  game: ReviewGame,
  plies: PlyAnalysis[],
): { plies: PlyAnalysis[]; byMethod: Record<ReviewMethod, { judged: JudgedMove[]; summary: MethodSummary }> } {
  const { inputs, slice } = moveInputs(game, plies);
  const byMethod = {} as Record<ReviewMethod, { judged: JudgedMove[]; summary: MethodSummary }>;
  for (const method of REVIEW_METHODS) {
    const scorer = SCORERS[method];
    const judged: JudgedMove[] = [];
    inputs.forEach((input, i) => judged.push({ ...input, ...scorer.judge(input, judged[i - 1]) }));
    byMethod[method] = { judged, summary: scorer.summarize(judged, slice, game.opening.plies) };
  }
  return { plies: slice, byMethod };
}

/**
 * Both sides' accuracy by every method, or undefined if the plies don't replay against the moves. Only judges and
 * summarizes (no explanations), replaying the game once for all methods.
 */
export function reviewScores(game: ReviewGame, plies: PlyAnalysis[]): StoredReview['scores'] {
  try {
    const { byMethod } = judgeAllMethods(game, plies);
    const out: Partial<Record<ReviewMethod, SideAccuracy>> = {};
    for (const method of REVIEW_METHODS) {
      const { accuracy } = byMethod[method].summary;
      out[method] = { white: accuracy.w, black: accuracy.b };
    }
    return out;
  } catch {
    return undefined;
  }
}

/** Both sides' accuracy by one method (the Dexie v8 upgrade backfills older reviews with it). */
export function reviewAccuracy(game: ReviewGame, plies: PlyAnalysis[], method: ReviewMethod): SideAccuracy | undefined {
  return reviewScores(game, plies)?.[method];
}

/** The record stored in db.reviews for a finished analysis, scored by every method. */
export function makeStoredReview(
  game: ReviewGame & Pick<Game, 'id'>,
  plies: PlyAnalysis[],
  engine: string,
  depth: number,
): StoredReview {
  return {
    gameId: game.id,
    engine,
    depth,
    multipv: REVIEW_MULTIPV,
    version: REVIEW_VERSION,
    createdAt: new Date().toISOString(),
    plies,
    scores: reviewScores(game, plies),
    // set even when the plies don't replay: scoring them again would not help
    scored: SCORES_VERSION,
  };
}
