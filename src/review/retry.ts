import { THRESHOLDS } from './classify';
import type { GameReview, MoveReview } from './types';
import { moverPct, winPct } from './winProbability';

const RETRY = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);

/** Your errors, in game order. */
export function retryList(review: GameReview, color: 'w' | 'b'): MoveReview[] {
  return review.moves.filter((m) => m.color === color && RETRY.has(m.cls) && m.bestUci);
}

export type Verdict = 'best' | 'good' | 'bad' | 'unknown';

/** Judge a retry attempt from the stored MultiPV lines; 'unknown' means the engine must be asked. */
export function judgeAttempt(m: MoveReview, uci: string): Verdict {
  if (uci === m.bestUci) return 'best';
  if (uci === m.uci) return 'bad';
  const alt = m.alternatives.find((a) => a.uci === uci);
  if (!alt) return 'unknown';
  return judgeByWin(m.winBefore, moverPct(winPct(alt.score), m.color));
}

/** mover-perspective win% of best line vs the attempt */
export function judgeByWin(winBest: number, winAttempt: number): Exclude<Verdict, 'unknown'> {
  const loss = winBest - winAttempt;
  if (loss <= THRESHOLDS.excellent) return 'best';
  return loss <= THRESHOLDS.good ? 'good' : 'bad';
}
