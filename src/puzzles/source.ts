// Loads the puzzle database built by scripts/build-puzzles.ts. The base URL is configurable so the shards
// can move to another host (it must then send CORS and Cross-Origin-Resource-Policy headers, since the app
// runs cross-origin isolated).
import { decodeShard, type PuzzleMeta } from './codec';
import type { Puzzle } from './types';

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

/** Find one puzzle by id. Ids carry no rating, so this scans shards; `ratingHint` narrows it to one band. */
export async function findPuzzle(id: string, meta: PuzzleMeta, ratingHint?: number): Promise<Puzzle | undefined> {
  const order = [...meta.shards].sort((a, b) =>
    ratingHint === undefined ? 0 : Math.abs(a.band - ratingHint) - Math.abs(b.band - ratingHint),
  );
  const limit = ratingHint === undefined ? order.length : Math.min(order.length, 12);
  for (let i = 0; i < limit; i++) {
    const hit = (await loadShard(order[i].file, meta)).find((p) => p.id === id);
    if (hit) return hit;
  }
  return undefined;
}

/** Drop cached shards (Settings). */
export async function clearPuzzleCache(): Promise<void> {
  shards.clear();
  if (typeof caches !== 'undefined') await caches.delete(CACHE);
}
