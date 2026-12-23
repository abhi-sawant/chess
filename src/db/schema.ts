import Dexie, { type Table } from 'dexie';
import { isRealDate, withRealDate, type PartialDate } from '../import/dates';
import { reviewAccuracy } from '../review/buildReview';
import { toFact, type GameFact } from './gameFacts';
import type { PoolMode } from '../engine/reviewEngine';
import type { MoveTree } from '../review/tree';
import type { StoredReview } from '../review/types';
import type { ReviewFact } from '../review/reviewFacts';
import { foldOldCard, isOldDrillId, withSideId } from '../openings/drillCard';
import type { PositionBlock } from '../positions/positionIndex';
import type { PuzzleDay } from '../puzzles/days';
import type { Glicko, PuzzleAttempt, PuzzleCard, PuzzleRun, PuzzleSet } from '../puzzles/types';

export type Platform = 'chesscom' | 'lichess' | 'other';
export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily' | 'other';
export type Termination =
  | 'checkmate'
  | 'resignation'
  | 'timeout'
  | 'abandoned'
  | 'repetition'
  | 'stalemate'
  | 'agreement'
  | 'insufficient'
  | 'fifty' // the 50-move rule
  | 'other';
export type MyResult = 'win' | 'loss' | 'draw';

export interface OpeningInfo {
  eco: string;
  name: string; // full name, e.g. "Italian Game: Two Knights Defense"
  family: string; // name before the first colon
  plies: number; // length of the matched line
}

export interface Game {
  id: string; // fingerprint, see import/fingerprint.ts
  platform: Platform;
  url?: string;
  playedAt: string; // ISO, UTC
  /** set when only part of the date is known: `playedAt` is then the start of that month or year */
  partialDate?: PartialDate;
  /** ISO, when the site says when the game finished (Lichess); `endedAt` (db/ratingFacts.ts) also reads the PGN */
  endedAt?: string;
  timeControl: string;
  timeClass: TimeClass;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  /** the site's own flag, when the import had it; `isRated` (db/ratingFacts.ts) also reads the PGN */
  rated?: boolean;
  result: '1-0' | '0-1' | '1/2-1/2';
  termination: Termination;
  moves: string[]; // SAN
  pgn: string; // raw, keeps %clk comments
  opening: OpeningInfo;
  sourceOpening?: string; // what the platform said, kept for comparison only
  importId?: number;
  // derived from the usernames in Settings; recomputed when they change
  myColor?: 'white' | 'black';
  myResult?: MyResult;
  myRating?: number;
  oppRating?: number;
  opponent?: string;
}

export interface UsernameEntry {
  platform: Platform;
  name: string;
}

export interface SkippedRow {
  label: string;
  /** skipped: a variant, or a game without moves or a result */
  reason: 'duplicate' | 'failed' | 'skipped';
  detail: string;
}

export interface ImportLog {
  id?: number;
  at: string;
  source: string; // file name or "Pasted PGN"
  kind: 'pgn' | 'chesscom-month' | 'chesscom-bulk' | 'chesscom-sync' | 'lichess-sync' | 'mixed';
  added: number;
  duplicates: number;
  /** of the duplicates, those that got clocks or ratings they lacked */
  updated?: number;
  failed: number;
  skipped?: number;
  unmatched: number; // added games where none of your usernames matched
  /** the games that failed or were skipped; capped */
  rows: SkippedRow[];
  /** false until the import ends, so it stays false on one that was interrupted; missing before 3.0 */
  finished?: boolean;
  /** what stopped it, in plain words */
  error?: string;
  /** when its games were deleted again with "Undo this import" */
  undone?: string;
}

/** A game the user deleted, so that a normal site sync, which looks at recent months again, doesn't bring it back. */
export interface DeletedGame {
  id: string;
  /** `GameFact.link`: finds the site's copy when the deleted one had another id */
  link?: string;
}

/** A shape drawn on the board: arrow when `to` is set, otherwise a circle. */
export interface Shape {
  from: string;
  to?: string;
  brush: 'green' | 'red' | 'blue' | 'yellow';
}

/** User's analysis of one game: explored variations, comments and drawn shapes per tree node. */
export interface Annotation {
  gameId: string;
  tree: MoveTree;
  shapes: Record<string, Shape[]>;
  updatedAt: string;
}

/**
 * The star and the lesson the user gave a game; a row only while there is one of them (db/gameMarks.ts). A table of its
 * own, so that an older app that syncs the annotations can't drop them. `updatedAt` is the sync stamp.
 */
export interface GameMark {
  gameId: string;
  star: boolean;
  note: string;
  updatedAt: string;
}

/** Recent public games of another player (import/scout.ts). Never synced, backed up or counted. */
export interface Scout {
  /** `<platform>:<name in lowercase>` (`scoutId`) */
  id: string;
  platform: 'chesscom' | 'lichess';
  name: string;
  fetchedAt: string;
  /** newest first, from this player's side: `myResult` is theirs */
  games: GameFact[];
}

/**
 * Practice progress of one opening line in the trainer (`openings/drill.ts`): a spaced-repetition card. Synced and
 * backed up; `updatedAt` is the sync stamp.
 */
export interface OpeningDrill {
  /** `<course slug>|<side>|<SAN moves joined by spaces>` (`drillId`) */
  id: string;
  slug: string;
  /** the line's name when it was practised, for lists */
  name: string;
  sans: string[];
  /** the side the user played */
  side: 'white' | 'black';
  /** clean runs in a row */
  reps: number;
  /** days until the next review */
  interval: number;
  ease: number;
  lapses: number;
  /** ISO time the line is due again */
  due: string;
  lastAt: string;
  updatedAt: string;
}

/** The move the user plays in one position, as one side: an entry of their repertoire (`openings/repertoire.ts`). */
export interface RepertoireMove {
  /** `<side>|<EPD>` (`repId`) */
  id: string;
  side: 'white' | 'black';
  /** the position, however it was reached */
  epd: string;
  san: string;
  /** the moves (SAN) it was reached by when the move was chosen */
  path: string[];
  /** the sync stamp */
  updatedAt: string;
}

/** An analysis kept from the analysis board (`review/savedAnalyses.ts`). Synced and backed up. */
export interface StoredAnalysis {
  id: string;
  name: string;
  /** set aside by the app when another one took its place on the board, not saved by the user: only a few are kept */
  auto?: boolean;
  tree: MoveTree;
  nodeId: string;
  shapes: Record<string, Shape[]>;
  tags?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

/** One Chess.com monthly archive fetched by the username sync. */
export interface ChesscomMonth {
  id: string; // "<username lowercased>/<yyyy>/<mm>"
  username: string; // lowercased
  month: string; // "yyyy/mm"
  fetchedAt: string; // ISO
  games: number; // games in the archive when fetched
}

/** The last /stats response for a Chess.com username, as the API returned it. */
export interface ChesscomStatsRow {
  username: string; // lowercased
  fetchedAt: string;
  data: import('../import/chesscom').ChesscomStats;
}

/** Where the Lichess username sync resumes: games created at or after `since` (ms) are not yet stored. */
export interface LichessSyncRow {
  username: string; // lowercased
  since: number;
  /** The same for correspondence games, which can finish months after newer ones: the next sync asks from weeks before. */
  correspondence?: number;
  fetchedAt: string; // ISO, when the last sync started
  games: number; // games downloaded across all syncs
}

/** Where this browser is in the account sync (see sync/engine.ts). */
export interface SyncState {
  userId: number;
  /** server epoch; changes when the cloud copy is wiped */
  epoch: number;
  /** last server change number this browser has pulled */
  cursor: number;
  lastSyncedAt?: string;
  /** the kinds (and setting keys) this app could store when it pulled; when the list grows it pulls again from 0 */
  known?: string[];
  /** what a first download that is not complete yet has brought so far, so that it goes on from there on the screen too */
  received?: { items: number; chars: number };
  /** kinds that arrived in a sync that was cut off before their `settle` (sync/kinds.ts) */
  unsettled?: string[];
}

/** The only row of `syncState`. Kept after signing out, so the same account can carry on where it stopped. */
export interface SyncStateRow extends SyncState {
  id: 'account';
}

/** Last stamp of an item this browser and the server agree on. id is "<kind>:<key>". */
export interface SyncMetaRow {
  id: string;
  stamp: string;
}

export type SettingsRow =
  | { key: 'usernames'; value: UsernameEntry[] }
  | { key: 'puzzleRating'; value: Glicko }
  | { key: 'bulkQueue'; value: SavedBulkQueue }
  /** the FACTS_VERSION the stored game facts were written with (db/gameFacts.ts `refreshFacts`) */
  | { key: 'factsVersion'; value: number };

/** What is left of an interrupted bulk review (review/bulkReview.ts), so it can be resumed after a reload. */
export interface SavedBulkQueue {
  ids: string[];
  engine: string;
  depth: number;
  /** missing in queues saved before there was a choice */
  mode?: PoolMode;
  /** the games were to be reviewed again, so having a review is no reason to skip them */
  rerun?: boolean;
  savedAt: string;
  /** a queue paused earlier, with settings of its own, that waits until this one is done */
  parked?: SavedBulkQueue;
}

export class ChessDB extends Dexie {
  games!: Table<Game, string>;
  gameFacts!: Table<GameFact, string>;
  imports!: Table<ImportLog, number>;
  settings!: Table<SettingsRow, string>;
  reviews!: Table<StoredReview, string>;
  reviewFacts!: Table<ReviewFact, string>;
  annotations!: Table<Annotation, string>;
  gameMarks!: Table<GameMark, string>;
  scouts!: Table<Scout, string>;
  openingDrills!: Table<OpeningDrill, string>;
  repertoire!: Table<RepertoireMove, string>;
  analyses!: Table<StoredAnalysis, string>;
  puzzleAttempts!: Table<PuzzleAttempt, number>;
  puzzleRuns!: Table<PuzzleRun, number>;
  puzzleCards!: Table<PuzzleCard, string>;
  puzzleSets!: Table<PuzzleSet, string>;
  puzzleDays!: Table<PuzzleDay, string>;
  chesscomMonths!: Table<ChesscomMonth, string>;
  chesscomStats!: Table<ChesscomStatsRow, string>;
  lichessSync!: Table<LichessSyncRow, string>;
  deletedGames!: Table<DeletedGame, string>;
  positions!: Table<PositionBlock, number>;
  syncMeta!: Table<SyncMetaRow, string>;
  syncState!: Table<SyncStateRow, string>;
  constructor(name = 'chess-stats') {
    super(name);
    this.version(1).stores({
      games: 'id, playedAt, platform, timeClass, myColor, importId',
      imports: '++id, at',
      settings: 'key',
    });
    // additive: engine analysis cache, one row per game
    this.version(2).stores({
      games: 'id, playedAt, platform, timeClass, myColor, importId',
      imports: '++id, at',
      settings: 'key',
      reviews: 'gameId',
    });
    // additive: user variations / comments / shapes on the review board
    this.version(3).stores({
      games: 'id, playedAt, platform, timeClass, myColor, importId',
      imports: '++id, at',
      settings: 'key',
      reviews: 'gameId',
      annotations: 'gameId',
    });
    // additive: puzzle training history and Storm/Streak/Rush runs
    this.version(4).stores({
      games: 'id, playedAt, platform, timeClass, myColor, importId',
      imports: '++id, at',
      settings: 'key',
      reviews: 'gameId',
      annotations: 'gameId',
      puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId',
      puzzleRuns: '++id, mode, at',
    });
    // additive: Chess.com username sync (which monthly archives were fetched) and the last /stats
    this.version(5).stores({
      games: 'id, playedAt, platform, timeClass, myColor, importId',
      imports: '++id, at',
      settings: 'key',
      reviews: 'gameId',
      annotations: 'gameId',
      puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId',
      puzzleRuns: '++id, mode, at',
      chesscomMonths: 'id, username',
      chesscomStats: 'username',
    });
    // additive: account sync. Change-stamp indexes on reviews/annotations and the per-item synced stamps.
    this.version(6).stores({
      games: 'id, playedAt, platform, timeClass, myColor, importId',
      imports: '++id, at',
      settings: 'key',
      reviews: 'gameId, createdAt',
      annotations: 'gameId, updatedAt',
      puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId',
      puzzleRuns: '++id, mode, at',
      chesscomMonths: 'id, username',
      chesscomStats: 'username',
      syncMeta: 'id',
    });
    // additive: where the Lichess username sync resumes
    this.version(7).stores({
      games: 'id, playedAt, platform, timeClass, myColor, importId',
      imports: '++id, at',
      settings: 'key',
      reviews: 'gameId, createdAt',
      annotations: 'gameId, updatedAt',
      puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId',
      puzzleRuns: '++id, mode, at',
      chesscomMonths: 'id, username',
      chesscomStats: 'username',
      syncMeta: 'id',
      lichessSync: 'username',
    });
    // one-time: store the accuracy of reviews made before it was saved with them
    this.version(8)
      .stores({
        games: 'id, playedAt, platform, timeClass, myColor, importId',
        imports: '++id, at',
        settings: 'key',
        reviews: 'gameId, createdAt',
        annotations: 'gameId, updatedAt',
        puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId',
        puzzleRuns: '++id, mode, at',
        chesscomMonths: 'id, username',
        chesscomStats: 'username',
        syncMeta: 'id',
        lichessSync: 'username',
      })
      .upgrade(async (tx) => {
        const games = tx.table<Game, string>('games');
        const reviews = tx.table<StoredReview, string>('reviews');
        for (const id of await reviews.toCollection().primaryKeys()) {
          const r = await reviews.get(id);
          const g = r && !r.accuracy ? await games.get(id) : undefined;
          if (r && g) await reviews.put({ ...r, accuracy: reviewAccuracy(g, r.plies, 'custom') });
        }
      });
    // additive: compound indexes so the Games list can filter by time control / result and still read newest first
    // straight from an index (see gamesQuery.ts), which keeps paging fast with a very large library
    this.version(9).stores({
      games:
        'id, playedAt, platform, timeClass, myColor, importId, [timeClass+playedAt], [myResult+playedAt], [timeClass+myResult+playedAt], [myResult+opening.family]',
      imports: '++id, at',
      settings: 'key',
      reviews: 'gameId, createdAt',
      annotations: 'gameId, updatedAt',
      puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId',
      puzzleRuns: '++id, mode, at',
      chesscomMonths: 'id, username',
      chesscomStats: 'username',
      syncMeta: 'id',
      lichessSync: 'username',
    });
    // one small stats row per game (see gameFacts.ts), so Dashboard and Openings never load every PGN
    this.version(10)
      .stores({
        games:
          'id, playedAt, platform, timeClass, myColor, importId, [timeClass+playedAt], [myResult+playedAt], [timeClass+myResult+playedAt], [myResult+opening.family]',
        gameFacts: 'id',
        imports: '++id, at',
        settings: 'key',
        reviews: 'gameId, createdAt',
        annotations: 'gameId, updatedAt',
        puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId',
        puzzleRuns: '++id, mode, at',
        chesscomMonths: 'id, username',
        chesscomStats: 'username',
        syncMeta: 'id',
        lichessSync: 'username',
      })
      .upgrade(async (tx) => {
        const facts: GameFact[] = [];
        await tx
          .table<Game, string>('games')
          .toCollection()
          .each((g) => {
            facts.push(toFact(g));
          });
        const table = tx.table<GameFact, string>('gameFacts');
        for (let i = 0; i < facts.length; i += 500) await table.bulkPut(facts.slice(i, i + 500));
      });
    // Paging, search and review state move to the slim facts table, so `games` keeps only its key (every extra index
    // is paid on each of the 50k+ inserts). Reviews gain a `version` index so outdated ones are found without
    // loading them. Facts get the reviewed flag and search text and are rebuilt page by page.
    this.version(11)
      .stores({
        games: 'id',
        gameFacts:
          'id, playedAt, [timeClass+playedAt], [myResult+playedAt], [timeClass+myResult+playedAt], [reviewed+playedAt], [reviewed+myResult+playedAt], [myResult+opening.family]',
        imports: '++id, at',
        settings: 'key',
        reviews: 'gameId, createdAt, version',
        annotations: 'gameId, updatedAt',
        puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId',
        puzzleRuns: '++id, mode, at',
        chesscomMonths: 'id, username',
        chesscomStats: 'username',
        syncMeta: 'id',
        lichessSync: 'username',
      })
      .upgrade(async (tx) => {
        const games = tx.table<Game, string>('games');
        const facts = tx.table<GameFact, string>('gameFacts');
        const reviewed = new Set(await tx.table<StoredReview, string>('reviews').toCollection().primaryKeys());
        await facts.clear();
        let last: string | undefined;
        for (;;) {
          const page = await (last === undefined ? games.orderBy('id') : games.where('id').above(last))
            .limit(500)
            .toArray();
          if (!page.length) break;
          await facts.bulkPut(page.map((g) => toFact(g, reviewed.has(g.id) ? 1 : 0)));
          last = page[page.length - 1].id;
        }
      });
    // additive: the Games page filters by platform
    this.version(12).stores({
      games: 'id',
      gameFacts:
        'id, playedAt, [platform+playedAt], [timeClass+playedAt], [myResult+playedAt], [timeClass+myResult+playedAt], [reviewed+playedAt], [reviewed+myResult+playedAt], [myResult+opening.family]',
      imports: '++id, at',
      settings: 'key',
      reviews: 'gameId, createdAt, version',
      annotations: 'gameId, updatedAt',
      puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId',
      puzzleRuns: '++id, mode, at',
      chesscomMonths: 'id, username',
      chesscomStats: 'username',
      syncMeta: 'id',
      lichessSync: 'username',
    });
    // additive: which review method scored each review, so bulk review finds the ones scored another way without
    // reading them. Older reviews have no method (the original one) and are simply absent from the index.
    this.version(13).stores({
      games: 'id',
      gameFacts:
        'id, playedAt, [platform+playedAt], [timeClass+playedAt], [myResult+playedAt], [timeClass+myResult+playedAt], [reviewed+playedAt], [reviewed+myResult+playedAt], [myResult+opening.family]',
      imports: '++id, at',
      settings: 'key',
      reviews: 'gameId, createdAt, version, method',
      annotations: 'gameId, updatedAt',
      puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId',
      puzzleRuns: '++id, mode, at',
      chesscomMonths: 'id, username',
      chesscomStats: 'username',
      syncMeta: 'id',
      lichessSync: 'username',
    });
    // reviews store every method's accuracy (`scores`); `scored` finds the ones still to fill, and `method` is gone
    this.version(14).stores({
      games: 'id',
      gameFacts:
        'id, playedAt, [platform+playedAt], [timeClass+playedAt], [myResult+playedAt], [timeClass+myResult+playedAt], [reviewed+playedAt], [reviewed+myResult+playedAt], [myResult+opening.family]',
      imports: '++id, at',
      settings: 'key',
      reviews: 'gameId, createdAt, version, scored',
      annotations: 'gameId, updatedAt',
      puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId',
      puzzleRuns: '++id, mode, at',
      chesscomMonths: 'id, username',
      chesscomStats: 'username',
      syncMeta: 'id',
      lichessSync: 'username',
    });
    // reviewFacts: the derived, local-only stats of each review (review/reviewFacts.ts), found stale by these indexes
    this.version(15).stores({
      games: 'id',
      gameFacts:
        'id, playedAt, [platform+playedAt], [timeClass+playedAt], [myResult+playedAt], [timeClass+myResult+playedAt], [reviewed+playedAt], [reviewed+myResult+playedAt], [myResult+opening.family]',
      imports: '++id, at',
      settings: 'key',
      reviews: 'gameId, createdAt, version, scored',
      reviewFacts: 'gameId, createdAt, v',
      annotations: 'gameId, updatedAt',
      puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId',
      puzzleRuns: '++id, mode, at',
      chesscomMonths: 'id, username',
      chesscomStats: 'username',
      syncMeta: 'id',
      lichessSync: 'username',
    });
    // openingDrills: practice progress of opening lines (openings/drill.ts); due for the review list, updatedAt for sync
    this.version(16).stores({
      games: 'id',
      gameFacts:
        'id, playedAt, [platform+playedAt], [timeClass+playedAt], [myResult+playedAt], [timeClass+myResult+playedAt], [reviewed+playedAt], [reviewed+myResult+playedAt], [myResult+opening.family]',
      imports: '++id, at',
      settings: 'key',
      reviews: 'gameId, createdAt, version, scored',
      reviewFacts: 'gameId, createdAt, v',
      annotations: 'gameId, updatedAt',
      openingDrills: 'id, due, slug, updatedAt',
      puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId',
      puzzleRuns: '++id, mode, at',
      chesscomMonths: 'id, username',
      chesscomStats: 'username',
      syncMeta: 'id',
      lichessSync: 'username',
    });
    // one-time: games stored with an impossible date (31 as the month), which broke every page that sorts by date
    this.version(17)
      .stores({
        games: 'id',
        gameFacts:
          'id, playedAt, [platform+playedAt], [timeClass+playedAt], [myResult+playedAt], [timeClass+myResult+playedAt], [reviewed+playedAt], [reviewed+myResult+playedAt], [myResult+opening.family]',
        imports: '++id, at',
        settings: 'key',
        reviews: 'gameId, createdAt, version, scored',
        reviewFacts: 'gameId, createdAt, v',
        annotations: 'gameId, updatedAt',
        openingDrills: 'id, due, slug, updatedAt',
        puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId',
        puzzleRuns: '++id, mode, at',
        chesscomMonths: 'id, username',
        chesscomStats: 'username',
        syncMeta: 'id',
        lichessSync: 'username',
      })
      .upgrade(async (tx) => {
        const games = tx.table<Game, string>('games');
        const facts = tx.table<GameFact, string>('gameFacts');
        // the dates come from the index, so only the broken rows are loaded
        const bad = (await facts.orderBy('playedAt').uniqueKeys()).filter((d) => !isRealDate(d));
        for (const fact of await facts.where('playedAt').anyOf(bad).toArray()) {
          await facts.put(withRealDate(fact));
          const game = await games.get(fact.id);
          if (game) await games.put(withRealDate(game));
        }
      });
    // one-time: practised opening lines get a card for each side (the side is part of the id). syncState: where the
    // account sync is, moved out of `settings`. gameFacts `link` finds a second copy of a game. Games stored with the
    // time of their import, for want of a full date, get the part of the date that is known
    this.version(18)
      .stores({
        games: 'id',
        gameFacts:
          'id, playedAt, [platform+playedAt], [timeClass+playedAt], [myResult+playedAt], [timeClass+myResult+playedAt], [reviewed+playedAt], [reviewed+myResult+playedAt], [myResult+opening.family], link',
        imports: '++id, at',
        settings: 'key',
        reviews: 'gameId, createdAt, version, scored',
        reviewFacts: 'gameId, createdAt, v',
        annotations: 'gameId, updatedAt',
        openingDrills: 'id, due, slug, updatedAt',
        puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId',
        puzzleRuns: '++id, mode, at',
        chesscomMonths: 'id, username',
        chesscomStats: 'username',
        syncMeta: 'id',
        syncState: 'id',
        lichessSync: 'username',
      })
      .upgrade(async (tx) => {
        const drills = tx.table<OpeningDrill, string>('openingDrills');
        const old = (await drills.toArray()).filter((d) => isOldDrillId(d.id));
        for (const d of old) {
          const card = withSideId(d);
          await drills.put(foldOldCard(await drills.get(card.id), d));
        }
        const ids = old.map((d) => d.id);
        await drills.bulkDelete(ids);
        // forget that they were synced: a missing row would be sent as a delete, and an older app still uses the card
        await tx.table('syncMeta').bulkDelete(ids.map((id) => `openingDrill:${id}`));

        const games = tx.table<Game, string>('games');
        const facts = tx.table<GameFact, string>('gameFacts');
        // import times are the only ones with milliseconds
        const guessed = (await facts.orderBy('playedAt').uniqueKeys()).filter(
          (d) => typeof d === 'string' && /\.\d{3}Z$/.test(d),
        );
        for (const id of await facts.where('playedAt').anyOf(guessed).primaryKeys()) {
          const game = await games.get(id);
          const fact = await facts.get(id);
          if (!game || !fact) continue;
          const { playedAt, partialDate } = withRealDate(game);
          await games.put({ ...game, playedAt, partialDate });
          await facts.put({ ...fact, playedAt, partialDate });
        }

        // the account sync state leaves `settings`, a synced table: every sync wrote it, which looked like a change
        const settings = tx.table<{ key: string; value: SyncState }, string>('settings');
        const state = await settings.get('syncState');
        if (state) {
          await tx.table<SyncStateRow, string>('syncState').put({ ...state.value, id: 'account' });
          await settings.delete('syncState');
        }
      });
    // puzzleAttempts [mode+at], [vote+at]: pages of the history. puzzleDays: their derived totals per day (puzzles/days.ts).
    // gameFacts [platform+account]: how many games each username matches. One-time: the import history no longer keeps
    // a row for every game that was already there
    this.version(19)
      .stores({
        games: 'id',
        gameFacts:
          'id, playedAt, [platform+playedAt], [timeClass+playedAt], [myResult+playedAt], [timeClass+myResult+playedAt], [reviewed+playedAt], [reviewed+myResult+playedAt], [myResult+opening.family], link, [platform+account]',
        imports: '++id, at',
        settings: 'key',
        reviews: 'gameId, createdAt, version, scored',
        reviewFacts: 'gameId, createdAt, v',
        annotations: 'gameId, updatedAt',
        openingDrills: 'id, due, slug, updatedAt',
        puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId, [mode+at], [vote+at]',
        puzzleDays: 'day',
        puzzleRuns: '++id, mode, at',
        chesscomMonths: 'id, username',
        chesscomStats: 'username',
        syncMeta: 'id',
        syncState: 'id',
        lichessSync: 'username',
      })
      .upgrade((tx) =>
        tx
          .table<ImportLog, number>('imports')
          .toCollection()
          .modify((log) => {
            log.rows = (log.rows ?? []).filter((r) => r.reason !== 'duplicate');
          }),
      );
    // additive: deletedGames, the games that a site sync must not bring back (db/gameFacts.ts); puzzleCards, missed
    // puzzles on spaced repetition (puzzles/cards.ts): due for the review list, updatedAt for sync
    this.version(20).stores({
      games: 'id',
      gameFacts:
        'id, playedAt, [platform+playedAt], [timeClass+playedAt], [myResult+playedAt], [timeClass+myResult+playedAt], [reviewed+playedAt], [reviewed+myResult+playedAt], [myResult+opening.family], link, [platform+account]',
      imports: '++id, at',
      settings: 'key',
      reviews: 'gameId, createdAt, version, scored',
      reviewFacts: 'gameId, createdAt, v',
      annotations: 'gameId, updatedAt',
      openingDrills: 'id, due, slug, updatedAt',
      puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId, [mode+at], [vote+at]',
      puzzleDays: 'day',
      puzzleRuns: '++id, mode, at',
      chesscomMonths: 'id, username',
      chesscomStats: 'username',
      syncMeta: 'id',
      syncState: 'id',
      lichessSync: 'username',
      deletedGames: 'id, link',
      puzzleCards: 'id, due, updatedAt',
    });
    // additive: positions, the derived, local-only index of the positions your games went through
    // (positions/positionIndex.ts). gameFacts myColor: which games you played with a colour, without reading them
    this.version(21).stores({
      games: 'id',
      gameFacts:
        'id, playedAt, [platform+playedAt], [timeClass+playedAt], [myResult+playedAt], [timeClass+myResult+playedAt], [reviewed+playedAt], [reviewed+myResult+playedAt], [myResult+opening.family], link, [platform+account], myColor',
      imports: '++id, at',
      settings: 'key',
      reviews: 'gameId, createdAt, version, scored',
      reviewFacts: 'gameId, createdAt, v',
      annotations: 'gameId, updatedAt',
      openingDrills: 'id, due, slug, updatedAt',
      puzzleAttempts: '++id, puzzleId, at, mode, *themes, runId, [mode+at], [vote+at]',
      puzzleDays: 'day',
      puzzleRuns: '++id, mode, at',
      chesscomMonths: 'id, username',
      chesscomStats: 'username',
      syncMeta: 'id',
      syncState: 'id',
      lichessSync: 'username',
      deletedGames: 'id, link',
      puzzleCards: 'id, due, updatedAt',
      positions: '++id',
      puzzleSets: 'id, createdAt, updatedAt', // sets of puzzles repeated in cycles (puzzles/sets.ts); updatedAt for sync
      // the user's move by position; the saved ones of the analysis board. updatedAt for sync
      repertoire: 'id, side, updatedAt',
      analyses: 'id, updatedAt',
      gameMarks: 'gameId, updatedAt', // the star and lesson of a game (db/gameMarks.ts); updatedAt for sync
      scouts: 'id, fetchedAt', // other players' recent games (import/scout.ts), in this browser only
    });
  }
}

export const db = new ChessDB();

export async function getUsernames(): Promise<UsernameEntry[]> {
  const row = await db.settings.get('usernames');
  return row?.key === 'usernames' ? row.value : [];
}
