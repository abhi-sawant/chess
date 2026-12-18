import { Chess } from 'chess.js';
import type { PlyAnalysis } from './types';
import { moverPct, whiteWinOfPly, winPct } from './winProbability';

/** Board helpers shared by the review methods and the review UI. */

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
 * `afterPv` is the engine's line from the resulting position (opponent to move).
 */
export function isSacrifice(fenBefore: string, uci: string, mover: 'w' | 'b', afterPv: string[]): boolean {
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
