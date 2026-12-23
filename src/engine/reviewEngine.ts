import { createEngine, type CreatedEngine } from './createEngine';
import type { EngineId } from './engines';

/** How game reviews (single and bulk) run the engines. The numbers were measured, see the comments. */

/** How much of the processor reviews may use. */
export type PoolMode = 'balanced' | 'maximum';
export const DEFAULT_POOL_MODE: PoolMode = 'maximum';

/** Only guards the memory of machines with dozens of cores. */
const MAX_POOL = 16;

export function isPhoneOrTablet(): boolean {
  const n = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  return (
    n.userAgentData?.mobile === true ||
    /Android|iPhone|iPad|iPod/i.test(n.userAgent) ||
    (/Macintosh/.test(n.userAgent) && n.maxTouchPoints > 1) // iPadOS presents itself as a Mac
  );
}

/**
 * Memory one Full engine adds with the review hash, rounded up: measured in Chrome at 320 MB (the wasm, the network
 * and its weights; 450 MB with a 128 MB hash). Lite engines take about a third of that.
 */
const FULL_ENGINE_MB = 350;
/** Full engines may take this share of the device's memory: a tab that runs out is killed, review and all. */
const FULL_MEMORY_SHARE = 1 / 4;
const MAX_FULL_POOL = 8;

/**
 * The Full pool is limited by memory, and by physical cores: its big network leans on memory bandwidth, so on a
 * 12-thread (6-core) desktop 6 engines were 2.4x as fast as 2, but 8 and 11 only added 5% and 11%. Browsers report
 * threads, so half of them stands for the cores. Without a memory figure (Firefox, Safari) or on a phone, where
 * tabs are killed far below the device's memory, it stays at 2.
 */
function fullPoolSize(cores: number, mode: PoolMode): number {
  const known = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (!known || isPhoneOrTablet()) return Math.max(1, Math.min(2, cores - 1));
  const byMemory = Math.floor((known * 1024 * FULL_MEMORY_SHARE) / FULL_ENGINE_MB);
  const byCores = Math.floor(cores / 2);
  const max = Math.max(1, Math.min(MAX_FULL_POOL, cores - 1, byCores, byMemory));
  return mode === 'maximum' ? max : Math.max(Math.min(2, max), Math.min(max, byCores - 1, 4));
}

/**
 * Engines run side by side. More single-thread engines beat more threads in one engine by a wide margin: on a 6-core
 * laptop 11 engines were 2.3x as fast as 4, while a 4-thread engine was slower than one thread at the same depth.
 * `maximum` leaves one logical core for the page, on phones too. `balanced` leaves two, with at most 8 engines (4 on
 * phones), so other apps stay responsive; on that laptop 8 engines took 14% longer than 11. Full: `fullPoolSize`.
 */
export function reviewPoolSize(id: EngineId, mode: PoolMode): number {
  if (id === 'lite-mt') return 1;
  if (typeof navigator === 'undefined') return 1;
  const cores = navigator.hardwareConcurrency || 2;
  if (id === 'full') return fullPoolSize(cores, mode);
  const small = Math.min(4, cores - 1);
  if (mode === 'maximum') return Math.max(1, Math.min(MAX_POOL, cores - 1));
  return Math.max(1, isPhoneOrTablet() ? small : Math.max(small, Math.min(8, cores - 2)));
}

/** False when both modes run the same number of engines (small CPUs, Full, multi-thread): nothing to choose then. */
export const hasPoolModes = (id: EngineId) => reviewPoolSize(id, 'maximum') !== reviewPoolSize(id, 'balanced');

/**
 * Node limit per position. A few positions (mostly endgames) need many times the usual work to reach the depth and
 * would take a third of the whole run. Checked against a much deeper search: no measurable loss of accuracy.
 */
const NODE_LIMIT: Record<number, number> = { 12: 250_000, 14: 500_000, 16: 1_000_000, 18: 2_000_000, 20: 4_000_000 };

export function reviewLimits(id: EngineId, depth: number): { nodes?: number; maxMs: number } {
  // several threads spend far more nodes per depth, so the limit would only make that build shallower
  if (id === 'lite-mt') return { maxMs: 10_000 };
  // the time limit is only a safety net for slow devices; deeper settings get more of it
  return { nodes: NODE_LIMIT[depth] ?? 1_000_000, maxMs: depth > 16 ? 20_000 : 10_000 };
}

/**
 * An engine for a review. Searches capped by node count need little hash, which keeps a big pool small: 16 MB instead
 * of Full's default 128 saves 130 MB per Full engine. `fallBack`: use Lite when Full can't start (the analysis board,
 * which saves nothing).
 */
export function createReviewEngine(id: EngineId, fallBack = false): Promise<CreatedEngine> {
  return createEngine(id, id === 'lite-mt' ? undefined : 16, !fallBack);
}
