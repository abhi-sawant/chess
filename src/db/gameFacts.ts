import Dexie from 'dexie';
import type { PartialDate } from '../import/dates';
import { gameLink } from '../import/gameLink';
import { repaired } from '../import/gameTags';
import type { PuzzleCard } from '../puzzles/types';
import type { ReviewFact } from '../review/reviewFacts';
import type { StoredReview } from '../review/types';
import { foldText } from '../searchText';
import { clockFact, type ClockFact } from './clockFacts';
import { accountOf, endedAt, endingOf, isRated, ratingAfter } from './ratingFacts';
import { shapeFact, type ShapeFact } from './shapeFacts';
import type { Annotation, ChessDB, Game, GameMark } from './schema';

/**
 * The few fields of a game that the Dashboard, Openings and the Games list read. One small row per game in
 * `db.gameFacts`, so those pages can aggregate, filter and page over the whole library without loading PGNs and move
 * lists. A `Game` is structurally a `GameFact` (the extra fields are optional), so stats functions accept either.
 */
export interface GameFact {
  id: string;
  platform: Game['platform'];
  playedAt: string;
  /** set when only part of the date is known (import/dates.ts): `playedAt` is then the start of that month or year */
  partialDate?: PartialDate;
  /** When a correspondence game finished: ratings are put in this order (`ratingOrder` in stats). */
  endedAt?: string;
  timeClass: Game['timeClass'];
  /** 'other': the source doesn't say how the game ended */
  termination: Game['termination'];
  myColor?: Game['myColor'];
  myResult?: Game['myResult'];
  myRating?: number;
  oppRating?: number;
  opponent?: string;
  /** Your rating after the game, where the site gives the one before (Lichess); see `currentRating` in stats. */
  ratingAfter?: number;
  /** The username you played under: two accounts on one site are two rating pools. */
  account?: string;
  /** false for a casual game; undefined when the source doesn't say, which counts as rated. */
  rated?: boolean;
  opening: { eco: string; name: string; family: string };
  /** 1 when the game has a stored engine review (kept in step with `db.reviews` by the helpers below). Indexed. */
  reviewed?: 0 | 1;
  /**
   * What the Games search matches against, folded (searchText.ts): the opponent (both players when the game isn't
   * yours), the opening and its ECO code. Your own name would match every game.
   */
  q?: string;
  /** Moves in the game, for bulk-review time estimates. */
  plies?: number;
  /** which game its web address is about (import/gameLink.ts); indexed, to find a second copy of a game */
  link?: string;
  /** Both sides' clock summary, when the PGN has clock comments and a base time (db/clockFacts.ts). */
  clk?: ClockFact;
  /** Castling, when the queens came off and the kind of endgame (db/shapeFacts.ts). */
  shape?: ShapeFact;
}

/**
 * Bump when `toFact` starts writing a new field: `refreshFacts` then rewrites every stored fact from its game, once,
 * in the background (1: `clk`, 2: `q` without accents and punctuation, with the ECO code,
 * 3: `ratingAfter`, `account`, `rated`, `partialDate`, `link`, `q` without your own name,
 * 4: `endedAt`, `termination` 'other' when not recorded, `clk.low` of a side that lost on time,
 * and games `repaired` by import/gameTags.ts, 5: `shape`).
 */
export const FACTS_VERSION = 5;

export function toFact(g: Game, reviewed: 0 | 1 = 0): GameFact {
  return {
    id: g.id,
    platform: g.platform,
    playedAt: g.playedAt,
    partialDate: g.partialDate,
    endedAt: endedAt(g),
    timeClass: g.timeClass,
    termination: endingOf(g),
    myColor: g.myColor,
    myResult: g.myResult,
    myRating: g.myRating,
    oppRating: g.oppRating,
    opponent: g.opponent,
    ratingAfter: ratingAfter(g),
    account: accountOf(g),
    rated: isRated(g),
    // tolerant of hand-made rows (a very old or test database): a missing field must not abort a whole upgrade
    opening: { eco: g.opening?.eco ?? '', name: g.opening?.name ?? '', family: g.opening?.family ?? '' },
    reviewed,
    q: foldText(
      `${g.opponent ?? `${g.white ?? ''} ${g.black ?? ''}`} ${g.opening?.name ?? ''} ${g.opening?.eco ?? ''}`,
    ),
    plies: g.moves?.length ?? 0,
    link: gameLink(g.url),
    clk: clockFact(g),
    shape: shapeFact(g.moves),
  };
}

const CHUNK = 500;
/** Games per transaction of `refreshFacts`: small, so that a write of the user's never waits long for it. */
const REFRESH_CHUNK = 100;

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
  // a deleted game that is back (undo, a file, another device) is no longer kept out of the site syncs
  await db.deletedGames.bulkDelete(games.map((g) => g.id));
  await db.deletedGames
    .where('link')
    .anyOf(games.flatMap((g) => gameLink(g.url) ?? []))
    .delete();
  // A tab still open after an update (pwa.ts) runs the older `toFact`: have `refreshFacts` write these again.
  const row = await db.settings.get('factsVersion');
  if (row?.key === 'factsVersion' && row.value > FACTS_VERSION)
    await db.settings.put({ key: 'factsVersion', value: FACTS_VERSION });
}

/** What a write to `games` touches: a transaction around one needs them all. */
export const gameTables = (db: ChessDB) => [db.games, db.gameFacts, db.reviews, db.settings, db.deletedGames];

/**
 * Every write to `games` goes through these helpers so `gameFacts` is updated in the same transaction.
 * (A Dexie table hook can't do this: implicit transactions only cover the table being written.)
 * They also put right what older versions read wrongly (`repaired`), whichever way the games arrive.
 */
export async function addGames(db: ChessDB, input: Game[]): Promise<void> {
  const games = input.map(repaired);
  await db.transaction('rw', gameTables(db), async () => {
    await db.games.bulkAdd(games);
    await writeFacts(db, games);
  });
}

export async function putGames(db: ChessDB, input: Game[]): Promise<void> {
  const games = input.map(repaired);
  await db.transaction('rw', gameTables(db), async () => {
    await db.games.bulkPut(games);
    await writeFacts(db, games);
  });
}

/** Also notes the games in `deletedGames`. To delete what belongs to them too, use `removeGames`. */
export async function deleteGames(db: ChessDB, ids: string[]): Promise<void> {
  await db.transaction('rw', db.games, db.gameFacts, db.deletedGames, async () => {
    const facts = await db.gameFacts.bulkGet(ids);
    await db.deletedGames.bulkPut(facts.flatMap((f) => (f ? { id: f.id, link: f.link } : [])));
    await db.games.bulkDelete(ids);
    await db.gameFacts.bulkDelete(ids);
  });
}

/**
 * Also forgets which Chess.com months and Lichess games were already downloaded: with the games gone, the next sync has
 * to fetch them all again.
 */
export async function clearGames(db: ChessDB): Promise<void> {
  const tables = [db.games, db.gameFacts, db.chesscomMonths, db.lichessSync, db.deletedGames];
  await db.transaction('rw', tables, async () => {
    await db.games.clear();
    await db.gameFacts.clear();
    await db.chesscomMonths.clear();
    await db.lichessSync.clear();
    await db.deletedGames.clear();
  });
}

/** Deleted games with all that went with them, to put them back. */
export interface RemovedGames {
  games: Game[];
  reviews: StoredReview[];
  reviewFacts: ReviewFact[];
  annotations: Annotation[];
  puzzleCards: PuzzleCard[];
  gameMarks: GameMark[];
}

/** Above this many games or reviews, what is deleted is not held in memory for an undo. */
const UNDO_GAMES = 5000;
const UNDO_REVIEWS = 500;
export const canUndo = (n: { games: number; reviews: number }) => n.games <= UNDO_GAMES && n.reviews <= UNDO_REVIEWS;

/** How much goes with these games. */
export async function countRemoved(db: ChessDB, ids: string[]) {
  const [reviews, annotations, marks] = await Promise.all([
    db.reviews.where('gameId').anyOf(ids).count(),
    db.annotations.where('gameId').anyOf(ids).primaryKeys(),
    db.gameMarks.bulkGet(ids),
  ]);
  // your notes: on the moves, or the lesson
  const noted = new Set([...annotations, ...marks.flatMap((m) => (m?.note.trim() ? m.gameId : []))]);
  return { games: ids.length, reviews, annotations: noted.size };
}

/** The puzzles on repeat that were made from games: their ids are `g-<game id>-<ply>` (puzzles/fromGames.ts). */
const ownCards = (db: ChessDB) => db.puzzleCards.where('id').startsWith('g-');

async function cardsOf(db: ChessDB, ids: string[]): Promise<PuzzleCard[]> {
  const games = new Set(ids);
  const cards = await ownCards(db).toArray();
  return cards.filter((c) => games.has(/^g-(.+)-\d+$/.exec(c.id)?.[1] ?? ''));
}

/**
 * Deletes games with their reviews, annotations, stars, lessons and puzzles on repeat. The account sync deletes them on the server and the other devices,
 * as it does with every row that is gone. Returns what `restoreGames` needs, or undefined when it is too much to hold.
 */
export async function removeGames(db: ChessDB, ids: string[]): Promise<RemovedGames | undefined> {
  const tables = [
    db.games,
    db.gameFacts,
    db.reviews,
    db.reviewFacts,
    db.annotations,
    db.gameMarks,
    db.puzzleCards,
    db.deletedGames,
  ];
  return db.transaction('rw', tables, async () => {
    const there = <T>(rows: (T | undefined)[]) => rows.filter((r) => r !== undefined);
    const puzzleCards = await cardsOf(db, ids);
    const kept = canUndo(await countRemoved(db, ids)) && {
      games: there(await db.games.bulkGet(ids)),
      reviews: there(await db.reviews.bulkGet(ids)),
      reviewFacts: there(await db.reviewFacts.bulkGet(ids)),
      annotations: there(await db.annotations.bulkGet(ids)),
      gameMarks: there(await db.gameMarks.bulkGet(ids)),
      puzzleCards,
    };
    await deleteReviews(db, ids);
    await db.reviewFacts.bulkDelete(ids);
    await db.annotations.bulkDelete(ids);
    await db.gameMarks.bulkDelete(ids);
    await db.puzzleCards.bulkDelete(puzzleCards.map((c) => c.id));
    await deleteGames(db, ids);
    return kept || undefined;
  });
}

/** Puts back what `removeGames` deleted. */
export async function restoreGames(db: ChessDB, r: RemovedGames): Promise<void> {
  await db.transaction(
    'rw',
    [...gameTables(db), db.reviewFacts, db.annotations, db.gameMarks, db.puzzleCards],
    async () => {
      await putGames(db, r.games);
      await putReviews(db, r.reviews);
      await db.reviewFacts.bulkPut(r.reviewFacts);
      await db.annotations.bulkPut(r.annotations);
      await db.gameMarks.bulkPut(r.gameMarks);
      await db.puzzleCards.bulkPut(r.puzzleCards);
    },
  );
}

/** The games an import added that are still here. Not indexed: it reads every game, a page at a time. */
export async function gamesOfImport(db: ChessDB, importId: number): Promise<string[]> {
  const ids: string[] = [];
  let last: string | undefined;
  for (;;) {
    const page = await (last === undefined ? db.games.orderBy('id') : db.games.where('id').above(last))
      .limit(CHUNK)
      .toArray();
    if (!page.length) return ids;
    for (const g of page) if (g.importId === importId) ids.push(g.id);
    last = page[page.length - 1].id;
  }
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
    db.deletedGames,
    db.reviews,
    db.reviewFacts,
    db.annotations,
    db.gameMarks,
    db.puzzleCards,
    db.imports,
    db.settings,
  ];
  await db.transaction('rw', tables, async () => {
    await clearGames(db);
    await db.reviews.clear();
    await db.reviewFacts.clear();
    await db.annotations.clear();
    await db.gameMarks.clear();
    await ownCards(db).delete();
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
      // in one transaction, or games that a worker adds between the two counts look like a difference
      const [g, f] = await db.transaction('r', db.games, db.gameFacts, () =>
        Promise.all([db.games.count(), db.gameFacts.count()]),
      );
      if (g !== f) await rebuildFacts(db);
    } finally {
      healing = undefined;
    }
  })();
  return healing;
}

/**
 * Rewrites every fact from its game when they were written by an older `toFact` (the `factsVersion` setting is below
 * FACTS_VERSION), a page of games per transaction, keeping each fact's `reviewed` flag. The facts are worked out
 * before the transaction, and again in it for a game that changed meanwhile. Idempotent: an interrupted pass simply
 * starts again. Runs in the scores worker. Returns how many facts were rewritten.
 */
export async function refreshFacts(db: ChessDB, signal?: AbortSignal): Promise<number> {
  const row = await db.settings.get('factsVersion');
  if (row?.key === 'factsVersion' && row.value >= FACTS_VERSION) return 0;
  // already above any older version, so that games written meanwhile by an old tab show (see `writeFacts`)
  const running = FACTS_VERSION - 0.5;
  await db.settings.put({ key: 'factsVersion', value: running });
  let last: string | undefined;
  let done = 0;
  for (;;) {
    if (signal?.aborted) return done;
    const page = await (last === undefined ? db.games.orderBy('id') : db.games.where('id').above(last))
      .limit(REFRESH_CHUNK)
      .toArray();
    if (!page.length) break;
    const work = (g: Game) => {
      const game = repaired(g);
      return { game, fact: toFact(game), repaired: game !== g };
    };
    const ready = page.map((g) => ({ ...work(g), read: JSON.stringify(g) }));
    await db.transaction('rw', db.games, db.gameFacts, async () => {
      const ids = page.map((g) => g.id);
      const [now, old] = await Promise.all([db.games.bulkGet(ids), db.gameFacts.bulkGet(ids)]);
      const rows = now.flatMap((g, i) => {
        if (!g) return []; // deleted meanwhile
        const row = JSON.stringify(g) === ready[i].read ? ready[i] : work(g);
        return [{ ...row, fact: { ...row.fact, reviewed: old[i]?.reviewed ?? 0 } }];
      });
      const changed = rows.flatMap((r) => (r.repaired ? [r.game] : []));
      // an empty write still counts as one: it would wake the account sync and the position index on every page
      if (changed.length) await db.games.bulkPut(changed);
      await db.gameFacts.bulkPut(rows.map((r) => r.fact));
    });
    last = page[page.length - 1].id;
    done += page.length;
  }
  await db.transaction('rw', db.settings, async () => {
    const now = await db.settings.get('factsVersion');
    if (now?.key === 'factsVersion' && now.value >= running)
      await db.settings.put({ key: 'factsVersion', value: FACTS_VERSION });
  });
  return done;
}
