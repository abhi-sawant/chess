import Dexie, { type Table } from 'dexie';
import { readPrefs, restorePrefs, type SavedPrefs } from './backupPrefs';
import { db, getUsernames, type Game, type OpeningDrill, type StoredAnalysis, type UsernameEntry } from './db/schema';
import { rederiveGames } from './import/rederive';
import { withSideId } from './openings/drillCard';
import { puzzleStore, settleRating } from './puzzles/store';
import type { Glicko, PuzzleAttempt, PuzzleRun } from './puzzles/types';
import type { SyncKind } from './sync/api';
import { makeAdapters, type Adapter } from './sync/kinds';

/**
 * Backup file, version 5: newline-delimited JSON, one record per line, so a library of 50k games and its reviews is
 * written and read a page at a time instead of as one giant string (which can exceed the browser's string limit).
 * Line 1 is the header; every other line is `{"t": <kind>, "v": <record>}`.
 * Version 5 added the record counts and the preferences (backupPrefs.ts) to the header and the missed puzzles on repeat (`card`) and the stars and lessons of games
 * (`mark`), the puzzle sets (`set`), the repertoire and the saved analyses, version 4 the opening trainer's practised lines (`drill`). Versions
 * 1 and 2 were a single JSON object (games, usernames, puzzle progress); restore still reads them all.
 *
 * Restore only ever adds: a record that is missing here is stored, and of a record that is on both sides the newer one
 * stays, by the same keys and rules as the account sync (sync/kinds.ts). So an old file can't undo newer work, and the
 * next sync has nothing to delete from the cloud copy.
 */
const MAGIC = 'chess-stats-backup';
const VERSION = 5;

/** The kinds of record, in the order they are restored: a run before its attempts, which point to it. */
const KINDS = [
  'game',
  'review',
  'annotation',
  'run',
  'attempt',
  'drill',
  'card',
  'set',
  'mark',
  'repertoire',
  'analysis',
] as const;
export type BackupKind = (typeof KINDS)[number];
export type BackupCounts = Record<BackupKind, number>;
const noCounts = () => Object.fromEntries(KINDS.map((k) => [k, 0])) as BackupCounts;

interface Header {
  format: typeof MAGIC;
  version: number;
  exportedAt: string;
  usernames: UsernameEntry[];
  puzzleRating?: Glicko;
  /** records in the file (version 5+), which shows when the end is missing */
  counts?: BackupCounts;
  /** small preferences and the analysis board (version 5+) */
  prefs?: SavedPrefs;
}

/** The old single-object file. */
interface LegacyFile {
  version: 1 | 2;
  exportedAt?: string;
  usernames?: UsernameEntry[];
  games: Game[];
  puzzleRating?: Glicko;
  puzzleAttempts?: PuzzleAttempt[];
  puzzleRuns?: PuzzleRun[];
}

const GAME_PAGE = 500;
const REVIEW_PAGE = 25; // reviews are tens of KB each
const BIG: ReadonlySet<BackupKind> = new Set(['review', 'annotation', 'analysis']);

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

const lines = (tag: BackupKind, rows: unknown[]) => rows.map((v) => JSON.stringify({ t: tag, v })).join('\n') + '\n';

export async function buildBackup(): Promise<Blob> {
  const counts = noCounts();
  const parts: Blob[] = [];
  // each page becomes its own Blob, which the browser can keep outside the JS heap
  const add = (tag: BackupKind, rows: unknown[]) => {
    counts[tag] += rows.length;
    if (rows.length) parts.push(new Blob([lines(tag, rows)]));
  };
  await eachPage(db.games, GAME_PAGE, (r) => add('game', r));
  await eachPage(db.reviews, REVIEW_PAGE, (r) => add('review', r));
  await eachPage(db.annotations, REVIEW_PAGE, (r) => add('annotation', r));
  add('run', await db.puzzleRuns.toArray());
  add('attempt', await db.puzzleAttempts.toArray());
  await eachPage(db.openingDrills, GAME_PAGE, (r) => add('drill', r));
  await eachPage(db.puzzleCards, GAME_PAGE, (r) => add('card', r));
  await eachPage(db.puzzleSets, REVIEW_PAGE, (r) => add('set', r));
  await eachPage(db.repertoire, GAME_PAGE, (r) => add('repertoire', r));
  await eachPage(db.analyses, REVIEW_PAGE, (r) => add('analysis', r));
  await eachPage(db.gameMarks, GAME_PAGE, (r) => add('mark', r));
  // written last, when the counts are known, but the first line of the file
  const header: Header = {
    format: MAGIC,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    usernames: await getUsernames(),
    puzzleRating: await puzzleStore.profile(),
    counts,
    prefs: readPrefs(),
  };
  return new Blob([JSON.stringify(header) + '\n', ...parts], { type: 'application/x-ndjson' });
}

// ---- reading

const NOT_A_BACKUP = 'Not a Chess Stats backup file.';

const isStream = async (file: Blob) => (await file.slice(0, 80).text()).startsWith(`{"format":"${MAGIC}"`);

/** Calls `fn` with every line of a file, without ever holding the whole file. */
async function eachLine(file: Blob, fn: (line: string) => void | Promise<void>) {
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buf += value;
    let start = 0;
    for (let nl = buf.indexOf('\n', start); nl >= 0; nl = buf.indexOf('\n', start)) {
      await fn(buf.slice(start, nl));
      start = nl + 1;
    }
    buf = buf.slice(start);
    if (done) break;
  }
  if (buf) await fn(buf);
}

function parseHeader(line: string): Partial<Header> {
  let h: Partial<Header>;
  try {
    h = JSON.parse(line) as Partial<Header>;
  } catch {
    return {}; // only this line is damaged: the records after it can still be read
  }
  if ((h.version ?? 0) > VERSION) throw new Error('This backup was made by a newer version of Chess Stats.');
  return h;
}

async function readLegacy(file: Blob): Promise<LegacyFile> {
  let data: Partial<LegacyFile> | null;
  try {
    data = JSON.parse(await file.text()) as Partial<LegacyFile> | null;
  } catch {
    throw new Error('This is not a Chess Stats backup file, or it is damaged. Nothing was restored.');
  }
  if ((data?.version !== 1 && data?.version !== 2) || !Array.isArray(data.games)) throw new Error(NOT_A_BACKUP);
  return data as LegacyFile;
}

export interface BackupInfo {
  exportedAt?: string;
  usernames: UsernameEntry[];
  /** records found in the file */
  counts: BackupCounts;
  /** records the file should hold but doesn't (known from version 5 on) */
  missing: number;
}

const missingFrom = (expected: BackupCounts | undefined, found: BackupCounts) =>
  expected ? KINDS.reduce((n, k) => n + Math.max(0, (expected[k] ?? 0) - found[k]), 0) : 0;

/** What a backup file holds, to show before restoring it. Records are counted, not parsed. */
export async function inspectBackup(file: Blob): Promise<BackupInfo> {
  const counts = noCounts();
  if (!(await isStream(file))) {
    const old = await readLegacy(file);
    counts.game = old.games.length;
    counts.run = old.puzzleRuns?.length ?? 0;
    counts.attempt = old.puzzleAttempts?.length ?? 0;
    return { exportedAt: old.exportedAt, usernames: old.usernames ?? [], counts, missing: 0 };
  }
  let header: Partial<Header> | undefined;
  await eachLine(file, (line) => {
    if (!header) {
      header = parseHeader(line);
      return;
    }
    const kind = /^\{"t":"(\w+)"/.exec(line)?.[1] as BackupKind | undefined;
    if (kind && kind in counts && /\}\s*$/.test(line)) counts[kind]++;
  });
  return {
    exportedAt: header?.exportedAt,
    usernames: header?.usernames ?? [],
    counts,
    missing: missingFrom(header?.counts, counts),
  };
}

export interface RestoreResult {
  /** records that were not here before */
  added: BackupCounts;
  /** records the file had a newer copy of */
  updated: number;
  /** records already here, the same or newer */
  kept: number;
  /** preferences or the analysis board were taken from the file */
  prefs?: boolean;
  /** lines that could not be read */
  damaged: number;
  /** records the file should hold but doesn't */
  missing: number;
  /** why the restore stopped before the end; what was restored until then stays */
  error?: string;
}

/** The fields without which a record can't be stored or would break a page. */
const VALID: Record<BackupKind, (v: Record<string, unknown>) => boolean> = {
  game: (v) => [v.id, v.white, v.black, v.pgn].every((x) => typeof x === 'string') && Array.isArray(v.moves),
  review: (v) => typeof v.gameId === 'string' && Array.isArray(v.plies),
  annotation: (v) => typeof v.gameId === 'string' && !!v.tree,
  run: (v) => typeof v.mode === 'string' && typeof v.at === 'string',
  attempt: (v) => typeof v.puzzleId === 'string' && typeof v.at === 'string',
  drill: (v) => [v.slug, v.side, v.due, v.updatedAt].every((x) => typeof x === 'string') && Array.isArray(v.sans),
  card: (v) => [v.id, v.due, v.updatedAt].every((x) => typeof x === 'string'),
  set: (v) =>
    [v.id, v.createdAt, v.updatedAt].every((x) => typeof x === 'string') &&
    Array.isArray(v.puzzles) &&
    Array.isArray(v.cycles),
  mark: (v) => [v.gameId, v.note, v.updatedAt].every((x) => typeof x === 'string'),
  repertoire: (v) =>
    [v.id, v.side, v.epd, v.san, v.updatedAt].every((x) => typeof x === 'string') && Array.isArray(v.path),
  analysis: (v) =>
    [v.id, v.name, v.nodeId, v.updatedAt].every((x) => typeof x === 'string') &&
    !!(v.tree as StoredAnalysis['tree'] | undefined)?.nodes?.m0 &&
    !!v.shapes,
};

const SYNC_KIND: Record<BackupKind, SyncKind> = {
  game: 'game',
  review: 'review',
  annotation: 'annotation',
  run: 'puzzleRun',
  attempt: 'puzzleAttempt',
  drill: 'openingDrill',
  card: 'puzzleCard',
  set: 'puzzleSet',
  mark: 'gameMark',
  repertoire: 'repertoire',
  analysis: 'analysis',
};

type Item = { key: string; wire: unknown };

/**
 * Stores what is missing here and what the file has a newer copy of. Reading and writing are one transaction, so a
 * sync or a note saved meanwhile can't be overwritten with the older copy.
 */
async function merge(adapter: Adapter, items: Item[]): Promise<{ added: number; updated: number }> {
  const tables = [
    db.games,
    db.gameFacts,
    db.deletedGames,
    db.reviews,
    db.annotations,
    db.openingDrills,
    db.puzzleRuns,
    db.puzzleAttempts,
    db.puzzleCards,
    db.puzzleSets,
    db.gameMarks,
    db.repertoire,
    db.analyses,
    db.settings,
  ];
  return db.transaction('rw', tables, async () => {
    const unique = new Map(items.map((i) => [i.key, i.wire]));
    const local = await adapter.get([...unique.keys()]);
    const puts: Item[] = [];
    let updated = 0;
    for (const [key, wire] of unique) {
      const mine = local.get(key);
      if (mine === undefined) puts.push({ key, wire });
      else if (adapter.stampOf(mine) !== adapter.stampOf(wire)) {
        const newer = await newerCopy(adapter, mine, wire);
        if (newer === undefined) continue;
        puts.push({ key, wire: newer });
        updated++;
      }
    }
    if (puts.length) await adapter.put(puts);
    return { added: puts.length - updated, updated };
  });
}

/** What to store over `mine`, or undefined when the copy here stays. */
async function newerCopy(adapter: Adapter, mine: unknown, wire: unknown): Promise<unknown> {
  if (adapter.kind === 'puzzleAttempt') {
    // a vote has no time: the file can fill in a missing one, not change the one given here
    if ((mine as PuzzleAttempt).vote !== undefined) return undefined;
    return { ...((await adapter.toWire(mine)) as object), vote: (wire as PuzzleAttempt).vote };
  }
  const wins = adapter.resolve(mine, wire);
  // never a mix of both: what the file has and this copy lost may have been removed on purpose
  if (typeof wins === 'object') return adapter.stampOf(wire) > adapter.stampOf(mine) ? wire : undefined;
  return wins === 'remote' ? wire : undefined;
}

/** Restores a backup of any version by merging it into what is here. `onProgress`: records handled so far. */
export async function restoreBackup(file: Blob, onProgress?: (done: number) => void): Promise<RestoreResult> {
  const out: RestoreResult = { added: noCounts(), updated: 0, kept: 0, damaged: 0, missing: 0 };
  const found = noCounts();
  const adapters = new Map(makeAdapters(db).map((a) => [a.kind, a]));
  const adapterOf = (kind: BackupKind) => adapters.get(SYNC_KIND[kind])!;
  const settings = adapters.get('setting')!;
  const waiting: Record<BackupKind, Item[]> = {
    game: [],
    review: [],
    annotation: [],
    run: [],
    attempt: [],
    drill: [],
    card: [],
    set: [],
    mark: [],
    repertoire: [],
    analysis: [],
  };
  /** the run each attempt belongs to: attempts name it by the id it had in the file's browser */
  const runKeys = new Map<number, string>();
  let done = 0;

  const flush = async (kind: BackupKind) => {
    const items = waiting[kind].splice(0);
    if (!items.length) return;
    const r = await merge(adapterOf(kind), items);
    out.added[kind] += r.added;
    out.updated += r.updated;
    out.kept += items.length - r.added - r.updated;
    done += items.length;
    onProgress?.(done);
  };

  const add = async (kind: BackupKind, value: unknown) => {
    const v = value as Record<string, unknown> | null | undefined;
    if (!v || !VALID[kind](v)) {
      out.damaged++;
      return;
    }
    found[kind]++;
    waiting[kind].push(await toItem(kind, v, adapterOf(kind), runKeys));
    // runs and attempts wait for the end: their adapters read the whole table on every call
    if (kind === 'run' || kind === 'attempt') return;
    if (waiting[kind].length >= (BIG.has(kind) ? REVIEW_PAGE : GAME_PAGE)) await flush(kind);
  };

  /** Before the games, so they are matched to you as they are stored. */
  const start = async (h: Pick<Partial<Header>, 'usernames' | 'puzzleRating'>) => {
    const names = Array.isArray(h.usernames) ? h.usernames : [];
    if (names.length) {
      const value = mergeUsernames(await getUsernames(), names);
      await db.settings.put({ key: 'usernames', value });
    }
    if (h.puzzleRating?.games) {
      const mine = (await settings.get(['puzzleRating'])).get('puzzleRating') as { value: Glicko } | undefined;
      // the rating with more puzzles behind it, as in the sync
      if (!mine || h.puzzleRating.games > mine.value.games) await puzzleStore.saveProfile(h.puzzleRating);
    }
  };

  let header: Partial<Header> | undefined;
  const legacy = (await isStream(file)) ? undefined : await readLegacy(file);
  try {
    if (legacy) {
      await start(legacy);
      for (const g of legacy.games) await add('game', g);
      for (const r of legacy.puzzleRuns ?? []) await add('run', r);
      for (const a of legacy.puzzleAttempts ?? []) await add('attempt', a);
    } else {
      await eachLine(file, async (line) => {
        if (!line.trim()) return;
        if (!header) {
          header = parseHeader(line);
          if (!header.format) out.damaged++;
          await start(header);
          out.prefs = restorePrefs(header.prefs);
          return;
        }
        let rec: { t?: BackupKind; v?: unknown } | null;
        try {
          rec = JSON.parse(line) as typeof rec;
        } catch {
          rec = null;
        }
        if (rec?.t && KINDS.includes(rec.t)) await add(rec.t, rec.v);
        else out.damaged++;
      });
    }
    for (const kind of KINDS) await flush(kind);
    if (out.added.attempt) await settleRating(db);
  } catch (e) {
    if (!legacy && !header) throw e; // refused before anything was stored
    out.error = (e as Error).message || 'The browser could not store the data.';
  }
  // the username list may have grown, and the games that were here already have to follow it
  await rederiveGames(db, await getUsernames()).catch((e: Error) => (out.error ??= e.message));
  // a damaged line is reported as such, not once more as missing
  if (!out.error) out.missing = Math.max(0, missingFrom(header?.counts, found) - out.damaged);
  return out;
}

/** A record of the file as the sync would send it: local ids are replaced by keys that mean the same everywhere. */
async function toItem(
  kind: BackupKind,
  v: Record<string, unknown>,
  adapter: Adapter,
  runKeys: Map<number, string>,
): Promise<Item> {
  if (kind === 'game') return { key: v.id as string, wire: await adapter.toWire(v) };
  if (kind === 'run') {
    const { id, ...run } = v as unknown as PuzzleRun;
    const key = `${run.mode}|${run.at}`;
    if (id !== undefined) runKeys.set(id, key);
    return { key, wire: run };
  }
  if (kind === 'attempt') {
    const { id: _id, runId, ...a } = v as unknown as PuzzleAttempt;
    // a file lists its runs before its attempts
    const runKey = runId === undefined ? undefined : runKeys.get(runId);
    return { key: `${a.at}|${a.puzzleId}`, wire: runKey ? { ...a, runKey } : a };
  }
  if (kind === 'drill') {
    // files from before 3.0.0 have one card for both sides of a line
    const drill = withSideId(v as unknown as OpeningDrill);
    return { key: drill.id, wire: drill };
  }
  if (kind === 'card' || kind === 'set' || kind === 'repertoire' || kind === 'analysis')
    return { key: v.id as string, wire: v };
  return { key: v.gameId as string, wire: v };
}

/** Both lists, without a name twice. */
export function mergeUsernames(mine: UsernameEntry[], theirs: UsernameEntry[]): UsernameEntry[] {
  const seen = new Set<string>();
  return [...mine, ...theirs].filter((u) => {
    const id = `${u.platform}:${u.name.toLowerCase()}`;
    return !seen.has(id) && !!seen.add(id);
  });
}

// ---- wording

const NAMES: Record<BackupKind, [one: string, many: string]> = {
  game: ['game', 'games'],
  review: ['review', 'reviews'],
  annotation: ['game with notes', 'games with notes'],
  run: ['puzzle run', 'puzzle runs'],
  attempt: ['puzzle result', 'puzzle results'],
  drill: ['practised opening line', 'practised opening lines'],
  card: ['puzzle on repeat', 'puzzles on repeat'],
  set: ['puzzle set', 'puzzle sets'],
  mark: ['starred game or lesson', 'starred games and lessons'],
  repertoire: ['repertoire move', 'repertoire moves'],
  analysis: ['saved analysis', 'saved analyses'],
};

/** "1,203 games", "1 review", ...: one entry per kind there is any of. */
export function describeCounts(c: BackupCounts): string[] {
  return KINDS.filter((k) => c[k] > 0).map((k) => `${c[k].toLocaleString()} ${NAMES[k][c[k] === 1 ? 0 : 1]}`);
}

/** What a finished restore did, and what is wrong with the file. */
export function describeRestore(r: RestoreResult): string {
  const n = (v: number, one: string, many: string) => `${v.toLocaleString()} ${v === 1 ? one : many}`;
  const added = describeCounts(r.added);
  const s = [added.length ? `Restored ${added.join(', ')}.` : 'Nothing new was in the backup.'];
  if (r.prefs) s.push('Preferences that were not set here were taken from it.');
  if (r.updated)
    s.push(`Updated ${n(r.updated, 'record', 'records')} that ${r.updated === 1 ? 'was' : 'were'} older here.`);
  if (r.kept)
    s.push(
      `${n(r.kept, 'record was', 'records were')} already here and stayed as ${r.kept === 1 ? 'it is' : 'they are'}.`,
    );
  if (r.error) s.push(`The restore stopped before the end: ${r.error}`);
  if (r.damaged) s.push(`${n(r.damaged, 'damaged line was', 'damaged lines were')} skipped.`);
  if (r.missing) s.push(`The file is incomplete: ${n(r.missing, 'record is', 'records are')} missing from it.`);
  return s.join(' ');
}
