import type { Phase, PlyAnalysis } from '../types';
import {
  forcedCp,
  lichessAcpl,
  lichessDivision,
  lichessJudgement,
  lichessMoveAccuracy,
  lichessMoveScores,
  lichessPhaseAccuracies,
  lichessSideAccuracy,
  lichessWinPct,
  type LichessEval,
} from './lichess';
import type { MoveInput, MoveJudgement, ReviewScorer } from './types';

/** The lichess method over the app's stored analysis: one eval per position, from its best line. */

export function lichessEvalOf(p: PlyAnalysis): LichessEval | null {
  if (p.terminalWhiteWin !== undefined) {
    return { over: p.terminalWhiteWin === 100 ? 'w' : p.terminalWhiteWin === 0 ? 'b' : 'draw' };
  }
  const l = p.lines[0];
  if (!l) return null;
  if (l.mate !== undefined) return { mate: l.mate };
  return { cp: l.cp ?? 0 };
}

export function judgeLichess(m: MoveInput): MoveJudgement {
  const white = m.color === 'w';
  const before = lichessEvalOf(m.before);
  const after = lichessEvalOf(m.after);
  const pct = (e: LichessEval | null) => {
    const cp = forcedCp(e);
    const w = cp === null ? 50 : lichessWinPct(cp);
    return white ? w : 100 - w;
  };
  const winBefore = pct(before);
  const winAfter = pct(after);
  const verdict = lichessJudgement(before, after, white, m.uci, m.before.lines[0]?.pv[0]);
  return {
    cls: verdict ?? 'none',
    loss: Math.max(0, winBefore - winAfter),
    accuracy: lichessMoveAccuracy(winBefore, winAfter),
    winBefore,
    winAfter,
  };
}

const orFull = (x: number | null) => x ?? 100;

export const lichessScorer: ReviewScorer = {
  judge: judgeLichess,
  summarize(moves, plies) {
    const cps = plies.map((p) => forcedCp(lichessEvalOf(p)));
    const scores = lichessMoveScores(cps, true);
    const division = lichessDivision(plies.map((p) => p.fen));
    const byPhase = lichessPhaseAccuracies(cps, division);
    const phase = (k: Phase) => ({ w: byPhase[k]?.white ?? null, b: byPhase[k]?.black ?? null });
    return {
      accuracy: {
        w: orFull(lichessSideAccuracy(scores.filter((s) => s.white))),
        b: orFull(lichessSideAccuracy(scores.filter((s) => !s.white))),
      },
      // a move belongs to the phase of the position it lands on, as in lichess's phase accuracy
      phases: { middlegame: division.middle, endgame: division.end },
      phaseAccuracy: { opening: phase('opening'), middlegame: phase('middlegame'), endgame: phase('endgame') },
      acpl: {
        w: lichessAcpl(cps, true) ?? 0,
        b: lichessAcpl(cps, false) ?? 0,
      },
    };
  },
};
