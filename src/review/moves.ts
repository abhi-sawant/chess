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

/** White's win% where the game is over on the board: 100 or 0 after mate, 50 after stalemate or with too few pieces. */
export function endedWhiteWin(fen: string): number | undefined {
  let c: Chess;
  try {
    c = new Chess(fen);
  } catch {
    return undefined;
  }
  if (c.isCheckmate()) return c.turn() === 'w' ? 0 : 100;
  return c.isStalemate() || c.isInsufficientMaterial() ? 50 : undefined;
}

/**
 * The last position of a game drawn by repetition or the fifty-move rule, as a draw: the engine only saw the position,
 * so it evaluated it as if the game went on. `chess` stands after the last move with all moves replayed.
 */
export function withDrawnEnd(chess: Chess, result: string | undefined, last: PlyAnalysis): PlyAnalysis {
  if (last.terminalWhiteWin !== undefined || !drawnByRule(chess, result)) return last;
  return { fen: last.fen, lines: [], terminalWhiteWin: 50 };
}

/** A game that was lost after a repetition nobody claimed did not end in it. */
const drawnByRule = (chess: Chess, result: string | undefined) =>
  result !== '1-0' && result !== '0-1' && (chess.isThreefoldRepetition() || chess.isDrawByFiftyMoves());

/** Did the game end in a draw by repetition or the fifty-move rule? The position alone doesn't tell. */
export function endedByRule(moves: string[], result: string | undefined): boolean {
  const chess = new Chess();
  try {
    for (const san of moves) chess.move(san);
  } catch {
    return false;
  }
  return drawnByRule(chess, result);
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
