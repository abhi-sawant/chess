import Dexie from 'dexie';
import { withRealDate } from '../import/dates';
import type { StoredReview } from '../review/types';
import { foldText } from '../searchText';
import { clockFact, type ClockFact } from './clockFacts';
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
  /** Folded "white black opening eco" (searchText.ts), what the Games search matches against. */
  q?: string;
  /** Moves in the game, for bulk-review time estimates. */
  plies?: number;
  /** Both sides' clock summary, when the PGN has clock comments and a base time (db/clockFacts.ts). */
  clk?: ClockFact;
}

/**
 * Bump when `toFact` starts writing a new field: `refreshFacts` then rewrites every stored fact from its game, once,
 * in the background (1: `clk`, 2: `q` without accents and punctuation, with the ECO code).
 */
export const FACTS_VERSION = 2;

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
    q: foldText(`${g.white ?? ''} ${g.black ?? ''} ${g.opening?.name ?? ''} ${g.opening?.eco ?? ''}`),
    plies: g.moves?.length ?? 0,
    clk: clockFact(g),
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
 * They also repair impossible dates, whichever way the games arrive.
 */
export async function addGames(db: ChessDB, input: Game[]): Promise<void> {
  const games = input.map(withRealDate);
  await db.transaction('rw', db.games, db.gameFacts, db.reviews, async () => {
    await db.games.bulkAdd(games);
    await writeFacts(db, games);
  });
}

export async function putGames(db: ChessDB, input: Game[]): Promise<void> {
  const games = input.map(withRealDate);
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

/**
 * Also forgets which Chess.com months and Lichess games were already downloaded: with the games gone, the next sync has
 * to fetch them all again.
 */
export async function clearGames(db: ChessDB): Promise<void> {
  await db.transaction('rw', db.games, db.gameFacts, db.chesscomMonths, db.lichessSync, async () => {
    await db.games.clear();
    await db.gameFacts.clear();
    await db.chesscomMonths.clear();
    await db.lichessSync.clear();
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

/**
 * "Delete all games": everything that belongs to a game goes in one transaction, so nothing is left half deleted. Stop
 * a running bulk review and imports first (`stopLibraryWork`), or they write again afterwards.
 */
export async function deleteLibrary(db: ChessDB): Promise<void> {
  const tables = [
    db.games,
    db.gameFacts,
    db.chesscomMonths,
    db.lichessSync,
    db.reviews,
    db.reviewFacts,
    db.annotations,
    db.imports,
    db.settings,
  ];
  await db.transaction('rw', tables, async () => {
    await clearGames(db);
    await db.reviews.clear();
    await db.reviewFacts.clear();
    await db.annotations.clear();
    await db.imports.clear();
    await db.settings.delete('bulkQueue');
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

/**
 * Rewrites every fact from its game when they were written by an older `toFact` (the `factsVersion` setting is below
 * FACTS_VERSION), a page of games per transaction, keeping each fact's `reviewed` flag. Idempotent: an interrupted
 * pass simply starts again. Runs in the scores worker. Returns how many facts were rewritten.
 */
export async function refreshFacts(db: ChessDB, signal?: AbortSignal): Promise<number> {
  const row = await db.settings.get('factsVersion');
  if (row?.key === 'factsVersion' && row.value >= FACTS_VERSION) return 0;
  let last: string | undefined;
  let done = 0;
  for (;;) {
    if (signal?.aborted) return done;
    const n = await db.transaction('rw', db.games, db.gameFacts, async () => {
      const page = await (last === undefined ? db.games.orderBy('id') : db.games.where('id').above(last))
        .limit(CHUNK)
        .toArray();
      if (!page.length) return 0;
      const old = await db.gameFacts.bulkGet(page.map((g) => g.id));
      await db.gameFacts.bulkPut(page.map((g, i) => toFact(g, old[i]?.reviewed ?? 0)));
      last = page[page.length - 1].id;
      return page.length;
    });
    if (!n) break;
    done += n;
  }
  await db.settings.put({ key: 'factsVersion', value: FACTS_VERSION });
  return done;
}
