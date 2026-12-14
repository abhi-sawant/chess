import type { EngineId } from './engines';
import { UciEngine } from './uci';

export interface CreatedEngine {
  engine: UciEngine;
  used: EngineId;
  /** set when the requested engine could not start and a fallback was used */
  notice?: string;
}

/** Start an engine, falling back from multi-thread to single-thread Lite where the page can't run threads. */
export async function createEngine(id: EngineId, hashMB?: number): Promise<CreatedEngine> {
  const threads = id === 'lite-mt' ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1)) : 1;
  try {
    const engine = await UciEngine.create(id, { threads, hashMB: hashMB ?? (id === 'full' ? 128 : 64) });
    return { engine, used: id };
  } catch (e) {
    if (id !== 'lite-mt') throw e;
    // multi-thread needs nested workers + SharedArrayBuffer; not every environment allows it
    const engine = await UciEngine.create('lite', { hashMB: hashMB ?? 64 });
    return {
      engine,
      used: 'lite',
      notice: 'Multi-thread engine could not start here, so the single-thread Lite engine was used instead.',
    };
  }
}
