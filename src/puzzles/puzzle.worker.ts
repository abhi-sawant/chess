// Everything heavy about puzzles: unpacking and searching shards (20k puzzles each) and building puzzles from the
// user's reviewed games. Only the chosen puzzles go back to the page, never a whole shard.
import { db } from '../db/schema';
import { rng32, type PuzzleMeta } from './codec';
import { dailyPuzzle } from './daily';
import { buildMyPuzzles, ownPuzzle, type MineCache } from './fromGames';
import { missingFor, pickPuzzle, type ChooseOpts } from './picker';
import {
  findPuzzle,
  freeShards,
  loadedFiles,
  loadMeta,
  loadShard,
  puzzleFromAttempt,
  savedFiles,
  type FindOpts,
} from './source';
import type { ReviewMethod } from '../review/types';
import type { Puzzle } from './types';

export type PickRequest = Omit<ChooseOpts, 'rand'>;
export type PuzzleCall =
  | { op: 'pick'; opts: PickRequest }
  | { op: 'daily'; day: string }
  | { op: 'find'; id: string; ratingHint?: number; everywhere?: boolean }
  /** download the files a run will need around these ratings, unless some are here already */
  | { op: 'ready'; targets: number[] }
  | { op: 'mine'; method: ReviewMethod }
  | { op: 'own'; id: string; method: ReviewMethod };
/** `cancel`: the page no longer needs the answer to call `n`. `free`: nothing is needed for now */
export type PuzzleRequest = (PuzzleCall | { op: 'cancel' } | { op: 'free' }) & { n: number };
export type PuzzleReply = {
  n: number;
  result?: Puzzle | Puzzle[];
  error?: string;
  /** still searching: files gone through, out of how many */
  progress?: [number, number];
};

const rand = rng32(Date.now() & 0x7fffffff);
const mineCache: MineCache = new Map();
const running = new Map<number, AbortController>();

async function meta(): Promise<PuzzleMeta> {
  const m = await loadMeta();
  if (!m) throw new Error('The puzzle database could not be loaded.');
  return m;
}

/** The next puzzle; when a shard can't be downloaded, one from the shards already on this device. */
async function pick(opts: PickRequest): Promise<Puzzle | undefined> {
  const m = await meta();
  const saved = await savedFiles(m);
  const here = { loaded: loadedFiles(), saved };
  try {
    return await pickPuzzle(m, loadShard, { ...opts, rand }, here);
  } catch (err) {
    const onDevice = { ...m, shards: m.shards.filter((s) => saved.has(s.file)) };
    const p = await pickPuzzle(onDevice, loadShard, { ...opts, rand }, here);
    if (!p) throw err;
    return p;
  }
}

/**
 * One puzzle by id; when no file has it (or can be downloaded), the line saved with an attempt at it. For a link
 * without a rating that line does without a download; an attempt from before lines were saved still knows the rating.
 */
async function find(id: string, o: FindOpts): Promise<Puzzle | undefined> {
  const tried = await db.puzzleAttempts.where('puzzleId').equals(id).toArray();
  const saved = tried.map(puzzleFromAttempt).find(Boolean);
  const ratingHint = o.ratingHint ?? (saved ? undefined : tried[0]?.puzzleRating);
  try {
    return (await findPuzzle(id, await meta(), { ...o, ratingHint })) ?? saved;
  } catch (err) {
    if (!saved) throw err;
    return saved;
  }
}

/** An own-game puzzle built from its game, or as an attempt at it remembers it. */
async function own(id: string, method: ReviewMethod): Promise<Puzzle | undefined> {
  const built = await ownPuzzle(db, id, method).catch(() => undefined);
  if (built) return built;
  return (await db.puzzleAttempts.where('puzzleId').equals(id).toArray()).map(puzzleFromAttempt).find(Boolean);
}

async function ready(targets: number[]): Promise<undefined> {
  const m = await meta();
  for (const file of missingFor(m, targets, await savedFiles(m))) await loadShard(file, m);
}

async function run(r: PuzzleCall, n: number, signal: AbortSignal): Promise<Puzzle | Puzzle[] | undefined> {
  switch (r.op) {
    case 'pick':
      return pick(r.opts);
    case 'daily':
      return dailyPuzzle(await meta(), loadShard, r.day);
    case 'find':
      return find(r.id, {
        ratingHint: r.ratingHint,
        everywhere: r.everywhere,
        signal,
        onProgress: (done, of) => post({ n, progress: [done, of] }),
      });
    case 'ready':
      return ready(r.targets);
    case 'mine':
      return buildMyPuzzles(db, mineCache, r.method);
    case 'own':
      return own(r.id, r.method);
  }
}

const post = (m: PuzzleReply) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent<PuzzleRequest>) => {
  const { n } = e.data;
  if (e.data.op === 'cancel') {
    running.get(n)?.abort();
    return;
  }
  if (e.data.op === 'free') {
    freeShards();
    mineCache.clear();
    return;
  }
  const abort = new AbortController();
  running.set(n, abort);
  try {
    post({ n, result: await run(e.data, n, abort.signal) });
  } catch (err) {
    post({ n, error: (err as Error).message });
  } finally {
    running.delete(n);
  }
};
