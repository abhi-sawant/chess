// Opt-in download + local cache for the large Full NNUE engine (and a cache check for all).
import { engineWasmUrl, type EngineId } from './engines';

const CACHE = 'stockfish-engines-v19';

const cacheAvailable = () => typeof caches !== 'undefined';

export async function isEngineCached(id: EngineId): Promise<boolean> {
  if (id !== 'full') return true; // lite builds ship small and use normal HTTP caching
  if (!cacheAvailable()) return false;
  const c = await caches.open(CACHE);
  return !!(await c.match(engineWasmUrl(id)));
}

/** Download the wasm with progress and store it in Cache Storage. */
export async function downloadEngine(
  id: EngineId,
  onProgress: (loaded: number, total: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!cacheAvailable()) throw new Error('Cache Storage is unavailable in this browser context.');
  const url = engineWasmUrl(id);
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value as Uint8Array<ArrayBuffer>);
    loaded += value.length;
    onProgress(loaded, total || loaded);
  }
  const blob = new Blob(chunks, { type: 'application/wasm' });
  const c = await caches.open(CACHE);
  await c.put(url, new Response(blob, { headers: { 'content-type': 'application/wasm' } }));
}

export async function removeEngine(id: EngineId): Promise<void> {
  if (!cacheAvailable()) return;
  const c = await caches.open(CACHE);
  await c.delete(engineWasmUrl(id));
}

/** Blob URL of the cached wasm, handed to the engine worker via the URL hash. */
export async function cachedWasmBlobUrl(id: EngineId): Promise<string | null> {
  if (!cacheAvailable()) return null;
  const c = await caches.open(CACHE);
  const hit = await c.match(engineWasmUrl(id));
  return hit ? URL.createObjectURL(await hit.blob()) : null;
}
