// Puzzle solving state machine. moves[0] is the opponent's setup move; the solver plays moves[1], [3], ...
// and the opponent's replies moves[2], [4], ... are played back automatically.
// Like lichess, any move that checkmates is accepted.
import { Chess } from 'chess.js';
import type { Verdict } from '../review/retry';
import type { Puzzle } from './types';

export interface SolveState {
  puzzle: Puzzle;
  /** current position */
  fen: string;
  /** index into puzzle.moves of the next move to be played */
  ply: number;
  /** solver's colour */
  color: 'w' | 'b';
  status: 'play' | 'wrong' | 'solved';
  /** opponent reply waiting to be played (after a correct, non-final move) */
  pending?: string;
  /** last move on the board, for highlighting */
  last?: string;
  /** made a mistake at some point (a retry after a mistake is no longer a clean solve) */
  failed: boolean;
  /** the first mistake: the move, and the index in puzzle.moves it was played at */
  wrong?: { ply: number; uci: string };
  /** solved with another move than the line's, at this index. `good`: a good one, but the line's is stronger */
  other?: { ply: number; uci: string; good: boolean };
}

const move = (c: Chess, uci: string) =>
  c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined });

/** Position before the setup move, the setup move, and the position the solver sees. */
export function startSolve(puzzle: Puzzle): SolveState {
  const c = new Chess(puzzle.fen);
  move(c, puzzle.moves[0]);
  return { puzzle, fen: c.fen(), ply: 1, color: c.turn(), status: 'play', last: puzzle.moves[0], failed: false };
}

/** `unknown`: the engine was asked about the move and gave no answer, so it counts for nothing */
export type MoveResult = 'correct' | 'solved' | 'wrong' | 'unknown';

/** What the puzzle itself says about a move that isn't in its line; 'unknown' means the engine can be asked (judge.ts). */
export function storedVerdict(s: SolveState, uci: string): Verdict {
  const { alsoOk = [], judged, moves } = s.puzzle;
  if (s.ply >= moves.length - 1 && alsoOk.includes(uci)) return 'best';
  if (!judged) return 'bad';
  if (s.ply > 1) return 'unknown';
  return judged.good.includes(uci) ? 'good' : judged.bad.includes(uci) ? 'bad' : 'unknown';
}

/**
 * `verdict`: the engine's, about a move that `storedVerdict` doesn't know. A good move that isn't the line's ends the
 * puzzle, as the line doesn't go on from there.
 */
export function playMove(
  s: SolveState,
  uci: string,
  verdict: Verdict = storedVerdict(s, uci),
): { state: SolveState; result: MoveResult } {
  if (s.status !== 'play' || s.pending) return { state: s, result: 'wrong' };
  const expected = s.puzzle.moves[s.ply];
  const isLast = s.ply >= s.puzzle.moves.length - 1;
  const c = new Chess(s.fen);
  try {
    move(c, uci);
  } catch {
    return { state: s, result: 'wrong' };
  }
  const right = uci === expected;
  const good = verdict === 'best' || verdict === 'good';
  if (!right && !c.isCheckmate() && !good) {
    if (verdict === 'unknown') return { state: s, result: 'unknown' };
    return {
      state: { ...s, status: 'wrong', failed: true, wrong: s.wrong ?? { ply: s.ply, uci } },
      result: 'wrong',
    };
  }
  if (isLast || !right || c.isCheckmate()) {
    return {
      state: {
        ...s,
        fen: c.fen(),
        ply: s.puzzle.moves.length,
        status: 'solved',
        last: uci,
        pending: undefined,
        ...(!right && { other: { ply: s.ply, uci, good: verdict === 'good' && !c.isCheckmate() } }),
      },
      result: 'solved',
    };
  }
  return {
    state: { ...s, fen: c.fen(), ply: s.ply + 1, last: uci, pending: s.puzzle.moves[s.ply + 1] },
    result: 'correct',
  };
}

/** Play the opponent's reply. */
export function playReply(s: SolveState): SolveState {
  if (!s.pending) return s;
  const c = new Chess(s.fen);
  move(c, s.pending);
  return { ...s, fen: c.fen(), ply: s.ply + 1, last: s.pending, pending: undefined };
}

/** After a wrong move: back to the position before it, to try again. */
export function retry(s: SolveState): SolveState {
  return s.status === 'wrong' ? { ...s, status: 'play' } : s;
}

/** The move the solver should play now. */
export const expectedMove = (s: SolveState) => (s.status === 'solved' ? undefined : s.puzzle.moves[s.ply]);

/** Every position of the full solution line, for "view solution" playback. */
export function solutionFens(p: Puzzle): { fen: string; uci: string; san: string }[] {
  const c = new Chess(p.fen);
  return p.moves.map((u) => {
    const m = move(c, u);
    return { fen: c.fen(), uci: u, san: m.san };
  });
}

/** A puzzle that is over, at the end of its line. */
export function finishedState(puzzle: Puzzle, failed: boolean): SolveState {
  const line = solutionFens(puzzle);
  const end = line[line.length - 1];
  return { ...startSolve(puzzle), fen: end.fen, ply: line.length, status: 'solved', last: end.uci, failed };
}

/** Solve to the end: shows the whole line, marks it as failed. */
export const giveUp = (s: SolveState): SolveState => ({ ...finishedState(s.puzzle, true), wrong: s.wrong });
