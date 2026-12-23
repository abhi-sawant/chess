import type { ChessDB, Game } from '../db/schema';
import { SanBoard } from './sanBoard';

/**
 * Which games went through which position in their first moves, whatever the move order: `db.positions`. Derived from
 * the games and local only, never synced or backed up; `fillPositions` keeps it in step in the background worker.
 *
 * A row is a block of up to BLOCK games with one 32-bit key per game and half-move (sanBoard.ts), 120 bytes a game plus
 * its id. An index row per position would be some twenty times that. A question scans every block, which takes a few
 * milliseconds for 100,000 games. A row is never changed: a new one takes its place, so a row that was read stays right.
 */

/** Half-moves indexed, move 15 of both sides. */
export const INDEX_PLIES = 30;
export const BLOCK = 512;
/** Bump when the keys or the block change: every block is then built again. */
export const INDEX_VERSION = 1;

export interface PositionBlock {
  id?: number;
  v: number;
  /** the games' ids, one per line */
  ids: string;
  /** each game's result: 0 White won, 1 a draw, 2 Black won */
  results: Uint8Array;
  /** the key after half-move p (from 1) of game g at (p - 1) * games + g; 0 once the game was over */
  keys: Uint32Array;
}

/** What a game adds to the index. */
export interface GameKeys {
  id: string;
  result: number;
  keys: Uint32Array;
}

const RESULTS: readonly Game['result'][] = ['1-0', '1/2-1/2', '0-1'];

export function gameKeys(g: Pick<Game, 'id' | 'moves' | 'result'>): GameKeys {
  const keys = new Uint32Array(INDEX_PLIES);
  const board = new SanBoard();
  // moves that can't be played end the game's keys there: it is still in the index, so it isn't looked at again
  for (let i = 0; i < Math.min(INDEX_PLIES, g.moves?.length ?? 0) && board.play(g.moves[i]); i++) keys[i] = board.key;
  return { id: g.id, result: Math.max(0, RESULTS.indexOf(g.result)), keys };
}

export function packBlock(games: GameKeys[]): PositionBlock {
  const n = games.length;
  const keys = new Uint32Array(n * INDEX_PLIES);
  games.forEach((g, i) => g.keys.forEach((k, p) => (keys[p * n + i] = k)));
  return {
    v: INDEX_VERSION,
    ids: games.map((g) => g.id).join('\n'),
    results: Uint8Array.from(games, (g) => g.result),
    keys,
  };
}

/** A block as it is held in memory. */
export interface Block {
  ids: string[];
  results: Uint8Array;
  keys: Uint32Array;
}

const loadBlock = ({ ids, results, keys }: PositionBlock): Block => ({
  ids: ids ? ids.split('\n') : [],
  results,
  keys,
});

const unpack = (b: Block): GameKeys[] =>
  b.ids.map((id, g) => ({
    id,
    result: b.results[g],
    keys: Uint32Array.from({ length: INDEX_PLIES }, (_, p) => b.keys[p * b.ids.length + g]),
  }));

/** The blocks read so far. */
export type Blocks = Map<number, Block>;

/** Brings `blocks` in line with the table, reading only the new rows. */
export async function readBlocks(db: ChessDB, blocks: Blocks): Promise<void> {
  const ids = await db.positions.toCollection().primaryKeys();
  const there = new Set(ids);
  for (const id of [...blocks.keys()]) if (!there.has(id)) blocks.delete(id);
  const fresh = ids.filter((id) => !blocks.has(id));
  for (const row of await db.positions.bulkGet(fresh))
    // a row of another version counts for nothing: `fillPositions` replaces it
    if (row) blocks.set(row.id!, row.v === INDEX_VERSION ? loadBlock(row) : loadBlock(packBlock([])));
}

export const indexedGames = (blocks: Blocks) => [...blocks.values()].reduce((n, b) => n + b.ids.length, 0);

/** Rows per read of the ids, so that writes get in between. */
const PAGE = 5000;

/** The ids of all games. */
async function gameIds(db: ChessDB): Promise<Set<string>> {
  const all = new Set<string>();
  for (let last: string | undefined; ;) {
    const from = last === undefined ? db.games.toCollection() : db.games.where('id').above(last);
    const page = await from.limit(PAGE).primaryKeys();
    for (const id of page) all.add((last = id));
    if (page.length < PAGE) return all;
  }
}

/** What has to change in the index: the games it lacks, and the blocks with games that are gone or there twice. */
async function positionsWork(db: ChessDB, blocks: Blocks) {
  const games = await gameIds(db);
  const add = new Set(games);
  const spoilt: number[] = [];
  for (const [id, b] of blocks) {
    // each game is taken off the list the first time it is seen
    let bad = !b.ids.length;
    for (const g of b.ids) if (!add.delete(g)) bad = true;
    if (bad) spoilt.push(id);
  }
  /** what the spoilt blocks hold that is still right: games that exist and are in no other block */
  const keep = (): GameKeys[] => {
    const elsewhere = new Set([...blocks].flatMap(([id, b]) => (spoilt.includes(id) ? [] : b.ids)));
    return spoilt
      .flatMap((id) => unpack(blocks.get(id)!))
      .filter((g) => games.has(g.id) && !elsewhere.has(g.id) && elsewhere.add(g.id));
  };
  return { add: [...add], spoilt, keep };
}

/**
 * Brings the index in line with the games: takes out those that are gone, then adds the new ones a block at a time, so
 * a question in between gets an answer over what is there. `left`: called after each step with the games still to add.
 * Another tab may be doing the same: a step that finds the table changed starts over from what is there now. Returns
 * whether anything changed.
 */
export async function fillPositions(
  db: ChessDB,
  blocks: Blocks,
  left: (games: number) => void = () => undefined,
): Promise<boolean> {
  /** puts these games in place of those rows */
  const replace = async (rows: number[], games: GameKeys[]) => {
    const wrote = await db.transaction('rw', db.positions, async () => {
      const now = await db.positions.toCollection().primaryKeys();
      if (now.length !== blocks.size || !now.every((id) => blocks.has(id))) return false;
      await db.positions.bulkDelete(rows);
      for (let i = 0; i < games.length; i += BLOCK) await db.positions.add(packBlock(games.slice(i, i + BLOCK)));
      return true;
    });
    if (wrote) await readBlocks(db, blocks);
    return wrote;
  };
  for (let changed = false; ; changed = true) {
    await readBlocks(db, blocks);
    const { add, spoilt, keep } = await positionsWork(db, blocks);
    if (!add.length && !spoilt.length) return changed;
    if (spoilt.length && !(await replace(spoilt, keep()))) continue;
    while (add.length) {
      // new games go into a block that has room, so many small imports don't leave many small rows
      const open = [...blocks].find(([, b]) => b.ids.length < BLOCK);
      const part = add.splice(0, BLOCK - (open?.[1].ids.length ?? 0));
      const games = (await db.games.bulkGet(part)).filter((g) => g !== undefined);
      if (!(await replace(open ? [open[0]] : [], [...(open ? unpack(open[1]) : []), ...games.map(gameKeys)]))) break;
      left(add.length);
    }
  }
}

/* ---------------- questions ---------------- */

export interface Hit {
  id: string;
  result: number;
  /** the key after the next move; 0 when the game or the index ends there */
  next: number;
  /** the index ends there: the game itself knows whether it went on */
  last?: boolean;
}

const START = new SanBoard().key;

/** The games that went through a position, each once, at the first time it was there. */
export function gamesAt(blocks: Blocks, key: number): Hit[] {
  const out: Hit[] = [];
  for (const { ids, results, keys } of blocks.values()) {
    const n = ids.length;
    // every game starts at the starting position, which has no key of its own
    if (key === START) {
      for (let g = 0; g < n; g++) out.push({ id: ids[g], result: results[g], next: keys[g] });
      continue;
    }
    const seen = new Set<number>();
    for (let i = keys.indexOf(key); i >= 0; i = keys.indexOf(key, i + 1)) {
      const g = i % n;
      if (seen.has(g)) continue;
      seen.add(g);
      out.push({ id: ids[g], result: results[g], next: keys[i + n] ?? 0, last: i + n >= keys.length });
    }
  }
  return out;
}
