import Dexie from 'dexie';
import type { StoredReview } from '../review/types';
import type { ChessDB, Game } from './schema';

/**
 * The few fields of a game that the Dashboard, Openings and the Games list read. One small row per game in
 * `db.gameFacts`, so those pages can aggregate, filter and page over the whole library without loading PGNs and move
 * lists. A `Game` is structurally a `GameFact` (the extra fields are optional), so stats functions accept either.
 */
export interface GameFact {
  id: string;
  platform: Game['platform'];
  playedAt: string;
  timeClass: Game['timeClass'];
  termination: Game['termination'];
  myColor?: Game['myColor'];
  myResult?: Game['myResult'];
  myRating?: number;
  oppRating?: number;
  opponent?: string;
  opening: { eco: string; name: string; family: string };
  /** 1 when the game has a stored engine review (kept in step with `db.reviews` by the helpers below). Indexed. */
  reviewed?: 0 | 1;
  /** Lowercased "white black opening", what the Games search matches against. */
  q?: string;
  /** Moves in the game, for bulk-review time estimates. */
  plies?: number;
}

export function toFact(g: Game, reviewed: 0 | 1 = 0): GameFact {
  return {
    id: g.id,
    platform: g.platform,
    playedAt: g.playedAt,
    timeClass: g.timeClass,
    termination: g.termination,
    myColor: g.myColor,
    myResult: g.myResult,
    myRating: g.myRating,
    oppRating: g.oppRating,
    opponent: g.opponent,
    // tolerant of hand-made rows (a very old or test database): a missing field must not abort a whole upgrade
    opening: { eco: g.opening?.eco ?? '', name: g.opening?.name ?? '', family: g.opening?.family ?? '' },
    reviewed,
    q: `${g.white ?? ''} ${g.black ?? ''} ${g.opening?.name ?? ''}`.toLowerCase(),
    plies: g.moves?.length ?? 0,
  };
}

const CHUNK = 500;

/** Which of these games already have a stored review (keys only, no review is loaded). */
async function reviewedAmong(db: ChessDB, ids: string[]): Promise<Set<string>> {
  return new Set(await db.reviews.where('gameId').anyOf(ids).primaryKeys());
}

async function writeFacts(db: ChessDB, games: Game[]) {
  const have = await reviewedAmong(
    db,
    games.map((g) => g.id),
  );
  await db.gameFacts.bulkPut(games.map((g) => toFact(g, have.has(g.id) ? 1 : 0)));
}

/**
 * Every write to `games` goes through these helpers so `gameFacts` is updated in the same transaction.
 * (A Dexie table hook can't do this: implicit transactions only cover the table being written.)
 */
export async function addGames(db: ChessDB, games: Game[]): Promise<void> {
  await db.transaction('rw', db.games, db.gameFacts, db.reviews, async () => {
    await db.games.bulkAdd(games);
    await writeFacts(db, games);
  });
}

export async function putGames(db: ChessDB, games: Game[]): Promise<void> {
  await db.transaction('rw', db.games, db.gameFacts, db.reviews, async () => {
    await db.games.bulkPut(games);
    await writeFacts(db, games);
  });
}

export async function deleteGames(db: ChessDB, ids: string[]): Promise<void> {
  await db.transaction('rw', db.games, db.gameFacts, async () => {
    await db.games.bulkDelete(ids);
    await db.gameFacts.bulkDelete(ids);
  });
}

export async function clearGames(db: ChessDB): Promise<void> {
  await db.transaction('rw', db.games, db.gameFacts, async () => {
    await db.games.clear();
    await db.gameFacts.clear();
  });
}

/**
 * Every write to `reviews` goes through these helpers too: they keep `gameFacts.reviewed` in step, which is what the
 * Games list, the To review queue and the bulk runner read instead of loading every review.
 */
export async function putReviews(db: ChessDB, reviews: StoredReview[]): Promise<void> {
  if (!reviews.length) return;
  await db.transaction('rw', db.reviews, db.gameFacts, async () => {
    await db.reviews.bulkPut(reviews);
    await db.gameFacts
      .where('id')
      .anyOf(reviews.map((r) => r.gameId))
      .modify({ reviewed: 1 });
  });
}

export async function deleteReviews(db: ChessDB, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await db.transaction('rw', db.reviews, db.gameFacts, async () => {
    await db.reviews.bulkDelete(ids);
    await db.gameFacts.where('id').anyOf(ids).modify({ reviewed: 0 });
  });
}

export async function clearReviews(db: ChessDB): Promise<void> {
  await db.transaction('rw', db.reviews, db.gameFacts, async () => {
    await db.reviews.clear();
    await db.gameFacts
      .where('[reviewed+playedAt]')
      .between([1, Dexie.minKey], [1, Dexie.maxKey])
      .modify({ reviewed: 0 });
  });
}

/** Rebuilds every fact from the games table, a page at a time. */
export async function rebuildFacts(db: ChessDB): Promise<void> {
  await db.transaction('rw', db.games, db.gameFacts, db.reviews, async () => {
    await db.gameFacts.clear();
    const reviewed = new Set(await db.reviews.toCollection().primaryKeys());
    let last: string | undefined;
    for (;;) {
      const page = await (last === undefined ? db.games.orderBy('id') : db.games.where('id').above(last))
        .limit(CHUNK)
        .toArray();
      if (!page.length) break;
      await db.gameFacts.bulkPut(page.map((g) => toFact(g, reviewed.has(g.id) ? 1 : 0)));
      last = page[page.length - 1].id;
    }
  });
}

let healing: Promise<void> | undefined;
/** Safety net: if the two tables disagree on size (a write that bypassed the helpers), rebuild the facts. */
export function ensureFacts(db: ChessDB): Promise<void> {
  healing ??= (async () => {
    try {
      const [g, f] = await Promise.all([db.games.count(), db.gameFacts.count()]);
      if (g !== f) await rebuildFacts(db);
    } finally {
      healing = undefined;
    }
  })();
  return healing;
}
