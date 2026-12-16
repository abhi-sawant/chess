import { createEngine, type CreatedEngine } from './createEngine';
import type { EngineId } from './engines';

/** How game reviews (single and bulk) run the engines. The numbers were measured, see the comments. */

/** How much of the processor reviews may use. */
export type PoolMode = 'balanced' | 'maximum';
export const DEFAULT_POOL_MODE: PoolMode = 'maximum';

/** Only guards the memory of machines with dozens of cores. */
const MAX_POOL = 16;

function isPhoneOrTablet(): boolean {
  const n = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  return (
    n.userAgentData?.mobile === true ||
    /Android|iPhone|iPad|iPod/i.test(n.userAgent) ||
    (/Macintosh/.test(n.userAgent) && n.maxTouchPoints > 1) // iPadOS presents itself as a Mac
  );
}

/**
 * Engines run side by side. More single-thread engines beat more threads in one engine by a wide margin: on a 6-core
 * laptop 11 engines were 2.3x as fast as 4, while a 4-thread engine was slower than one thread at the same depth.
 * `maximum` leaves one logical core for the page, on phones too. `balanced` leaves two, with at most 8 engines (4 on
 * phones), so other apps stay responsive; on that laptop 8 engines took 14% longer than 11. The 94 MB build stays at 2
 * for memory in both.
 */
export function reviewPoolSize(id: EngineId, mode: PoolMode): number {
  if (id === 'lite-mt') return 1;
  if (typeof navigator === 'undefined') return 1;
  const cores = navigator.hardwareConcurrency || 2;
  const small = Math.min(4, cores - 1);
  if (id === 'full') return Math.max(1, Math.min(2, small));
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

/** An engine for a review. Lite needs little hash for such short searches, which keeps a big pool small. */
export function createReviewEngine(id: EngineId): Promise<CreatedEngine> {
  return createEngine(id, id === 'lite' ? 16 : undefined);
}
