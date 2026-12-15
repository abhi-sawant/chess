// Loads the puzzle database built by scripts/build-puzzles.ts. The base URL is configurable so the shards
// can move to another host (it must then send CORS and Cross-Origin-Resource-Policy headers, since the app
// runs cross-origin isolated).
import { decodeShard, type PuzzleMeta } from './codec';
import type { Puzzle } from './types';

export const PUZZLE_BASE: string =
  (import.meta.env?.VITE_PUZZLES_BASE as string | undefined) ?? `${import.meta.env?.BASE_URL ?? '/'}puzzles/`;
const CACHE = 'puzzles-v1';
const MAX_SHARDS = 16;

let metaP: Promise<PuzzleMeta | null> | null = null;

/** null when the database is not installed. */
export function loadMeta(): Promise<PuzzleMeta | null> {
  metaP ??= (async () => {
    try {
      const res = await fetch(`${PUZZLE_BASE}meta.json`, { cache: 'no-cache' });
      if (!res.ok) return null;
      const text = await res.text();
      if (!text.startsWith('{')) return null; // SPA fallback page
      return JSON.parse(text) as PuzzleMeta;
    } catch {
      return null;
    }
  })();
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

async function fetchShard(file: string, meta: PuzzleMeta): Promise<Puzzle[]> {
  const url = `${PUZZLE_BASE}${file}`;
  const key = `${url}?v=${meta.builtAt}`;
  let res: Response | undefined;
  const cache = typeof caches !== 'undefined' ? await caches.open(CACHE).catch(() => undefined) : undefined;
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
