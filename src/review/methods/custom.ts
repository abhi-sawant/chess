import { gameAccuracy, moveAccuracy } from '../accuracy';
import { classify } from '../classify';
import { isSacrifice, moveWins } from '../moves';
import { detectPhases, phaseOf } from '../phases';
import { acplOf } from '../rating';
import type { Phase } from '../types';
import { moverPct, winPct } from '../winProbability';
import type { JudgedMove, MethodSummary, MoveInput, MoveJudgement, ReviewScorer } from './types';

/**
 * The app's original method: losses against the best line at the same depth, a steep per-move curve and a plain mean
 * (see accuracy.ts and classify.ts). Reviews made before there was a choice of method use it.
 */

export function judgeCustom(m: MoveInput): MoveJudgement {
  const { before, after, uci, color } = m;
  const second = before.lines[1];
  const { bestUci, winBest, winAfter } = moveWins(before, after, uci, color);
  const { cls, loss } = classify({
    playedUci: uci,
    bestUci,
    winBest,
    winSecond: second ? moverPct(winPct(second), color) : undefined,
    winAfter,
    legalMoves: m.legalMoves,
    isBook: m.isBook,
    isSacrifice: isSacrifice(before.fen, uci, color, after.lines[0]?.pv ?? []),
  });
  return { cls, loss, accuracy: moveAccuracy(loss), winBefore: winBest, winAfter };
}

/** Phases from the app's own division, accuracy per phase with `aggregate` over the side's moves in it. */
export function phaseSummary(
  moves: JudgedMove[],
  plies: { fen: string }[],
  bookPlies: number,
  aggregate: (moves: JudgedMove[]) => number,
): Pick<MethodSummary, 'phases' | 'phaseAccuracy'> {
  const phases = detectPhases(
    plies.map((p) => p.fen),
    bookPlies,
  );
  const of = (phase: Phase, c: 'w' | 'b') => {
    const mine = moves.filter((m) => m.color === c && phaseOf(m.ply, phases) === phase);
    return mine.length ? aggregate(mine) : null;
  };
  const both = (phase: Phase) => ({ w: of(phase, 'w'), b: of(phase, 'b') });
  return {
    phases,
    phaseAccuracy: { opening: both('opening'), middlegame: both('middlegame'), endgame: both('endgame') },
  };
}

const mean = (moves: JudgedMove[]) => gameAccuracy(moves.map((m) => m.accuracy));

export const customScorer: ReviewScorer = {
  judge: judgeCustom,
  summarize(moves, plies, bookPlies) {
    return {
      accuracy: {
        w: mean(moves.filter((m) => m.color === 'w')),
        b: mean(moves.filter((m) => m.color === 'b')),
      },
      ...phaseSummary(moves, plies, bookPlies, mean),
      acpl: { w: acplOf(moves, 'w'), b: acplOf(moves, 'b') },
    };
  },
};
