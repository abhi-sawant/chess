// Puzzle sets: the same puzzles in the same order, gone through again and again, each cycle with its time and accuracy.
import type { ChessDB } from '../db/schema';
import type { Puzzle, PuzzleSet, SetCycle, SetResult } from './types';

export const SET_SIZES = [20, 50, 100, 200] as const;

export const newSet = (puzzles: Puzzle[], angle: string, target: number, now = new Date()): PuzzleSet => ({
  id: `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  angle,
  target,
  createdAt: now.toISOString(),
  updatedAt: now.toISOString(),
  puzzles,
  cycles: [],
});

const cycleDone = (s: PuzzleSet, c: SetCycle) => c.results.length >= s.puzzles.length;

/** The cycle that is not finished yet, if one was started. */
export function openCycle(s: PuzzleSet): SetCycle | undefined {
  const last = s.cycles.at(-1);
  return last && !cycleDone(s, last) ? last : undefined;
}

/** The puzzles still to play in the cycle that is open, or all of them when the next one starts. */
export const leftInCycle = (s: PuzzleSet): Puzzle[] => s.puzzles.slice(openCycle(s)?.results.length ?? 0);

/** Puzzles are played in order, so this is how far the set has got: two copies of it are told apart by it. */
export const played = (s: PuzzleSet): number => s.cycles.reduce((n, c) => n + c.results.length, 0);

/**
 * The set after a puzzle was played in cycle `cycle` (0 = the first one). A miss counts at once, and its time is
 * corrected when the puzzle is over (`ms` alone).
 */
export function withResult(
  s: PuzzleSet,
  cycle: number,
  id: string,
  r: Partial<SetResult>,
  now = new Date(),
): PuzzleSet {
  const i = s.puzzles.findIndex((p) => p.id === id);
  const cycles = s.cycles.slice();
  const c: SetCycle = cycles[cycle] ?? { at: now.toISOString(), results: [] };
  // not the next puzzle of this cycle: it was played further in another tab or on another device
  if (i < 0 || cycle > cycles.length || i > c.results.length) return s;
  const old = c.results[i];
  if (!old && r.ok === undefined) return s;
  const results = c.results.slice();
  results[i] = { ok: old ? old.ok : r.ok!, ms: Math.round(r.ms ?? old?.ms ?? 0) };
  cycles[cycle] = { ...c, results };
  return { ...s, cycles, updatedAt: now.toISOString() };
}

export interface CycleStats {
  played: number;
  solved: number;
  /** solved cleanly, in whole percent of those played */
  pct: number;
  ms: number;
  done: boolean;
}

export function cycleStats(s: PuzzleSet, c: SetCycle): CycleStats {
  const n = c.results.length;
  const solved = c.results.filter((r) => r.ok).length;
  return {
    played: n,
    solved,
    pct: n ? Math.round((solved / n) * 100) : 0,
    ms: c.results.reduce((t, r) => t + r.ms, 0),
    done: cycleDone(s, c),
  };
}

/** Both devices played on: the copy that got further, or of two equal ones the one changed last. */
export const furtherSet = (a: PuzzleSet, b: PuzzleSet): 'a' | 'b' => {
  const d = played(a) - played(b);
  return d > 0 || (d === 0 && a.updatedAt > b.updatedAt) ? 'a' : 'b';
};

export function saveResult(db: ChessDB, id: string, cycle: number, puzzleId: string, r: Partial<SetResult>) {
  return db.transaction('rw', db.puzzleSets, async () => {
    const set = await db.puzzleSets.get(id);
    const next = set && withResult(set, cycle, puzzleId, r);
    if (next && next !== set) await db.puzzleSets.put(next);
  });
}
