// How each kind of local data maps to sync items: its key, its change stamp, its wire form, and what wins
// when both this browser and the server changed it since the last sync.
import type { Annotation, ChessDB, Game, OpeningDrill, SettingsRow, UsernameEntry } from '../db/schema';
import { deleteGames, deleteReviews, putGames, putReviews } from '../db/gameFacts';
import { deriveMine } from '../import/deriveMine';
import { foldOldCard, isOldDrillId, withSideId } from '../openings/drillCard';
import { rederiveGames } from '../import/rederive';
import type { Glicko, PuzzleAttempt, PuzzleRun } from '../puzzles/types';
import type { StoredReview } from '../review/types';
import type { SyncKind } from './api';
import { hashValue } from './codec';

export interface Adapter<T = unknown> {
  kind: SyncKind;
  /** every local key with its current change stamp */
  stamps(): Promise<Map<string, string>>;
  /** local values for these keys (missing keys are absent from the map) */
  get(keys: string[]): Promise<Map<string, T>>;
  stampOf(v: T): string;
  /**
   * The stamp read from the content instead of the one it was sent with. For a kind whose stamp changed meaning: an app
   * from before that sends everything back with its old stamp, which must not look like a change (or like none).
   */
  wireStamp?(wire: unknown): string;
  /**
   * For a kind whose key changed: keys that older apps still send. The cloud copies stay as they are (those apps read
   * them) and `putOld` folds what they hold into the rows with today's keys.
   */
  isOldKey?(key: string): boolean;
  putOld?(wires: unknown[]): Promise<void>;
  /** false for a key of this kind that only a newer app understands: it is left for that version to pull */
  knows?(key: string): boolean;
  /** the JSON that is uploaded for a local value */
  toWire(v: T): Promise<unknown>;
  /** stores values that came from the server (wire form) */
  put(values: { key: string; wire: unknown }[]): Promise<void>;
  remove(keys: string[]): Promise<void>;
  /** both sides changed since the last sync: keep one, or return a merged wire value */
  resolve(local: T, remote: unknown): 'local' | 'remote' | { merged: unknown };
}

const CHUNK = 500;

async function chunked<T>(rows: T[], fn: (part: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += CHUNK) await fn(rows.slice(i, i + CHUNK));
}

async function usernamesOf(db: ChessDB): Promise<UsernameEntry[]> {
  const row = await db.settings.get('usernames');
  return row?.key === 'usernames' ? row.value : [];
}

async function rederive(db: ChessDB) {
  await rederiveGames(db, await usernamesOf(db));
}

function gameAdapter(db: ChessDB): Adapter<Game> {
  return {
    kind: 'game',
    async stamps() {
      return new Map((await db.games.toCollection().primaryKeys()).map((k) => [k, '1']));
    },
    async get(keys) {
      return byKey(keys, await db.games.bulkGet(keys));
    },
    // a game's content never changes (its id is a fingerprint of it)
    stampOf: () => '1',
    // my* fields depend on this browser's usernames and are re-derived where the game lands
    async toWire(g) {
      const { myColor: _c, myResult: _r, myRating: _m, oppRating: _o, opponent: _p, importId: _i, ...rest } = g;
      return rest;
    },
    async put(values) {
      if (!values.length) return;
      const usernames = await usernamesOf(db);
      await chunked(
        values.map((v) => deriveMine(v.wire as Game, usernames)),
        (part) => putGames(db, part),
      );
    },
    async remove(keys) {
      await chunked(keys, (part) => deleteGames(db, part));
      // "Delete all games" on another device: like `clearGames`, the next site sync has to fetch everything again
      if (keys.length && (await db.games.count()) === 0) {
        await db.chesscomMonths.clear();
        await db.lichessSync.clear();
      }
    },
    resolve: () => 'remote',
  };
}

function reviewAdapter(db: ChessDB): Adapter<StoredReview> {
  return {
    kind: 'review',
    async stamps() {
      const m = new Map<string, string>();
      await db.reviews.orderBy('createdAt').eachKey((k, c) => {
        m.set(c.primaryKey, k as string);
      });
      return m;
    },
    async get(keys) {
      return byKey(keys, await db.reviews.bulkGet(keys));
    },
    stampOf: (r) => r.createdAt,
    async toWire(r) {
      return r;
    },
    async put(values) {
      // a review from a device that predates stored scores gets them from the background filler (review/scoresFill.ts)
      await chunked(
        values.map((v) => v.wire as StoredReview),
        (part) => putReviews(db, part),
      );
    },
    async remove(keys) {
      await chunked(keys, (part) => deleteReviews(db, part));
    },
    // the newer analysis format wins, then the more recent analysis
    resolve(local, remote) {
      const r = remote as StoredReview;
      if (r.version !== local.version) return r.version > local.version ? 'remote' : 'local';
      return r.createdAt >= local.createdAt ? 'remote' : 'local';
    },
  };
}

function annotationAdapter(db: ChessDB): Adapter<Annotation> {
  return {
    kind: 'annotation',
    async stamps() {
      const m = new Map<string, string>();
      await db.annotations.orderBy('updatedAt').eachKey((k, c) => {
        m.set(c.primaryKey, k as string);
      });
      return m;
    },
    async get(keys) {
      return byKey(keys, await db.annotations.bulkGet(keys));
    },
    stampOf: (a) => a.updatedAt,
    async toWire(a) {
      return a;
    },
    async put(values) {
      await chunked(
        values.map((v) => v.wire as Annotation),
        (part) => db.annotations.bulkPut(part),
      );
    },
    async remove(keys) {
      await chunked(keys, (part) => db.annotations.bulkDelete(part));
    },
    resolve: (local, remote) => ((remote as Annotation).updatedAt >= local.updatedAt ? 'remote' : 'local'),
  };
}

/** Opening trainer practice progress, one card per line and side; the most recent practice wins. */
function drillAdapter(db: ChessDB): Adapter<OpeningDrill> {
  return {
    kind: 'openingDrill',
    async stamps() {
      const m = new Map<string, string>();
      await db.openingDrills.orderBy('updatedAt').eachKey((k, c) => {
        m.set(c.primaryKey, k as string);
      });
      return m;
    },
    async get(keys) {
      return byKey(keys, await db.openingDrills.bulkGet(keys));
    },
    stampOf: (d) => d.updatedAt,
    async toWire(d) {
      return d;
    },
    async put(values) {
      await chunked(
        values.map((v) => v.wire as OpeningDrill),
        (part) => db.openingDrills.bulkPut(part),
      );
    },
    // versions before 3.0.0 have one card for both sides of a line
    isOldKey: isOldDrillId,
    async putOld(wires) {
      await db.transaction('rw', db.openingDrills, async () => {
        for (const old of wires as OpeningDrill[]) {
          const mine = await db.openingDrills.get(withSideId(old).id);
          const card = foldOldCard(mine, old);
          if (card !== mine) await db.openingDrills.put(card);
        }
      });
    },
    async remove(keys) {
      await chunked(keys, (part) => db.openingDrills.bulkDelete(part));
    },
    resolve: (local, remote) => ((remote as OpeningDrill).updatedAt >= local.updatedAt ? 'remote' : 'local'),
  };
}

const SETTING_KEYS = ['usernames', 'puzzleRating'] as const;
type SyncedSetting = Extract<SettingsRow, { key: (typeof SETTING_KEYS)[number] }>;

function settingAdapter(db: ChessDB): Adapter<SyncedSetting> {
  return {
    kind: 'setting',
    knows: (key) => (SETTING_KEYS as readonly string[]).includes(key),
    async stamps() {
      const rows = await db.settings.bulkGet([...SETTING_KEYS]);
      return new Map(rows.filter(Boolean).map((r) => [r!.key, hashValue(r!.value)]));
    },
    async get(keys) {
      const ok = keys.filter((k): k is SyncedSetting['key'] => (SETTING_KEYS as readonly string[]).includes(k));
      return byKey(ok, (await db.settings.bulkGet(ok)) as (SyncedSetting | undefined)[]);
    },
    stampOf: (r) => hashValue(r.value),
    async toWire(r) {
      return r.value;
    },
    async put(values) {
      for (const { key, wire } of values) {
        if (key === 'usernames') {
          await db.settings.put({ key, value: wire as UsernameEntry[] });
          await rederive(db);
        } else if (key === 'puzzleRating') {
          await db.settings.put({ key, value: wire as Glicko });
        }
      }
    },
    async remove(keys) {
      for (const k of keys) {
        if (k === 'puzzleRating') await db.settings.delete(k);
        // usernames are never deleted remotely: an empty list is a value, not a delete
      }
    },
    resolve(local, remote) {
      if (local.key === 'usernames') {
        const all = [...local.value, ...(remote as UsernameEntry[])];
        const seen = new Set<string>();
        const merged = all.filter((u) => {
          const id = `${u.platform}:${u.name.toLowerCase()}`;
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        return merged.length === local.value.length ? 'local' : { merged };
      }
      // puzzle rating: the side with more rated puzzles behind it wins
      return (remote as Glicko).games >= local.value.games ? 'remote' : 'local';
    },
  };
}

const runKey = (r: Pick<PuzzleRun, 'mode' | 'at'>) => `${r.mode}|${r.at}`;
const runStamp = (r: PuzzleRun) => String(r.rev ?? 1);
const attemptKey = (a: Pick<PuzzleAttempt, 'at' | 'puzzleId'>) => `${a.at}|${a.puzzleId}`;

function runAdapter(db: ChessDB): Adapter<PuzzleRun> {
  return {
    kind: 'puzzleRun',
    async stamps() {
      return new Map((await db.puzzleRuns.toArray()).map((r) => [runKey(r), runStamp(r)]));
    },
    async get(keys) {
      const want = new Set(keys);
      return new Map((await db.puzzleRuns.toArray()).filter((r) => want.has(runKey(r))).map((r) => [runKey(r), r]));
    },
    // a run is saved after every puzzle, each time with a higher rev
    stampOf: runStamp,
    // versions before 3.0.0 stamp every run '1'
    wireStamp: (wire) => runStamp(wire as PuzzleRun),
    async toWire(r) {
      const { id: _id, ...rest } = r;
      return rest;
    },
    async put(values) {
      const mine = new Map((await db.puzzleRuns.toArray()).map((r) => [runKey(r), r]));
      const rows = values.map(({ key, wire }) => {
        const r = { ...(wire as PuzzleRun) };
        delete r.id;
        const old = mine.get(key);
        if (!old) return r;
        // an older device can send a run back as it was; ours is written again so that the next sync uploads it
        return (old.rev ?? 1) > (r.rev ?? 1) ? old : { ...r, id: old.id };
      });
      await chunked(rows, (part) => db.puzzleRuns.bulkPut(part));
      // attempts can arrive before their run, because the run is pushed again whenever it grows: link them now
      const waiting = await db.puzzleAttempts.filter((a) => a.runKey !== undefined).toArray();
      if (!waiting.length) return;
      const runIds = new Map((await db.puzzleRuns.toArray()).map((r) => [runKey(r), r.id]));
      const linked = waiting
        .filter((a) => runIds.has(a.runKey!))
        .map(({ runKey: rk, ...a }) => ({ ...a, runId: runIds.get(rk!) }));
      await chunked(linked, (part) => db.puzzleAttempts.bulkPut(part));
    },
    async remove(keys) {
      const want = new Set(keys);
      const ids = (await db.puzzleRuns.toArray()).filter((r) => want.has(runKey(r))).map((r) => r.id!);
      await db.puzzleRuns.bulkDelete(ids);
    },
    // the copy that was saved more often has got further
    resolve: (local, remote) => (((remote as PuzzleRun).rev ?? 1) >= (local.rev ?? 1) ? 'remote' : 'local'),
  };
}

/** Wire form of an attempt: the local run id is replaced by the run's sync key. */
type WireAttempt = Omit<PuzzleAttempt, 'id' | 'runId'>;

function attemptAdapter(db: ChessDB): Adapter<PuzzleAttempt> {
  return {
    kind: 'puzzleAttempt',
    async stamps() {
      return new Map((await db.puzzleAttempts.toArray()).map((a) => [attemptKey(a), String(a.vote ?? 0)]));
    },
    async get(keys) {
      const want = new Set(keys);
      return new Map(
        (await db.puzzleAttempts.toArray()).filter((a) => want.has(attemptKey(a))).map((a) => [attemptKey(a), a]),
      );
    },
    stampOf: (a) => String(a.vote ?? 0),
    async toWire(a) {
      const { id: _id, runId, ...rest } = a;
      const run = runId === undefined ? undefined : await db.puzzleRuns.get(runId);
      return { ...rest, runKey: run ? runKey(run) : rest.runKey } satisfies WireAttempt;
    },
    async put(values) {
      const runIds = new Map((await db.puzzleRuns.toArray()).map((r) => [runKey(r), r.id!]));
      const ids = new Map((await db.puzzleAttempts.toArray()).map((a) => [attemptKey(a), a.id!]));
      const rows: PuzzleAttempt[] = values.map(({ key, wire }) => {
        const { runKey: rk, ...rest } = wire as WireAttempt & { id?: number; runId?: number };
        delete rest.id;
        delete rest.runId;
        const runId = rk ? runIds.get(rk) : undefined;
        const a: PuzzleAttempt = { ...rest, runId };
        if (rk && runId === undefined) a.runKey = rk; // linked when the run arrives (runAdapter)
        const id = ids.get(key);
        if (id !== undefined) a.id = id;
        return a;
      });
      await chunked(rows, (part) => db.puzzleAttempts.bulkPut(part));
    },
    async remove(keys) {
      const want = new Set(keys);
      const ids = (await db.puzzleAttempts.toArray()).filter((a) => want.has(attemptKey(a))).map((a) => a.id!);
      await db.puzzleAttempts.bulkDelete(ids);
    },
    // only the vote changes after an attempt is recorded: keep a vote over no vote
    resolve: (local, remote) =>
      local.vote !== undefined && (remote as WireAttempt).vote === undefined ? 'local' : 'remote',
  };
}

function byKey<T>(keys: string[], values: (T | undefined)[]): Map<string, T> {
  const m = new Map<string, T>();
  values.forEach((v, i) => {
    if (v !== undefined) m.set(keys[i], v);
  });
  return m;
}

/**
 * All adapters, in the order items are applied and pushed: usernames before games (so games derive
 * my* fields), runs before attempts (so attempts can find their run).
 */
export function makeAdapters(db: ChessDB): Adapter[] {
  return [
    settingAdapter(db),
    gameAdapter(db),
    reviewAdapter(db),
    annotationAdapter(db),
    runAdapter(db),
    attemptAdapter(db),
    drillAdapter(db),
  ] as Adapter[];
}

/** Everything this version of the app can store: each kind, and each synced setting (a kind that grows by key). */
export const KNOWN: string[] = [
  ...(['setting', 'game', 'review', 'annotation', 'puzzleRun', 'puzzleAttempt', 'openingDrill'] satisfies SyncKind[]),
  ...SETTING_KEYS.map((k) => `setting:${k}`),
];
