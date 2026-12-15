// Puzzle progress storage. The UI talks to `puzzleStore` and the hooks below only, so the IndexedDB
// implementation can later be swapped for one backed by the API server.
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { DEFAULT_GLICKO, ratePuzzle } from './glicko';
import type { Glicko, Puzzle, PuzzleAttempt, PuzzleMode, PuzzleRun, RunMode } from './types';

export interface PuzzleStore {
  profile(): Promise<Glicko>;
  saveProfile(g: Glicko): Promise<void>;
  recordAttempt(a: PuzzleAttempt): Promise<number>;
  setVote(attemptId: number, vote: 1 | -1 | undefined): Promise<void>;
  recordRun(r: PuzzleRun): Promise<number>;
  seenIds(): Promise<Set<string>>;
  attempts(opts?: { since?: string; limit?: number }): Promise<PuzzleAttempt[]>;
  runs(mode?: RunMode): Promise<PuzzleRun[]>;
  clear(): Promise<void>;
}

export const dexieStore: PuzzleStore = {
  async profile() {
    const row = await db.settings.get('puzzleRating');
    return row?.key === 'puzzleRating' ? row.value : { ...DEFAULT_GLICKO };
  },
  async saveProfile(g) {
    await db.settings.put({ key: 'puzzleRating', value: g });
  },
  recordAttempt: (a) => db.puzzleAttempts.add(a),
  async setVote(id, vote) {
    await db.puzzleAttempts.update(id, { vote });
  },
  recordRun: (r) => db.puzzleRuns.add(r),
  async seenIds() {
    return new Set((await db.puzzleAttempts.orderBy('puzzleId').uniqueKeys()) as string[]);
  },
  async attempts(o = {}) {
    let c = o.since ? db.puzzleAttempts.where('at').aboveOrEqual(o.since) : db.puzzleAttempts.orderBy('at');
    c = c.reverse();
    return o.limit ? c.limit(o.limit).toArray() : c.toArray();
  },
  async runs(mode) {
    const rows = mode ? await db.puzzleRuns.where('mode').equals(mode).toArray() : await db.puzzleRuns.toArray();
    return rows.sort((a, b) => b.at.localeCompare(a.at));
  },
  async clear() {
    await db.puzzleAttempts.clear();
    await db.puzzleRuns.clear();
    await db.settings.delete('puzzleRating');
  },
};

export const puzzleStore: PuzzleStore = dexieStore;

/** Record a finished puzzle; for rated mode also updates the rating. Returns the attempt (with id). */
export async function recordSolve(
  p: Puzzle,
  o: { mode: PuzzleMode; solved: boolean; hinted: boolean; ms: number; runId?: number },
): Promise<PuzzleAttempt> {
  const a: PuzzleAttempt = {
    puzzleId: p.id,
    at: new Date().toISOString(),
    mode: o.mode,
    solved: o.solved,
    hinted: o.hinted,
    ms: Math.round(o.ms),
    puzzleRating: p.rating,
    themes: p.themes,
    fen: p.fen,
    firstMove: p.moves[0],
    runId: o.runId,
  };
  if (o.mode === 'rated' && p.source === 'lichess') {
    const before = await puzzleStore.profile();
    const after = ratePuzzle(before, p, o.solved && !o.hinted);
    a.ratingBefore = Math.round(before.rating);
    a.ratingAfter = Math.round(after.rating);
    await puzzleStore.saveProfile(after);
  }
  a.id = await puzzleStore.recordAttempt(a);
  return a;
}

// ---- reactive hooks (undefined while loading)
export const usePuzzleProfile = () => useLiveQuery(() => puzzleStore.profile(), []);
export const useAttempts = (since?: string) => useLiveQuery(() => puzzleStore.attempts({ since }), [since]);
export const useRuns = (mode?: RunMode) => useLiveQuery(() => puzzleStore.runs(mode), [mode]);
