// Asking the engine about a move in a puzzle from the user's own game that the review has no line for, as "Learn from
// your mistakes" does (review/retry.ts).
import { Chess } from 'chess.js';
import { endedWhiteWin } from '../review/moves';
import { judgeByWin, type Verdict } from '../review/retry';
import type { Score } from '../review/types';
import { moverPct, winPct } from '../review/winProbability';
import { storedVerdict, type SolveState } from './solve';

/** The engine's score of a position, or nothing when it gave none. */
export type Probe = (fen: string, depth?: number) => Promise<Score | undefined>;
const DEPTH = 14;

/** Is only the engine able to say whether this move is good enough? */
export function needsEngine(s: SolveState, uci: string): boolean {
  if (uci === s.puzzle.moves[s.ply] || storedVerdict(s, uci) !== 'unknown') return false;
  const c = new Chess(s.fen);
  try {
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return false;
  }
  return !c.isCheckmate();
}

/**
 * Compared with the best line of the first position, also later in the line: there both sides played their best moves,
 * so it is still worth the same. 'unknown' when the engine fails: a move is never called wrong because of that.
 */
export async function askEngine(s: SolveState, uci: string, probe: Probe): Promise<Verdict> {
  const win = s.puzzle.judged?.win;
  if (win === undefined) return 'unknown';
  try {
    const c = new Chess(s.fen);
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    const ended = endedWhiteWin(c.fen()); // the engine has no line for a finished game
    if (ended !== undefined) return judgeByWin(win, moverPct(ended, s.color));
    const score = await probe(c.fen(), DEPTH);
    return score ? judgeByWin(win, moverPct(winPct(score), s.color)) : 'unknown';
  } catch {
    return 'unknown';
  }
}
