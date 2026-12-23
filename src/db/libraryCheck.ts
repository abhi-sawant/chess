// Settings > Library check: compares what is derived from the games and reviews with them, and writes again what
// doesn't match. Everything here is repaired by itself in the cases the app knows of (ensureFacts, refreshFacts, the
// scores worker); this looks at every row. Runs in libraryCheck.worker.ts.
import { deriveMine } from '../import/deriveMine';
import { sameSide } from '../import/rederive';
import { repaired } from '../import/gameTags';
import { fillReviewFacts, reviewFactsWork } from '../review/reviewFacts';
import { fillScores, unscoredIds } from '../review/scoresFill';
import { FACTS_VERSION, gameTables, putGames, refreshFacts, toFact, type GameFact } from './gameFacts';
import type { ChessDB } from './schema';

export interface LibraryReport {
  /** looked at */
  games: number;
  reviews: number;
  /** repaired */
  fixedGames: number;
  fixedReviews: number;
  /** reviews whose game is not here: nothing to repair, they show again when the game is imported */
  withoutGame: number;
}

const PAGE = 500;

/** Equal, where a missing field and an undefined one are the same. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => sameValue(x[k], y[k]));
}

/** Reviews without current scores or without a current review fact, and review facts without their review. */
async function reviewWork(db: ChessDB): Promise<Set<string>> {
  const [unscored, facts] = await Promise.all([unscoredIds(db), reviewFactsWork(db)]);
  return new Set([...unscored, ...facts.build, ...facts.orphans]);
}

export async function checkLibrary(
  db: ChessDB,
  onProgress?: (done: number, total: number) => void,
): Promise<LibraryReport> {
  const version = await db.settings.get('factsVersion');
  if (version?.key === 'factsVersion' && version.value > FACTS_VERSION)
    throw new Error('Chess Stats was updated in another tab. Reload this one first.');
  await refreshFacts(db);
  const total = await db.games.count();
  const names = await db.settings.get('usernames');
  const usernames = names?.key === 'usernames' ? names.value : [];
  let games = 0;
  let fixedGames = 0;
  let last: string | undefined;
  for (;;) {
    const n = await db.transaction('rw', gameTables(db), async () => {
      const page = await (last === undefined ? db.games.orderBy('id') : db.games.where('id').above(last))
        .limit(PAGE)
        .toArray();
      if (!page.length) return 0;
      const ids = page.map((g) => g.id);
      const facts = await db.gameFacts.bulkGet(ids);
      const reviewed = new Set(await db.reviews.where('gameId').anyOf(ids).primaryKeys());
      const right = page.map((g) => deriveMine(repaired(g), usernames));
      const wrong = right.filter((g, i) => repaired(page[i]) !== page[i] || !sameSide(g, page[i]));
      if (wrong.length) await putGames(db, wrong); // with their facts
      const written = new Set(wrong.map((g) => g.id));
      const factsOf: GameFact[] = right
        .filter((g) => !written.has(g.id))
        .map((g) => toFact(g, reviewed.has(g.id) ? 1 : 0));
      const stored = new Map(facts.map((f, i) => [ids[i], f]));
      const stale = factsOf.filter((f) => !sameValue(f, stored.get(f.id)));
      if (stale.length) await db.gameFacts.bulkPut(stale);
      fixedGames += wrong.length + stale.length;
      last = ids[ids.length - 1];
      return page.length;
    });
    if (!n) break;
    games += n;
    onProgress?.(games, Math.max(total, games));
  }
  // facts of games that are gone
  fixedGames += await db.transaction('rw', db.games, db.gameFacts, async () => {
    const there = new Set(await db.games.toCollection().primaryKeys());
    const gone = (await db.gameFacts.toCollection().primaryKeys()).filter((id) => !there.has(id));
    await db.gameFacts.bulkDelete(gone);
    return gone.length;
  });

  const before = await reviewWork(db);
  await fillScores(db);
  await fillReviewFacts(db);
  const after = await reviewWork(db);
  const [reviewIds, gameIds] = await Promise.all([
    db.reviews.toCollection().primaryKeys(),
    db.games.toCollection().primaryKeys(),
  ]);
  const known = new Set(gameIds);
  return {
    games,
    reviews: reviewIds.length,
    fixedGames,
    fixedReviews: [...before].filter((id) => !after.has(id)).length,
    withoutGame: reviewIds.filter((id) => !known.has(id)).length,
  };
}
