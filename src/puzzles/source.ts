// Loads the puzzle database built by scripts/build-puzzles.ts. The base URL is configurable so the shards
// can move to another host (it must then send CORS and Cross-Origin-Resource-Policy headers, since the app
// runs cross-origin isolated).
import { BAND, bandOf, decodeShard, type PuzzleMeta, type ShardInfo } from './codec';
import type { Puzzle, PuzzleAttempt } from './types';

export const PUZZLE_BASE: string =
  (import.meta.env?.VITE_PUZZLES_BASE as string | undefined) ?? `${import.meta.env?.BASE_URL ?? '/'}puzzles/`;
const CACHE = 'puzzles-v1';
const MAX_SHARDS = 16;

const META_URL = `${PUZZLE_BASE}meta.json`;

let metaP: Promise<PuzzleMeta | null> | null = null;

const openCache = async (): Promise<Cache | undefined> =>
  typeof caches !== 'undefined' ? caches.open(CACHE).catch(() => undefined) : undefined;

/** The network's meta.json, or the copy saved last time when it can't be reached (offline, server error). */
async function readMeta(): Promise<PuzzleMeta | null> {
  const cache = await openCache();
  const res = await fetch(META_URL, { cache: 'no-cache' }).catch(() => undefined);
  if (!res || res.status >= 500) {
    const saved = await cache?.match(META_URL);
    return saved ? ((await saved.json()) as PuzzleMeta) : null;
  }
  if (!res.ok) return null;
  const text = await res.text();
  if (!text.startsWith('{')) return null; // SPA fallback page
  const meta = JSON.parse(text) as PuzzleMeta;
  await cache?.put(META_URL, new Response(text)).catch(() => undefined);
  return meta;
}

/** null when the database is not installed (or offline with nothing saved). */
export function loadMeta(): Promise<PuzzleMeta | null> {
  metaP ??= readMeta().catch(() => null);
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

const shardKey = (file: string, meta: PuzzleMeta) => `${PUZZLE_BASE}${file}?v=${meta.builtAt}`;

/** `meta` with only the shards saved on this device: what can still be played without a connection. */
export async function savedMeta(meta: PuzzleMeta): Promise<PuzzleMeta> {
  const cache = await openCache();
  const saved = new Set((await cache?.keys())?.map((r) => r.url));
  const here = (file: string) => saved.has(new URL(shardKey(file, meta), self.location.href).href);
  return { ...meta, shards: meta.shards.filter((s) => here(s.file)) };
}

async function fetchShard(file: string, meta: PuzzleMeta): Promise<Puzzle[]> {
  const url = `${PUZZLE_BASE}${file}`;
  const key = shardKey(file, meta);
  let res: Response | undefined;
  const cache = await openCache();
  res = await cache?.match(key);
  if (!res) {
    const net = await fetch(url);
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
  while (shards.size > MAX_SHARDS) shards.delete(shards.keys().next().value!);
  return p;
}

/** files of other bands to try when a puzzle isn't in its own (its rating moved in a newer build of the database) */
const NEARBY = 12;

/**
 * Find one puzzle by id. Ids carry no rating, so this scans shards. With `ratingHint` it goes through every shard of
 * that rating's band, the ones already on this device first, then the nearest few of the other bands.
 */
export async function findPuzzle(id: string, meta: PuzzleMeta, ratingHint?: number): Promise<Puzzle | undefined> {
  let order = meta.shards;
  if (ratingHint !== undefined) {
    const saved = new Set((await savedMeta(meta)).shards.map((s) => s.file));
    const dist = (s: ShardInfo) => Math.abs(s.band + BAND / 2 - ratingHint);
    const own = meta.shards.filter((s) => s.band === bandOf(ratingHint));
    const others = meta.shards.filter((s) => s.band !== bandOf(ratingHint)).sort((a, b) => dist(a) - dist(b));
    order = [
      ...own.filter((s) => saved.has(s.file)),
      ...own.filter((s) => !saved.has(s.file)),
      ...others.slice(0, NEARBY),
    ];
  }
  for (const s of order) {
    const hit = (await loadShard(s.file, meta)).find((p) => p.id === id);
    if (hit) return hit;
  }
  return undefined;
}

/** The puzzle as its attempt remembers it: enough to replay it, without the lichess game and counts. */
export function puzzleFromAttempt(a: PuzzleAttempt): Puzzle | undefined {
  if (!a.moves) return undefined;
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
    source: 'lichess',
  };
}

/** Drop cached shards (Settings). */
export async function clearPuzzleCache(): Promise<void> {
  shards.clear();
  if (typeof caches !== 'undefined') await caches.delete(CACHE);
}
