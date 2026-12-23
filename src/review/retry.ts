import { THRESHOLDS } from './classify';
import { ERROR_CLS, type GameReview, type MoveReview } from './types';
import { moverPct, winPct } from './winProbability';

/** Your errors, in game order. */
export function retryList(review: GameReview, color: 'w' | 'b'): MoveReview[] {
  return review.moves.filter((m) => m.color === color && ERROR_CLS.has(m.cls) && m.bestUci);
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

/** solved: found it alone; helped: the solution was shown; failed: tried and not found; skipped: passed over */
export type RetryResult = 'solved' | 'helped' | 'failed' | 'skipped';

/**
 * The result of one mistake after another event on it. A wrong try or a skip can still be made good; once the solution
 * was shown it stays that way.
 */
export function nextResult(old: RetryResult | undefined, event: 'right' | 'wrong' | 'shown' | 'passed'): RetryResult {
  if (old === 'solved' || old === 'helped') return old;
  if (event === 'right') return 'solved';
  if (event === 'shown') return 'helped';
  return event === 'wrong' ? 'failed' : (old ?? 'skipped');
}

export interface RetryTally {
  solved: number;
  helped: number;
  /** passed over, given up on, or before the one the round started from */
  skipped: number;
  /** worth another try: everything not solved alone */
  missed: MoveReview[];
}

/** What the card at the end of a round says. */
export function retryTally(list: MoveReview[], results: Record<number, RetryResult>): RetryTally {
  const count = (r: RetryResult) => list.filter((m) => results[m.ply] === r).length;
  const solved = count('solved');
  const helped = count('helped');
  return {
    solved,
    helped,
    skipped: list.length - solved - helped,
    missed: list.filter((m) => results[m.ply] !== 'solved'),
  };
}

/** mover-perspective win% of best line vs the attempt */
export function judgeByWin(winBest: number, winAttempt: number): Exclude<Verdict, 'unknown'> {
  const loss = winBest - winAttempt;
  if (loss <= THRESHOLDS.excellent) return 'best';
  return loss <= THRESHOLDS.good ? 'good' : 'bad';
}
