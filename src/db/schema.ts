import Dexie, { type Table } from 'dexie';
import { isRealDate, withRealDate } from '../import/dates';
import { reviewAccuracy } from '../review/buildReview';
import { toFact, type GameFact } from './gameFacts';
import type { PoolMode } from '../engine/reviewEngine';
import type { MoveTree } from '../review/tree';
import type { StoredReview } from '../review/types';
import type { ReviewFact } from '../review/reviewFacts';
import type { Glicko, PuzzleAttempt, PuzzleRun } from '../puzzles/types';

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
  timeControl: string;
  timeClass: TimeClass;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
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
  reason: 'duplicate' | 'failed';
  detail: string;
}

export interface ImportLog {
  id?: number;
  at: string;
  source: string; // file name or "Pasted PGN"
  kind: 'pgn' | 'chesscom-month' | 'chesscom-bulk' | 'chesscom-sync' | 'lichess-sync';
  added: number;
  duplicates: number;
  failed: number;
  unmatched: number; // added games where none of your usernames matched
  rows: SkippedRow[]; // capped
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
 * Practice progress of one opening line in the trainer (`openings/drill.ts`): a spaced-repetition card. Synced and
 * backed up; `updatedAt` is the sync stamp.
 */
export interface OpeningDrill {
  /** `<course slug>|<SAN moves joined by spaces>` (`drillId`) */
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
}

/** Last stamp of an item this browser and the server agree on. id is "<kind>:<key>". */
export interface SyncMetaRow {
  id: string;
  stamp: string;
}

export type SettingsRow =
  | { key: 'usernames'; value: UsernameEntry[] }
  | { key: 'puzzleRating'; value: Glicko }
  | { key: 'syncState'; value: SyncState }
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
  savedAt: string;
}

export class ChessDB extends Dexie {
  games!: Table<Game, string>;
  gameFacts!: Table<GameFact, string>;
  imports!: Table<ImportLog, number>;
  settings!: Table<SettingsRow, string>;
  reviews!: Table<StoredReview, string>;
  reviewFacts!: Table<ReviewFact, string>;
  annotations!: Table<Annotation, string>;
  openingDrills!: Table<OpeningDrill, string>;
  puzzleAttempts!: Table<PuzzleAttempt, number>;
  puzzleRuns!: Table<PuzzleRun, number>;
  chesscomMonths!: Table<ChesscomMonth, string>;
  chesscomStats!: Table<ChesscomStatsRow, string>;
  lichessSync!: Table<LichessSyncRow, string>;
  syncMeta!: Table<SyncMetaRow, string>;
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
  }
}

export const db = new ChessDB();

export async function getUsernames(): Promise<UsernameEntry[]> {
  const row = await db.settings.get('usernames');
  return row?.key === 'usernames' ? row.value : [];
}
