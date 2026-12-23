import type { EngineId } from './engines';
import { UciEngine } from './uci';

export interface CreatedEngine {
  engine: UciEngine;
  used: EngineId;
  /** set when the requested engine could not start and a fallback was used */
  notice?: string;
}

/**
 * Start an engine. One that can't start is replaced by single-thread Lite, with a `notice`. With `strict` only
 * multi-thread is (it differs in speed alone): a review asked for with Full must not be made partly with Lite.
 */
export async function createEngine(id: EngineId, hashMB?: number, strict = false): Promise<CreatedEngine> {
  const threads = id === 'lite-mt' ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1)) : 1;
  try {
    const engine = await UciEngine.create(id, { threads, hashMB: hashMB ?? (id === 'full' ? 128 : 64) });
    return { engine, used: id };
  } catch (e) {
    // multi-thread needs nested workers + SharedArrayBuffer; not every environment allows it. Full needs a lot of memory
    if (id === 'lite' || (strict && id !== 'lite-mt')) throw e;
    const engine = await UciEngine.create('lite', { hashMB: hashMB ?? 64 });
    return {
      engine,
      used: 'lite',
      notice:
        id === 'full'
          ? 'The Full engine could not start, so the Lite engine is used instead.'
          : 'Multi-thread engine could not start here, so the single-thread Lite engine was used instead.',
    };
  }
}
