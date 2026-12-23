import { putGames } from '../db/gameFacts';
import { db as appDb, type ChessDB, type Game, type UsernameEntry } from '../db/schema';
import { deriveMine } from './deriveMine';

const PAGE = 500;

/** The fields `deriveMine` fills are the same. */
export const sameSide = (a: Game, b: Game) =>
  a.myColor === b.myColor &&
  a.myResult === b.myResult &&
  a.myRating === b.myRating &&
  a.oppRating === b.oppRating &&
  a.opponent === b.opponent;

/**
 * Recomputes myColor/myResult/etc. for every game after the usernames list changes (or arrives from sync).
 * Reads a page at a time by key and rewrites only the games whose derived fields actually changed, so adding one
 * username doesn't rewrite the PGN of every game in a 50k library.
 */
export async function rederiveGames(db: ChessDB, usernames: UsernameEntry[]): Promise<number> {
  let last: string | undefined;
  let changedTotal = 0;
  for (;;) {
    const page = await (last === undefined ? db.games.orderBy('id') : db.games.where('id').above(last))
      .limit(PAGE)
      .toArray();
    if (!page.length) break;
    last = page[page.length - 1].id;
    const changed: Game[] = [];
    for (const g of page) {
      const next = deriveMine(g, usernames);
      if (!sameSide(g, next)) changed.push(next);
    }
    if (changed.length) {
      await putGames(db, changed);
      changedTotal += changed.length;
    }
  }
  return changedTotal;
}

/** `rederiveGames` over the app's own database. */
export async function rederiveAll(usernames: UsernameEntry[]): Promise<void> {
  await rederiveGames(appDb, usernames);
}
