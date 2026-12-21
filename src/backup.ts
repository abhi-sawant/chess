import Dexie, { type Table } from 'dexie';
import { putGames, putReviews } from './db/gameFacts';
import { db, getUsernames, type Annotation, type Game, type OpeningDrill, type UsernameEntry } from './db/schema';
import { puzzleStore } from './puzzles/store';
import type { Glicko, PuzzleAttempt, PuzzleRun } from './puzzles/types';
import type { StoredReview } from './review/types';

/**
 * Backup file, version 4: newline-delimited JSON, one record per line, so a library of 50k games and its reviews is
 * written and read a page at a time instead of as one giant string (which can exceed the browser's string limit).
 * Line 1 is the header; every other line is `{"t": <kind>, "v": <record>}`.
 * Version 4 added the opening trainer's practised lines (`drill`). Versions 1 and 2 were a single JSON object (games,
 * usernames, puzzle progress); restore still reads them and version 3.
 */
const MAGIC = 'chess-stats-backup';
const VERSION = 4;

type Tag = 'game' | 'review' | 'annotation' | 'attempt' | 'run' | 'drill';
interface Header {
  format: typeof MAGIC;
  version: number;
  exportedAt: string;
  usernames: UsernameEntry[];
  puzzleRating?: Glicko;
}

const GAME_PAGE = 500;
const REVIEW_PAGE = 25; // reviews are tens of KB each

/** Reads a table a page at a time in primary-key order. */
async function eachPage<T extends object>(
  table: Table<T, string>,
  size: number,
  fn: (rows: T[]) => void | Promise<void>,
) {
  const keyPath = table.schema.primKey.keyPath as string;
  let last: string | undefined;
  for (;;) {
    const rows = await (last === undefined ? table.orderBy(':id') : table.where(':id').above(last))
      .limit(size)
      .toArray();
    if (!rows.length) break;
    await fn(rows);
    last = Dexie.getByKeyPath(rows[rows.length - 1], keyPath) as string;
  }
}

const lines = (tag: Tag, rows: unknown[]) => rows.map((v) => JSON.stringify({ t: tag, v })).join('\n') + '\n';

export async function buildBackup(): Promise<Blob> {
  const header: Header = {
    format: MAGIC,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    usernames: await getUsernames(),
    puzzleRating: await puzzleStore.profile(),
  };
  const parts: Blob[] = [new Blob([JSON.stringify(header) + '\n'])];
  // each page becomes its own Blob, which the browser can keep outside the JS heap
  const add = (tag: Tag, rows: unknown[]) => {
    if (rows.length) parts.push(new Blob([lines(tag, rows)]));
  };
  await eachPage(db.games, GAME_PAGE, (r) => add('game', r));
  await eachPage(db.reviews, REVIEW_PAGE, (r) => add('review', r));
  await eachPage(db.annotations, REVIEW_PAGE, (r) => add('annotation', r));
  add('run', await db.puzzleRuns.toArray());
  add('attempt', await db.puzzleAttempts.toArray());
  await eachPage(db.openingDrills, GAME_PAGE, (r) => add('drill', r));
  return new Blob(parts, { type: 'application/x-ndjson' });
}

export interface RestoreResult {
  games: number;
  reviews: number;
  puzzleResults: number;
}

/** Restores a backup of any version. Games are merged by id; puzzle progress replaces what is here. */
export async function restoreBackup(file: File): Promise<RestoreResult> {
  const head = await file.slice(0, 80).text();
  return head.startsWith(`{"format":"${MAGIC}"`) ? restoreStream(file) : restoreLegacy(file);
}

async function restoreStream(file: File): Promise<RestoreResult> {
  const out: RestoreResult = { games: 0, reviews: 0, puzzleResults: 0 };
  let games: Game[] = [];
  let reviews: StoredReview[] = [];
  const annotations: Annotation[] = [];
  const attempts: PuzzleAttempt[] = [];
  const runs: PuzzleRun[] = [];
  const drills: OpeningDrill[] = [];
  let header: Header | undefined;

  const flushGames = async () => {
    if (games.length) await putGames(db, games);
    out.games += games.length;
    games = [];
  };
  const flushReviews = async () => {
    if (reviews.length) await putReviews(db, reviews);
    out.reviews += reviews.length;
    reviews = [];
  };
  const handle = async (line: string) => {
    if (!line.trim()) return;
    const rec = JSON.parse(line) as { t?: Tag; v?: unknown } & Partial<Header>;
    if (!header) {
      if (rec.format !== MAGIC || (rec.version ?? 0) > VERSION) throw new Error('Not a Chess Stats backup file.');
      header = rec as Header;
      return;
    }
    switch (rec.t) {
      case 'game':
        games.push(rec.v as Game);
        if (games.length >= GAME_PAGE) await flushGames();
        break;
      case 'review':
        reviews.push(rec.v as StoredReview);
        if (reviews.length >= REVIEW_PAGE) await flushReviews();
        break;
      case 'annotation':
        annotations.push(rec.v as Annotation);
        if (annotations.length >= REVIEW_PAGE) await db.annotations.bulkPut(annotations.splice(0));
        break;
      case 'attempt':
        attempts.push(rec.v as PuzzleAttempt);
        break;
      case 'run':
        runs.push(rec.v as PuzzleRun);
        break;
      case 'drill':
        drills.push(rec.v as OpeningDrill);
        if (drills.length >= GAME_PAGE) await db.openingDrills.bulkPut(drills.splice(0));
        break;
    }
  };

  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buf += value;
    let start = 0;
    for (let nl = buf.indexOf('\n', start); nl >= 0; nl = buf.indexOf('\n', start)) {
      await handle(buf.slice(start, nl));
      start = nl + 1;
    }
    buf = buf.slice(start);
    if (done) break;
  }
  await handle(buf);
  if (!header) throw new Error('Not a Chess Stats backup file.');
  await flushGames();
  await flushReviews();
  if (annotations.length) await db.annotations.bulkPut(annotations);
  // practised lines merge by line, like games
  if (drills.length) await db.openingDrills.bulkPut(drills);
  await restoreMeta(header.usernames, header.puzzleRating, attempts, runs);
  out.puzzleResults = attempts.length;
  return out;
}

async function restoreLegacy(file: File): Promise<RestoreResult> {
  const data = JSON.parse(await file.text()) as {
    version?: number;
    usernames?: UsernameEntry[];
    games?: Game[];
    puzzleRating?: Glicko;
    puzzleAttempts?: PuzzleAttempt[];
    puzzleRuns?: PuzzleRun[];
  };
  if ((data.version !== 1 && data.version !== 2) || !Array.isArray(data.games))
    throw new Error('Not a Chess Stats backup file.');
  for (let i = 0; i < data.games.length; i += GAME_PAGE) await putGames(db, data.games.slice(i, i + GAME_PAGE));
  await restoreMeta(data.usernames, data.puzzleRating, data.puzzleAttempts ?? [], data.puzzleRuns ?? []);
  return { games: data.games.length, reviews: 0, puzzleResults: data.puzzleAttempts?.length ?? 0 };
}

/** Usernames and puzzle progress (version 2+): replaces what is here, ids included. */
async function restoreMeta(
  usernames: UsernameEntry[] | undefined,
  rating: Glicko | undefined,
  attempts: PuzzleAttempt[],
  runs: PuzzleRun[],
) {
  if (usernames?.length) await db.settings.put({ key: 'usernames', value: usernames });
  if (attempts.length) {
    await db.puzzleAttempts.clear();
    await db.puzzleAttempts.bulkPut(attempts);
  }
  if (runs.length) {
    await db.puzzleRuns.clear();
    await db.puzzleRuns.bulkPut(runs);
  }
  if (rating?.games) await puzzleStore.saveProfile(rating);
}
