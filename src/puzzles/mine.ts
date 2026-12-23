// Choosing among the puzzles made from the user's own games (fromGames.ts builds them, in the worker).
import type { Puzzle } from './types';

/** How many of the newest reviewed games feed these puzzles. */
export const MY_PUZZLE_GAMES = 300;

export interface MineFilter {
  kind: 'all' | 'blunder' | 'mistake' | 'miss';
  phase: 'all' | 'opening' | 'middlegame' | 'endgame';
}

/** Every own-game puzzle is tagged with its kind of error and its game phase. */
export const fitsMine = (p: Puzzle, f: MineFilter) =>
  (f.kind === 'all' || p.themes.includes(f.kind)) && (f.phase === 'all' || p.themes.includes(f.phase));

/** Puzzles from this many games back are held off, so one position doesn't give away the next. */
export const APART = 5;

/**
 * The next one: at random, not tried yet, and from another game than the last few (`recent`, game ids). When all were
 * tried it starts over, without repeating the puzzle just played.
 */
export function pickMine(
  puzzles: Puzzle[],
  o: { tried: ReadonlySet<string>; recent: readonly (string | undefined)[]; last?: string; rand?: () => number },
): Puzzle | undefined {
  const first = (...tests: ((p: Puzzle) => boolean)[]) => {
    for (const t of tests) {
      const left = puzzles.filter(t);
      if (left.length) return left;
    }
    return puzzles;
  };
  const fresh = (p: Puzzle) => !o.tried.has(p.id);
  const apart = (p: Puzzle) => !o.recent.includes(p.gameId);
  const pool = first(
    (p) => fresh(p) && apart(p),
    fresh,
    apart,
    (p) => p.id !== o.last,
  );
  return pool[Math.floor((o.rand ?? Math.random)() * pool.length)];
}
