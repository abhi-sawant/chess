import type { ChessDB, Game } from '../db/schema';
import { putReviews } from '../db/gameFacts';
import { reviewScores } from './buildReview';
import { SCORES_VERSION, type StoredReview } from './types';

/** Reviews scored per transaction: small, so a bulk review or a sync writing meanwhile never waits long. */
const BATCH = 20;

/**
 * Await this between reading rows and a long calculation on them: a transaction only ends once the task that got its
 * last result does, so without it the user's writes to the same tables wait for the calculation (seconds, for 20 reviews).
 */
export const transactionsEnd = () => new Promise<void>((resolve) => setTimeout(resolve));

/** Ids of the reviews whose `scores` are missing or out of date: two key-only index reads, no review is loaded.
 * Scores of a newer version are left alone: this may be an old tab, still open after an update. */
export async function unscoredIds(db: ChessDB): Promise<string[]> {
  const done = new Set(await db.reviews.where('scored').aboveOrEqual(SCORES_VERSION).primaryKeys());
  return (await db.reviews.toCollection().primaryKeys()).filter((id) => !done.has(id));
}

/**
 * Give every review saved before scores were stored (or before SCORES_VERSION last changed) all three methods'
 * accuracies, from its stored analysis: no engine. A review that changed while it was being scored (a new analysis,
 * a sync) is left for the next pass, never overwritten. The change stamp `createdAt` is kept: every device works out
 * the same numbers from the same analysis, so nothing needs uploading again. Returns how many were scored.
 */
export async function fillScores(db: ChessDB, signal?: AbortSignal): Promise<number> {
  const ids = await unscoredIds(db);
  let filled = 0;
  for (let i = 0; i < ids.length && !signal?.aborted; i += BATCH) {
    const part = ids.slice(i, i + BATCH);
    const [reviews, games] = await Promise.all([db.reviews.bulkGet(part), db.games.bulkGet(part)]);
    await transactionsEnd();
    const scored: StoredReview[] = [];
    reviews.forEach((r, j) => {
      const g: Game | undefined = games[j];
      // no game yet (a sync can store a review before its game): left for a pass after it arrives
      if (!r || !g) return;
      const scores = reviewScores(g, r.plies);
      // moves that don't replay: nothing better to save, so keep what the review had and stop trying
      if (!scores) return void scored.push({ ...r, scored: SCORES_VERSION });
      // the plies are kept; the single accuracy of older reviews gives way to the scores
      const { accuracy: _a, method: _m, ...rest } = r;
      scored.push({ ...rest, scores, scored: SCORES_VERSION });
    });
    await db.transaction('rw', db.reviews, db.gameFacts, async () => {
      const now = await db.reviews.bulkGet(scored.map((r) => r.gameId));
      const same = scored.filter((r, j) => now[j]?.createdAt === r.createdAt && (now[j]?.scored ?? 0) < SCORES_VERSION);
      await putReviews(db, same);
      filled += same.length;
    });
  }
  return filled;
}
