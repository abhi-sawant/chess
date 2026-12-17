import { Chess, type Move } from 'chess.js';
import type { Game } from '../db/schema';
import { gameAccuracy, moveAccuracy } from './accuracy';
import { classify } from './classify';
import {
  CLS_ORDER,
  REVIEW_MULTIPV,
  REVIEW_VERSION,
  type Cls,
  type GameReview,
  type MoveReview,
  type PlyAnalysis,
  type SideSummary,
  type StoredReview,
} from './types';
import { moverPct, scoreOfPly, whiteWinOfPly, winPct } from './winProbability';

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** material(mover) - material(opponent) in pawn units */
export function materialDiff(chess: Chess, mover: 'w' | 'b'): number {
  let d = 0;
  for (const row of chess.board()) {
    for (const sq of row) if (sq) d += (sq.color === mover ? 1 : -1) * VALUE[sq.type];
  }
  return d;
}

export function uciToMove(uci: string) {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined };
}

export function uciToSan(fen: string, uci: string): string | undefined {
  try {
    return new Chess(fen).move(uciToMove(uci)).san;
  } catch {
    return undefined;
  }
}

/**
 * Did this move give up material that the engine's main line does not win back within two plies?
 * `after` is the analysis of the resulting position (opponent to move).
 */
function isSacrifice(fenBefore: string, uci: string, mover: 'w' | 'b', afterPv: string[]): boolean {
  if (afterPv.length < 2) return false;
  try {
    const c = new Chess(fenBefore);
    const base = materialDiff(c, mover);
    c.move(uciToMove(uci));
    c.move(uciToMove(afterPv[0]));
    c.move(uciToMove(afterPv[1]));
    return materialDiff(c, mover) - base <= -2;
  } catch {
    return false;
  }
}

/**
 * The mover's win chances around one move: with the engine's best move, and after the move played. Plain arithmetic
 * on the stored evals (no board), so callers can skip the uninteresting moves cheaply.
 */
export function moveWins(before: PlyAnalysis, after: PlyAnalysis, uci: string, color: 'w' | 'b') {
  const best = before.lines[0];
  // same-depth eval of the played move if it appeared among MultiPV lines, else the next position's eval
  const matched = before.lines.find((l) => l.pv[0] === uci);
  return {
    best,
    bestUci: best?.pv[0],
    winBest: moverPct(best ? winPct(best) : whiteWinOfPly(before), color),
    winAfter:
      matched && after.terminalWhiteWin === undefined
        ? moverPct(winPct(matched), color)
        : moverPct(whiteWinOfPly(after), color),
  };
}

const emptyCounts = () => Object.fromEntries([...CLS_ORDER, 'forced'].map((k) => [k, 0])) as Record<Cls, number>;

/** Judge one move from the engine output of the positions before and after it. */
export function reviewMove(
  mv: { ply: number; san: string; uci: string; legalMoves: number; isBook: boolean },
  before: PlyAnalysis,
  after: PlyAnalysis,
): MoveReview {
  const { uci } = mv;
  const color: 'w' | 'b' = mv.ply % 2 === 1 ? 'w' : 'b';
  const second = before.lines[1];
  const { best, bestUci, winBest, winAfter } = moveWins(before, after, uci, color);

  const { cls, loss } = classify({
    playedUci: uci,
    bestUci,
    winBest,
    winSecond: second ? moverPct(winPct(second), color) : undefined,
    winAfter,
    legalMoves: mv.legalMoves,
    isBook: mv.isBook,
    isSacrifice: isSacrifice(before.fen, uci, color, after.lines[0]?.pv ?? []),
  });

  return {
    ply: mv.ply,
    color,
    san: mv.san,
    uci,
    fenBefore: before.fen,
    fenAfter: after.fen,
    cls,
    loss,
    accuracy: moveAccuracy(loss),
    winBefore: winBest,
    winAfter,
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

/** Turn raw engine output into move classifications, accuracy and summaries. Pure and cheap: safe to re-run. */
export function buildReview(game: Pick<Game, 'moves' | 'opening'>, plies: PlyAnalysis[]): GameReview {
  const n = Math.min(game.moves.length, plies.length - 1);
  const chess = new Chess();
  const moves: MoveReview[] = [];

  for (let i = 1; i <= n; i++) {
    const legalMoves = chess.moves().length;
    const m: Move = chess.move(game.moves[i - 1]);
    const uci = m.from + m.to + (m.promotion ?? '');
    const isBook = i <= game.opening.plies;
    moves.push(reviewMove({ ply: i, san: m.san, uci, legalMoves, isBook }, plies[i - 1], plies[i]));
  }

  const slice = plies.slice(0, n + 1);
  const whiteWin = slice.map(whiteWinOfPly);
  const scores = slice.map(scoreOfPly);

  const summary = (color: 'w' | 'b'): SideSummary => {
    const mine = moves.filter((m) => m.color === color);
    const counts = emptyCounts();
    for (const m of mine) counts[m.cls]++;
    return {
      counts,
      accuracy: gameAccuracy(mine.map((m) => m.accuracy)),
    };
  };

  return { moves, scores, whiteWin, white: summary('w'), black: summary('b') };
}

/** Both sides' accuracy for a game, or undefined if the plies don't replay against the moves. */
export function reviewAccuracy(game: Pick<Game, 'moves' | 'opening'>, plies: PlyAnalysis[]): StoredReview['accuracy'] {
  try {
    const r = buildReview(game, plies);
    return { white: r.white.accuracy, black: r.black.accuracy };
  } catch {
    return undefined;
  }
}

/** The record stored in db.reviews for a finished analysis. Accuracy is computed here, once, and stored. */
export function makeStoredReview(
  game: Pick<Game, 'id' | 'moves' | 'opening'>,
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
    accuracy: reviewAccuracy(game, plies),
  };
}
