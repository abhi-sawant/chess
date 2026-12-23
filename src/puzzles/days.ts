// Small totals per day of puzzle attempts (table `puzzleDays`, derived and local only), so the dashboard and the theme
// pages don't load every attempt ever made. Nothing has to keep them up to date: a day whose attempts changed (by
// solving, syncing, restoring) no longer matches its stamp and is added up again the next time it is read.
import type { ChessDB } from '../db/schema';
import { todayKey } from './daily';
import { DEFAULT_GLICKO } from './glicko';
import { addAttempt, noTotals, type PuzzleTotals } from './stats';

export interface PuzzleDay {
  /** local day, YYYY-MM-DD */
  day: string;
  /** which attempts it counts: how many, and the sum of their ids */
  stamp: string;
  all: PuzzleTotals;
  rated: PuzzleTotals;
  /** your rating before the first and after the last rated puzzle of the day */
  before?: number;
  after?: number;
}

export interface DaysRead {
  /** oldest first */
  days: PuzzleDay[];
  /** rows to store and to delete (`saveDays`): a live query can't write */
  fresh: PuzzleDay[];
  gone: string[];
}

const startOf = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export async function readDays(db: ChessDB): Promise<DaysRead> {
  const now = new Map<string, { n: number; sum: number }>();
  await db.puzzleAttempts.orderBy('at').eachKey((at, cursor) => {
    const day = todayKey(new Date(at as string));
    const d = now.get(day);
    if (d) {
      d.n++;
      d.sum += cursor.primaryKey;
    } else now.set(day, { n: 1, sum: cursor.primaryKey });
  });
  const stored = new Map((await db.puzzleDays.toArray()).map((d) => [d.day, d]));
  const stampOf = (day: string) => `${now.get(day)!.n}|${now.get(day)!.sum}`;
  const order = [...now.keys()].sort();
  const stale = order.filter((day) => stored.get(day)?.stamp !== stampOf(day));
  const gone = [...stored.keys()].filter((day) => !now.has(day));
  if (!stale.length) return { days: order.map((day) => stored.get(day)!), fresh: [], gone };

  // usually today alone; the first time, everything
  const end = startOf(stale[stale.length - 1]);
  end.setDate(end.getDate() + 1);
  const attempts = await db.puzzleAttempts
    .where('at')
    .between(startOf(stale[0]).toISOString(), end.toISOString(), true, true)
    .toArray();
  const by = new Map(stale.map((day) => [day, [] as typeof attempts]));
  for (const a of attempts) by.get(todayKey(new Date(a.at)))?.push(a);

  // unrated attempts are compared with the rating you had then
  const profile = await db.settings.get('puzzleRating');
  let rating = profile?.key === 'puzzleRating' ? profile.value.rating : DEFAULT_GLICKO.rating;
  const fresh: PuzzleDay[] = [];
  const days = order.map((day) => {
    let row = stored.get(day);
    const list = by.get(day);
    if (list) {
      row = { day, stamp: stampOf(day), all: noTotals(), rated: noTotals() };
      for (const a of list) {
        addAttempt(row.all, a, rating);
        if (a.ratingBefore === undefined || a.ratingAfter === undefined) continue;
        addAttempt(row.rated, a, rating);
        row.before ??= a.ratingBefore;
        row.after = rating = a.ratingAfter;
      }
      fresh.push(row);
    }
    rating = row!.after ?? rating;
    return row!;
  });
  return { days, fresh, gone };
}

export async function saveDays(db: ChessDB, r: Pick<DaysRead, 'fresh' | 'gone'>): Promise<void> {
  await db.transaction('rw', db.puzzleDays, async () => {
    await db.puzzleDays.bulkPut(r.fresh);
    await db.puzzleDays.bulkDelete(r.gone);
  });
}
