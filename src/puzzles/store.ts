// Puzzle progress storage. The UI talks to `puzzleStore` and the hooks below only, so the IndexedDB
// implementation can later be swapped for one backed by the API server.
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type ChessDB } from '../db/schema';
import { DEFAULT_GLICKO, ratePuzzle } from './glicko';
import { todayKey } from './daily';
import type { Glicko, Puzzle, PuzzleAttempt, PuzzleMode, PuzzleRun, RunMode } from './types';

export interface PuzzleStore {
  profile(): Promise<Glicko>;
  saveProfile(g: Glicko): Promise<void>;
  recordAttempt(a: PuzzleAttempt): Promise<number>;
  setVote(attemptId: number, vote: 1 | -1 | undefined): Promise<void>;
  /** Adds or updates a run (one row per `mode` + `at`), with the attempt that changed it. */
  saveRun(r: PuzzleRun, attempt?: PuzzleAttempt): Promise<number>;
  /** Ends the runs of a mode that were left open. */
  closeOpenRuns(mode: RunMode): Promise<void>;
  /** One run, by what identifies it. */
  run(mode: RunMode, at: string): Promise<PuzzleRun | undefined>;
  /** Today's first try at the daily puzzle (`puzzleId`: at this one, as yesterday's may end after midnight). */
  dailyAttempt(puzzleId?: string): Promise<PuzzleAttempt | undefined>;
  seenIds(): Promise<Set<string>>;
  /** Puzzles from the user's own games that were tried. */
  triedMine(): Promise<Set<string>>;
  attempts(opts?: { since?: string; limit?: number }): Promise<PuzzleAttempt[]>;
  runs(mode?: RunMode): Promise<PuzzleRun[]>;
  clear(): Promise<void>;
}

export function saveRun(db: ChessDB, run: PuzzleRun, attempt?: PuzzleAttempt): Promise<number> {
  return db.transaction('rw', db.puzzleRuns, db.puzzleAttempts, async () => {
    const old = await db.puzzleRuns
      .where('at')
      .equals(run.at)
      .filter((r) => r.mode === run.mode)
      .first();
    const row: PuzzleRun = { ...run, rev: old ? (old.rev ?? 1) + 1 : 1 };
    delete row.id;
    if (old) row.id = old.id;
    const runId = await db.puzzleRuns.put(row);
    if (attempt) await db.puzzleAttempts.add({ ...attempt, runId });
    return runId;
  });
}

export async function closeOpenRuns(db: ChessDB, mode: RunMode): Promise<void> {
  const open = await db.puzzleRuns
    .where('mode')
    .equals(mode)
    .filter((r) => Boolean(r.open))
    .toArray();
  for (const { open: _o, current: _c, ...r } of open) await saveRun(db, r);
}

/** Attempts are stamped in UTC, the daily puzzle changes at local midnight. */
export async function dailyAttempt(
  db: ChessDB,
  now = new Date(),
  puzzleId?: string,
): Promise<PuzzleAttempt | undefined> {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return db.puzzleAttempts
    .where('at')
    .aboveOrEqual(midnight.toISOString())
    .filter(
      (a) => a.mode === 'daily' && (!puzzleId || a.puzzleId === puzzleId) && todayKey(new Date(a.at)) === todayKey(now),
    )
    .first();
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
  saveRun: (r, attempt) => saveRun(db, r, attempt),
  closeOpenRuns: (mode) => closeOpenRuns(db, mode),
  run: (mode, at) =>
    db.puzzleRuns
      .where('at')
      .equals(at)
      .filter((r) => r.mode === mode)
      .first(),
  dailyAttempt: (puzzleId) => dailyAttempt(db, new Date(), puzzleId),
  async triedMine() {
    return new Set((await db.puzzleAttempts.where('puzzleId').startsWith('g-').uniqueKeys()) as string[]);
  },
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
    moves: p.moves.join(' '),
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
export const useDailyAttempt = () => useLiveQuery(() => puzzleStore.dailyAttempt(), []);
export const useTriedMine = () => useLiveQuery(() => puzzleStore.triedMine(), []);
/** null when there is no such run */
export const useRun = (mode?: RunMode, at?: string) =>
  useLiveQuery(async () => (mode && at ? ((await puzzleStore.run(mode, at)) ?? null) : null), [mode, at]);
export const useRuns = (mode?: RunMode) => useLiveQuery(() => puzzleStore.runs(mode), [mode]);
