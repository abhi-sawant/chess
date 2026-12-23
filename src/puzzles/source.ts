// Loads the puzzle database built by scripts/build-puzzles.ts. The base URL is configurable so the shards
// can move to another host (it must then send CORS and Cross-Origin-Resource-Policy headers, since the app
// runs cross-origin isolated).
import { BAND, bandOf, decodeShard, type PuzzleMeta, type ShardInfo } from './codec';
import { isPhoneOrTablet } from '../engine/reviewEngine';
import type { Puzzle, PuzzleAttempt } from './types';

export const PUZZLE_BASE: string =
  (import.meta.env?.VITE_PUZZLES_BASE as string | undefined) ?? `${import.meta.env?.BASE_URL ?? '/'}puzzles/`;
const CACHE = 'puzzles-v1';
/** Unpacked files kept in memory: about 12 MB each, and a phone kills a tab that takes too much. */
const MAX_SHARDS = 4;
const MAX_SHARDS_PHONE = 2;

const META_URL = `${PUZZLE_BASE}meta.json`;

let metaP: Promise<PuzzleMeta | null> | null = null;

const openCache = async (): Promise<Cache | undefined> =>
  typeof caches !== 'undefined' ? caches.open(CACHE).catch(() => undefined) : undefined;

/** Why there is no puzzle data: nobody put it on this server, or the server didn't answer. */
export type MetaProblem = 'missing' | 'unreachable';
let problem: MetaProblem | undefined;
export const metaProblem = () => problem;

/** The network's meta.json, or the copy saved last time when it can't be reached (offline, server error). */
async function readMeta(): Promise<PuzzleMeta | null> {
  problem = undefined;
  const cache = await openCache();
  const res = await fetch(META_URL, { cache: 'no-cache' }).catch(() => undefined);
  const text = res?.ok ? await res.text().catch(() => undefined) : undefined;
  // a page instead of the file: the server has no such file and answers with the app itself
  if (res?.status === 404 || res?.status === 410 || (text !== undefined && !text.startsWith('{'))) {
    problem = 'missing';
    return null;
  }
  if (text === undefined) {
    const saved = await cache?.match(META_URL);
    if (saved) return (await saved.json()) as PuzzleMeta;
    problem = 'unreachable';
    return null;
  }
  const meta = JSON.parse(text) as PuzzleMeta;
  await cache?.put(META_URL, new Response(text)).catch(() => undefined);
  if (cache) await dropOldFiles(cache, meta).catch(() => undefined);
  return meta;
}

/** Deletes the files of earlier builds of the database: this one never reads them. */
async function dropOldFiles(cache: Cache, meta: PuzzleMeta) {
  const current = new Set(meta.shards.map((s) => absolute(shardKey(s.file, meta))));
  for (const { url } of await cache.keys())
    if (new URL(url).searchParams.has('v') && !current.has(url)) await cache.delete(url);
}

/** null when the database is not installed (or can't be reached with nothing saved): `metaProblem` says which. */
export function loadMeta(): Promise<PuzzleMeta | null> {
  metaP ??= readMeta().catch(() => {
    problem ??= 'unreachable';
    return null;
  });
  const p = metaP;
  void p.then((m) => {
    if (!m && metaP === p) metaP = null;
  }); // retry next time if missing
  return p;
}

const shards = new Map<string, Promise<Puzzle[]>>();

async function gunzipText(buf: ArrayBuffer): Promise<string> {
  const u8 = new Uint8Array(buf);
  // Some servers add Content-Encoding for .gz files and the browser already inflated it.
  if (u8[0] !== 0x1f || u8[1] !== 0x8b) return new TextDecoder().decode(u8);
  const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

/** The address of a file, with the build it belongs to: no cache on the way can then answer with an older one. */
const shardKey = (file: string, meta: PuzzleMeta) => `${PUZZLE_BASE}${file}?v=${meta.builtAt}`;
const absolute = (url: string) => new URL(url, self.location.href).href;

/** The files saved on this device. */
export async function savedFiles(meta: PuzzleMeta): Promise<Set<string>> {
  const cache = await openCache();
  const urls = new Set((await cache?.keys())?.map((r) => r.url));
  const here = (file: string) => urls.has(absolute(shardKey(file, meta)));
  return new Set(meta.shards.map((s) => s.file).filter(here));
}

/** The files unpacked in memory. */
export const loadedFiles = (): Set<string> => new Set(shards.keys());

/** Saves one file on this device without unpacking it. */
export async function downloadShard(file: string, meta: PuzzleMeta, signal: AbortSignal): Promise<void> {
  const cache = await openCache();
  if (!cache) throw new Error('This browser keeps no files.');
  const res = await fetch(shardKey(file, meta), { signal });
  if (!res.ok || res.headers.get('content-type')?.includes('text/html'))
    throw new Error(`Puzzle shard ${file}: HTTP ${res.status}`);
  // read to its end first, so half a file is never saved
  const body = await res.arrayBuffer();
  signal.throwIfAborted();
  await cache.put(shardKey(file, meta), new Response(body));
}

async function fetchShard(file: string, meta: PuzzleMeta): Promise<Puzzle[]> {
  const key = shardKey(file, meta);
  let res: Response | undefined;
  const cache = await openCache();
  res = await cache?.match(key);
  if (!res) {
    const net = await fetch(key);
    if (!net.ok) throw new Error(`Puzzle shard ${file}: HTTP ${net.status}`);
    if (cache) await cache.put(key, net.clone()).catch(() => undefined);
    res = net;
  }
  return decodeShard(await gunzipText(await res.arrayBuffer()), meta);
}

export function loadShard(file: string, meta: PuzzleMeta): Promise<Puzzle[]> {
  let p = shards.get(file);
  if (p) {
    shards.delete(file);
    shards.set(file, p);
    return p;
  } // LRU touch
  p = fetchShard(file, meta);
  shards.set(file, p);
  p.catch(() => shards.delete(file));
  const max = isPhoneOrTablet() ? MAX_SHARDS_PHONE : MAX_SHARDS;
  while (shards.size > max) shards.delete(shards.keys().next().value!);
  return p;
}

/** files of other bands to try when a puzzle isn't in its own (its rating moved in a newer build of the database) */
const NEARBY = 12;

export interface FindOpts {
  ratingHint?: number;
  /** go through the whole database, which downloads all of it: only when the user asked for that */
  everywhere?: boolean;
  /** the page was left: stop before the next file */
  signal?: AbortSignal;
  onProgress?: (done: number, of: number) => void;
}

/**
 * Find one puzzle by id. Ids carry no rating, so this scans shards. With `ratingHint` it goes through every shard of
 * that rating's band, the ones already on this device first, then the nearest few of the other bands. Without one it
 * only looks at the shards on this device, unless `everywhere` is set.
 */
export async function findPuzzle(id: string, meta: PuzzleMeta, o: FindOpts = {}): Promise<Puzzle | undefined> {
  const { ratingHint } = o;
  const saved = await savedFiles(meta);
  let order = meta.shards.filter((s) => saved.has(s.file));
  if (o.everywhere) {
    order = [...order, ...meta.shards.filter((s) => !saved.has(s.file))];
  } else if (ratingHint !== undefined) {
    const dist = (s: ShardInfo) => Math.abs(s.band + BAND / 2 - ratingHint);
    const own = meta.shards.filter((s) => s.band === bandOf(ratingHint));
    const others = meta.shards.filter((s) => s.band !== bandOf(ratingHint)).sort((a, b) => dist(a) - dist(b));
    order = [
      ...own.filter((s) => saved.has(s.file)),
      ...own.filter((s) => !saved.has(s.file)),
      ...others.slice(0, NEARBY),
    ];
  }
  for (const [i, s] of order.entries()) {
    if (o.signal?.aborted) return undefined;
    o.onProgress?.(i, order.length);
    const hit = (await loadShard(s.file, meta)).find((p) => p.id === id);
    if (hit) return hit;
  }
  return undefined;
}

/** The puzzle as its attempt remembers it: enough to replay it, without the lichess game and counts. */
export function puzzleFromAttempt(a: PuzzleAttempt): Puzzle | undefined {
  if (!a.moves) return undefined;
  const own = /^g-(.+)-(\d+)$/.exec(a.puzzleId);
  return {
    id: a.puzzleId,
    fen: a.fen,
    moves: a.moves.split(' '),
    rating: a.puzzleRating,
    rd: 0,
    popularity: 0,
    plays: 0,
    themes: a.themes,
    openings: [],
    source: own ? 'mine' : 'lichess',
    ...(own && { gameId: own[1], ply: Number(own[2]) }),
  };
}

/** Lets go of the unpacked files; the saved ones stay. */
export const freeShards = () => shards.clear();

/** Deletes the puzzle files saved on this device (Settings), and says how many there were. */
export async function clearPuzzleCache(): Promise<number> {
  freeShards();
  const cache = await openCache();
  const n = ((await cache?.keys()) ?? []).filter((r) => new URL(r.url).searchParams.has('v')).length;
  if (typeof caches !== 'undefined') await caches.delete(CACHE);
  return n;
}
