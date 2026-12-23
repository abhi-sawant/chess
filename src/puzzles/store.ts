// Puzzle progress storage. The UI talks to `puzzleStore` and the hooks below only, so the IndexedDB
// implementation can later be swapped for one backed by the API server.
import Dexie from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo } from 'react';
import { db, type ChessDB } from '../db/schema';
import { useNow } from '../openings/useDue';
import { addCard, addOldMisses, cardGone, countCards, dueCards, oldMisses, stopCard, updateCard } from './cards';
import { todayKey } from './daily';
import { readDays, saveDays, type DaysRead } from './days';
import { DEFAULT_GLICKO } from './glicko';
import { clearOpenPuzzles } from './openPuzzle';
import { mergedRating, rateAttempt, type GameRating } from './rating';
import { saveGuess } from './guess';
import { newSet, saveResult } from './sets';
import { saveTally } from './spot';
import type { Glicko, Puzzle, PuzzleAttempt, PuzzleMode, PuzzleRun, RunMode, SetResult } from './types';

/** Solved with a hint doesn't count as solved, but it isn't a wrong move either. */
export type AttemptResult = 'solved' | 'hint' | 'failed';
export const resultOf = (a: Pick<PuzzleAttempt, 'solved' | 'hinted'>): AttemptResult =>
  !a.solved ? 'failed' : a.hinted ? 'hint' : 'solved';

export interface HistoryFilter {
  result?: AttemptResult;
  mode?: PuzzleMode;
  theme?: string;
  /** only puzzles the user saved */
  saved?: boolean;
}

export interface PuzzleStore {
  profile(): Promise<Glicko>;
  saveProfile(g: Glicko): Promise<void>;
  isSaved(puzzleId: string): Promise<boolean>;
  /** Saves a tried puzzle (on its newest attempt), or takes it off the list. */
  setSaved(puzzleId: string, on: boolean): Promise<void>;
  /** Adds or updates a run (one row per `mode` + `at`), with the attempt that changed it. */
  saveRun(r: PuzzleRun, attempt?: PuzzleAttempt, puzzle?: Puzzle): Promise<number>;
  /** Ends the runs of a mode that were left open. */
  closeOpenRuns(mode: RunMode): Promise<void>;
  /** One run, by what identifies it. */
  run(mode: RunMode, at: string): Promise<PuzzleRun | undefined>;
  /** Today's first try at the daily puzzle (`puzzleId`: at this one, as yesterday's may end after midnight). */
  dailyAttempt(puzzleId?: string): Promise<PuzzleAttempt | undefined>;
  seenIds(): Promise<Set<string>>;
  /** Puzzles from the user's own games that were tried. */
  triedMine(): Promise<Set<string>>;
  /** Puzzles solved without a miss or a hint at least once. */
  solvedIds(): Promise<Set<string>>;
  /** Attempts, newest first: at most `limit`, read from the date index without loading the rest. */
  history(f: HistoryFilter, limit: number): Promise<PuzzleAttempt[]>;
  attempts(from: Date, to: Date): Promise<PuzzleAttempt[]>;
  /** Totals per day (days.ts); `saveDays` keeps the ones that had to be added up. */
  days(): Promise<DaysRead>;
  saveDays(r: DaysRead): Promise<void>;
  runs(mode?: RunMode): Promise<PuzzleRun[]>;
  clear(): Promise<void>;
}

export function saveRun(db: ChessDB, run: PuzzleRun, attempt?: PuzzleAttempt, puzzle?: Puzzle): Promise<number> {
  return db.transaction('rw', db.puzzleRuns, db.puzzleAttempts, db.puzzleCards, async () => {
    const old = await db.puzzleRuns
      .where('at')
      .equals(run.at)
      .filter((r) => r.mode === run.mode)
      .first();
    const row: PuzzleRun = { ...run, rev: old ? (old.rev ?? 1) + 1 : 1 };
    delete row.id;
    if (old) row.id = old.id;
    const runId = await db.puzzleRuns.put(row);
    if (attempt) {
      await db.puzzleAttempts.add({ ...attempt, runId });
      await updateCard(db, attempt, puzzle);
    }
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
      (a) =>
        a.mode === 'daily' &&
        (!puzzleId || a.puzzleId === puzzleId) &&
        // one opened yesterday and finished after midnight is yesterday's
        (a.day ?? todayKey(new Date(a.at))) === todayKey(now),
    )
    .first();
}

export async function setSaved(db: ChessDB, puzzleId: string, on: boolean): Promise<void> {
  await db.transaction('rw', db.puzzleAttempts, async () => {
    const rows = await db.puzzleAttempts.where('puzzleId').equals(puzzleId).sortBy('at');
    const changed = on ? rows.slice(-1) : rows.filter((a) => a.vote === 1);
    for (const a of changed) await db.puzzleAttempts.update(a.id!, { vote: on ? 1 : undefined });
  });
}

export function history(db: ChessDB, f: HistoryFilter, limit: number): Promise<PuzzleAttempt[]> {
  const { minKey, maxKey } = Dexie;
  const rows = f.saved
    ? db.puzzleAttempts.where('[vote+at]').between([1, minKey], [1, maxKey])
    : f.mode
      ? db.puzzleAttempts.where('[mode+at]').between([f.mode, minKey], [f.mode, maxKey])
      : db.puzzleAttempts.orderBy('at');
  return rows
    .reverse()
    .filter(
      (a) =>
        (!f.mode || a.mode === f.mode) &&
        (!f.result || resultOf(a) === f.result) &&
        (!f.theme || a.themes.includes(f.theme)),
    )
    .limit(limit)
    .toArray();
}

const profileOf = async (db: ChessDB): Promise<Glicko> => {
  const row = await db.settings.get('puzzleRating');
  return row?.key === 'puzzleRating' ? row.value : { ...DEFAULT_GLICKO };
};

const ratedAttempts = (db: ChessDB) =>
  db.puzzleAttempts.where('[mode+at]').between(['rated', Dexie.minKey], ['rated', Dexie.maxKey]);

/**
 * After attempts arrived from another device or a backup: rebuilds the rating when both sides had solved puzzles
 * without the other's (rating.ts). True when it changed.
 */
export function settleRating(db: ChessDB): Promise<boolean> {
  return db.transaction('rw', db.puzzleAttempts, db.settings, async () => {
    const merged = mergedRating(await ratedAttempts(db).toArray());
    if (!merged) return false;
    const now = await profileOf(db);
    // some of the attempts it is built on are not here (yet): it knows more than they do
    if (now.games > merged.games) return false;
    if (now.games === merged.games && Math.abs(now.rating - merged.rating) < 0.01) return false;
    await db.settings.put({ key: 'puzzleRating', value: merged });
    return true;
  });
}

/**
 * Stores a finished puzzle; a rated one also moves the rating, and a missed one comes back (cards.ts). Returns the
 * attempt (with id).
 */
export function addSolve(db: ChessDB, a: PuzzleAttempt, puzzle?: Puzzle): Promise<PuzzleAttempt> {
  return db.transaction('rw', db.puzzleAttempts, db.puzzleCards, db.settings, async () => {
    if (a.mode === 'rated') {
      const before = await profileOf(db);
      const after = rateAttempt(before, a, (await ratedAttempts(db).last())?.at);
      a = {
        ...a,
        ratingBefore: Math.round(before.rating),
        ratingAfter: Math.round(after.rating),
        glicko: after,
      };
      await db.settings.put({ key: 'puzzleRating', value: after });
    }
    // a set comes back as a whole
    if (a.mode !== 'set') await updateCard(db, a, puzzle);
    return { ...a, id: await db.puzzleAttempts.add(a) };
  });
}

/** The newest rated game's rating, from the time control closest to solving puzzles that has one. */
export async function gameRating(db: ChessDB): Promise<GameRating | undefined> {
  for (const timeClass of ['rapid', 'blitz', 'bullet', 'daily'] as const) {
    const g = await db.gameFacts
      .where('[timeClass+playedAt]')
      .between([timeClass, Dexie.minKey], [timeClass, Dexie.maxKey])
      .reverse()
      .filter((f) => !!f.myResult && !!f.myRating && f.rated !== false && f.platform !== 'other')
      .first();
    if (g) return { platform: g.platform, timeClass, rating: g.ratingAfter ?? g.myRating! };
  }
  return undefined;
}

export const dexieStore: PuzzleStore = {
  profile: () => profileOf(db),
  async saveProfile(g) {
    await db.settings.put({ key: 'puzzleRating', value: g });
  },
  isSaved: async (puzzleId) =>
    (await db.puzzleAttempts
      .where('puzzleId')
      .equals(puzzleId)
      .filter((a) => a.vote === 1)
      .count()) > 0,
  setSaved: (puzzleId, on) => setSaved(db, puzzleId, on),
  saveRun: (r, attempt, puzzle) => saveRun(db, r, attempt, puzzle),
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
  async solvedIds() {
    const ids = new Set<string>();
    await db.puzzleAttempts.each((a) => {
      if (resultOf(a) === 'solved') ids.add(a.puzzleId);
    });
    return ids;
  },
  history: (f, limit) => history(db, f, limit),
  attempts: (from, to) =>
    db.puzzleAttempts.where('at').between(from.toISOString(), to.toISOString(), true, false).toArray(),
  days: () => readDays(db),
  saveDays: (r) => saveDays(db, r),
  async runs(mode) {
    const rows = mode ? await db.puzzleRuns.where('mode').equals(mode).toArray() : await db.puzzleRuns.toArray();
    return rows.sort((a, b) => b.at.localeCompare(a.at));
  },
  async clear() {
    await db.puzzleAttempts.clear();
    await db.puzzleRuns.clear();
    await db.puzzleDays.clear();
    await db.puzzleCards.clear();
    await db.puzzleSets.clear();
    clearOpenPuzzles();
    saveGuess(undefined);
    saveTally(undefined);
    await db.settings.delete('puzzleRating');
  },
};

export const puzzleStore: PuzzleStore = dexieStore;

export function recordSolve(
  p: Puzzle,
  o: { mode: PuzzleMode; solved: boolean; hinted: boolean; ms: number; weight?: number; day?: string },
): Promise<PuzzleAttempt> {
  const mode = o.mode === 'rated' && p.source !== 'lichess' ? 'casual' : o.mode;
  const attempt: PuzzleAttempt = {
    puzzleId: p.id,
    at: new Date().toISOString(),
    mode,
    solved: o.solved,
    hinted: o.hinted,
    ms: Math.round(o.ms),
    puzzleRating: p.rating,
    themes: p.themes,
    fen: p.fen,
    firstMove: p.moves[0],
    moves: p.moves.join(' '),
    ...(mode === 'rated' && { puzzleRd: p.rd, weight: o.weight }),
    ...(o.day && { day: o.day }),
  };
  return addSolve(db, attempt, p);
}

// ---- reactive hooks (undefined while loading)
export const usePuzzleProfile = () => useLiveQuery(() => puzzleStore.profile(), []);

/** Totals per day, oldest first. */
export function usePuzzleDays() {
  const read = useLiveQuery(() => puzzleStore.days(), []);
  useEffect(() => {
    if (read && (read.fresh.length || read.gone.length)) void puzzleStore.saveDays(read);
  }, [read]);
  return read?.days;
}

export const useHistory = ({ result, mode, theme, saved }: HistoryFilter, limit: number) =>
  useLiveQuery(() => puzzleStore.history({ result, mode, theme, saved }, limit), [result, mode, theme, saved, limit]);
/** The attempts of one local day (YYYY-MM-DD). */
export function useDayAttempts(day: string | undefined) {
  const from = useMemo(() => day && new Date(`${day}T00:00:00`), [day]);
  return useLiveQuery(async () => {
    if (!from) return [];
    return puzzleStore.attempts(from, new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1));
  }, [from]);
}
export const useSavedPuzzle = (puzzleId: string) => useLiveQuery(() => puzzleStore.isSaved(puzzleId), [puzzleId]);
/** `on`: only needed while the player has no puzzle rating. */
export const useGameRating = (on: boolean) => useLiveQuery(async () => (on ? gameRating(db) : undefined), [on]);
export const useDailyAttempt = () => useLiveQuery(() => puzzleStore.dailyAttempt(), []);
export const useTriedMine = () => useLiveQuery(() => puzzleStore.triedMine(), []);
/** How many missed puzzles are due, on repeat and known, renewed every minute. */
export function useCardCounts() {
  const now = useNow();
  // a card may have come due since the last tick
  return useLiveQuery(() => countCards(db, new Date(Math.max(now.getTime(), Date.now()))), [now]);
}
/** How many puzzles were missed before there were cards and can be put on repeat. */
export const useOldMisses = (on = true) =>
  useLiveQuery(async () => (on ? (await oldMisses(db)).length : undefined), [on]);
export const usePuzzleCard = (puzzleId: string) => useLiveQuery(() => db.puzzleCards.get(puzzleId), [puzzleId]);
export const startOldMisses = () => addOldMisses(db);
export const stopRepeating = (puzzleId: string) => stopCard(db, puzzleId);
export const puzzleGone = (puzzleId: string) => cardGone(db, puzzleId);
export const repeatPuzzle = (puzzleId: string, rating: number) => addCard(db, puzzleId, rating);
/** Newest first. */
export const useSets = () =>
  useLiveQuery(async () => (await db.puzzleSets.orderBy('createdAt').toArray()).reverse(), []);
/** null when there is no such set */
export const useSet = (id: string) => useLiveQuery(async () => (await db.puzzleSets.get(id)) ?? null, [id]);
export async function createSet(puzzles: Puzzle[], angle: string, target: number): Promise<string> {
  return db.puzzleSets.add(newSet(puzzles, angle, target));
}
export const deleteSet = (id: string) => db.puzzleSets.delete(id);
export const saveSetResult = (id: string, cycle: number, puzzleId: string, r: Partial<SetResult>) =>
  saveResult(db, id, cycle, puzzleId, r);
/** The puzzles to review now, the longest waiting first. */
export const dueNow = (limit: number) => dueCards(db, limit);
/** null when there is no such run */
export const useRun = (mode?: RunMode, at?: string) =>
  useLiveQuery(async () => (mode && at ? ((await puzzleStore.run(mode, at)) ?? null) : null), [mode, at]);
export const useRuns = (mode?: RunMode) => useLiveQuery(() => puzzleStore.runs(mode), [mode]);
