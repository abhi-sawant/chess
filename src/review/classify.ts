import type { Cls } from './types';

/** All tunable numbers live here. Losses are in win-percentage points for the mover. */
export const THRESHOLDS = {
  excellent: 2,
  good: 5,
  inaccuracy: 10,
  mistake: 20,
  /** Great: best move and the 2nd-best line is at least this much worse */
  greatGap: 12,
  /** Great/Brilliant not awarded when the mover was already this winning */
  alreadyWinning: 90,
  /** Brilliant needs a sacrifice, near-best play, and not to be losing afterwards */
  brilliantMinAfter: 45,
  brilliantMaxBefore: 85,
  /** Miss: was clearly better, then dropped a lot while not yet lost */
  missMinBefore: 60,
  missMinAfter: 35,
};

export interface ClassifyInput {
  playedUci: string;
  bestUci?: string;
  /** mover-perspective win% of the best line before the move */
  winBest: number;
  /** mover-perspective win% of the 2nd-best line before the move, if any */
  winSecond?: number;
  /** mover-perspective win% after the played move */
  winAfter: number;
  legalMoves: number;
  isBook: boolean;
  isSacrifice: boolean;
}

/**
 * The best move is the only good one: the next best is clearly worse, and the mover wasn't winning anyway. Decides the
 * Great badge and the blue best-move arrow, so the two always agree.
 */
export function isOnlyGoodMove(winBest: number, winSecond: number | undefined): boolean {
  return winSecond !== undefined && winBest - winSecond >= THRESHOLDS.greatGap && winBest < THRESHOLDS.alreadyWinning;
}

export function classify(i: ClassifyInput): { cls: Cls; loss: number } {
  const loss = Math.max(0, i.winBest - i.winAfter);
  const T = THRESHOLDS;

  if (i.legalMoves === 1) return { cls: 'forced', loss: 0 };
  if (i.isBook && loss <= T.inaccuracy) return { cls: 'book', loss };

  const isBest = i.bestUci !== undefined && i.playedUci === i.bestUci;

  if (isBest || loss <= T.excellent) {
    if (
      i.isSacrifice &&
      i.winAfter >= T.brilliantMinAfter &&
      i.winBest <= T.brilliantMaxBefore &&
      loss <= T.excellent
    ) {
      return { cls: 'brilliant', loss };
    }
    if (isBest && isOnlyGoodMove(i.winBest, i.winSecond)) return { cls: 'great', loss };
    return { cls: isBest ? 'best' : 'excellent', loss };
  }

  if (loss <= T.good) return { cls: 'good', loss };
  if (loss <= T.inaccuracy) return { cls: 'inaccuracy', loss };
  if (i.winBest >= T.missMinBefore && i.winAfter >= T.missMinAfter) return { cls: 'miss', loss };
  return { cls: loss <= T.mistake ? 'mistake' : 'blunder', loss };
}
