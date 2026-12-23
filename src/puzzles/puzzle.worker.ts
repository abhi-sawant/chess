// Everything heavy about puzzles: unpacking and searching shards (20k puzzles each) and building puzzles from the
// user's reviewed games. Only the chosen puzzles go back to the page, never a whole shard.
import { db } from '../db/schema';
import { rng32, type PuzzleMeta } from './codec';
import { dailyPuzzle } from './daily';
import { buildMyPuzzles, type MineCache } from './fromGames';
import { pickPuzzle, type ChooseOpts } from './picker';
import { findPuzzle, loadMeta, loadShard, puzzleFromAttempt, savedMeta } from './source';
import type { ReviewMethod } from '../review/types';
import type { Puzzle } from './types';

export type PickRequest = Omit<ChooseOpts, 'rand'>;
export type PuzzleCall =
  | { op: 'pick'; opts: PickRequest }
  | { op: 'daily'; day: string }
  | { op: 'find'; id: string; ratingHint?: number }
  | { op: 'mine'; method: ReviewMethod };
export type PuzzleRequest = PuzzleCall & { n: number };
export type PuzzleReply = { n: number; result?: Puzzle | Puzzle[]; error?: string };

const rand = rng32(Date.now() & 0x7fffffff);
const mineCache: MineCache = new Map();

async function meta(): Promise<PuzzleMeta> {
  const m = await loadMeta();
  if (!m) throw new Error('The puzzle database could not be loaded.');
  return m;
}

/** The next puzzle; when a shard can't be downloaded, one from the shards already on this device. */
async function pick(opts: PickRequest): Promise<Puzzle | undefined> {
  const m = await meta();
  try {
    return await pickPuzzle(m, loadShard, { ...opts, rand });
  } catch (err) {
    const p = await pickPuzzle(await savedMeta(m), loadShard, { ...opts, rand });
    if (!p) throw err;
    return p;
  }
}

/** One puzzle by id; when no file has it (or can be downloaded), the line saved with an attempt at it. */
async function find(id: string, ratingHint?: number): Promise<Puzzle | undefined> {
  const saved = async () => {
    const tried = await db.puzzleAttempts.where('puzzleId').equals(id).toArray();
    return tried.map(puzzleFromAttempt).find(Boolean);
  };
  try {
    return (await findPuzzle(id, await meta(), ratingHint)) ?? (await saved());
  } catch (err) {
    const p = await saved();
    if (!p) throw err;
    return p;
  }
}

async function run(r: PuzzleCall): Promise<Puzzle | Puzzle[] | undefined> {
  switch (r.op) {
    case 'pick':
      return pick(r.opts);
    case 'daily':
      return dailyPuzzle(await meta(), loadShard, r.day);
    case 'find':
      return find(r.id, r.ratingHint);
    case 'mine':
      return buildMyPuzzles(db, mineCache, r.method);
  }
}

const post = (m: PuzzleReply) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent<PuzzleRequest>) => {
  const { n } = e.data;
  try {
    post({ n, result: await run(e.data) });
  } catch (err) {
    post({ n, error: (err as Error).message });
  }
};
