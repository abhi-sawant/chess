import type { Game } from '../db/schema';
import { describe, expect, it } from 'vitest';
import type { Analyser } from '../engine/uci';
import { bulkProgress, createBulkRunner, type BulkDeps } from './bulkReview';
import { REVIEW_VERSION, type StoredReview } from './types';

const GAMES: Record<string, string[]> = {
  a: ['e4', 'e5', 'Nf3'],
  b: ['d4', 'd5'],
  c: ['c4'],
  bad: ['h4'],
};

function fakeEngine(failOn?: string, delayMs = 1): Analyser {
  return {
    analyse: async (fen) => {
      await new Promise((r) => setTimeout(r, delayMs));
      if (failOn && fen.includes(failOn)) throw new Error('engine crashed');
      return { bestmove: 'e2e4', lines: [{ multipv: 1, depth: 10, cp: 20, pv: ['e2e4'] }] };
    },
    stop() {},
    terminate() {},
  };
}

function setup(
  opts: {
    reviews?: Record<string, number>;
    failGame?: string;
    delayMs?: number;
    pool?: number;
    engineFails?: boolean;
  } = {},
) {
  const stored = new Map<string, StoredReview>();
  for (const [id, version] of Object.entries(opts.reviews ?? {})) {
    stored.set(id, { gameId: id, version, engine: 'lite', depth: 12, multipv: 3, createdAt: '', plies: [] });
  }
  let engines = 0;
  // only the "bad" game (1.h4) reaches a position with this pawn structure
  const failFen = opts.failGame ? 'PPPPPPP1' : undefined;
  const deps: BulkDeps = {
    getGame: async (id) => (GAMES[id] ? { id, moves: GAMES[id], opening: { plies: 0 } as Game['opening'] } : undefined),
    upToDate: async (ids) => new Set(ids.filter((id) => (stored.get(id)?.version ?? 0) >= REVIEW_VERSION)),
    putReview: async (r) => {
      stored.set(r.gameId, r);
    },
    makeEngine: async () => {
      if (opts.engineFails) throw new Error('no engine');
      engines++;
      return { engine: fakeEngine(failFen, opts.delayMs), used: 'lite' };
    },
    poolSize: () => opts.pool ?? 2,
  };
  return { runner: createBulkRunner(deps), stored, engines: () => engines };
}

describe('bulk review runner', () => {
  it('reviews every queued game with a pool of engines', async () => {
    const { runner, stored, engines } = setup({ pool: 2 });
    const r = await runner.enqueue(['a', 'b', 'c'], { engine: 'lite', depth: 12 });
    expect(r).toEqual({ queued: 3, skipped: 0 });
    expect(runner.getState().status).toBe('running');
    await runner.whenIdle();
    const s = runner.getState();
    expect(s.status).toBe('idle');
    expect(s.done).toBe(3);
    expect(s.finished?.cancelled).toBe(false);
    expect(bulkProgress(s)).toBe(1);
    expect(engines()).toBe(2);
    expect(stored.get('a')?.plies).toHaveLength(4);
    expect(stored.get('b')).toMatchObject({ depth: 12, multipv: 3, version: REVIEW_VERSION, engine: 'lite' });
  });

  it('skips games with an up-to-date review unless asked to re-run', async () => {
    const { runner } = setup({ reviews: { a: REVIEW_VERSION, b: 1 } });
    expect(await runner.enqueue(['a', 'b', 'c'], { engine: 'lite', depth: 12 })).toEqual({ queued: 2, skipped: 1 });
    await runner.whenIdle();
    expect(runner.getState().done).toBe(2);
    expect(await runner.enqueue(['a'], { engine: 'lite', depth: 12 })).toEqual({ queued: 0, skipped: 1 });
    expect(await runner.enqueue(['a'], { engine: 'lite', depth: 12, rerun: true })).toEqual({ queued: 1, skipped: 0 });
    await runner.whenIdle();
  });

  it('records a failing game and carries on', async () => {
    const { runner, stored } = setup({ failGame: 'bad', pool: 1 });
    await runner.enqueue(['bad', 'a', 'missing'], { engine: 'lite', depth: 12 });
    await runner.whenIdle();
    const s = runner.getState();
    expect(s.done).toBe(1);
    expect(s.failed.map((f) => f.id).sort()).toEqual(['bad', 'missing']);
    expect(stored.has('a')).toBe(true);
  });

  it('cancel stops the run and keeps finished games', async () => {
    const { runner, stored } = setup({ pool: 1, delayMs: 5 });
    await runner.enqueue(['c', 'a', 'b'], { engine: 'lite', depth: 12 });
    await new Promise<void>((res) => {
      const off = runner.subscribe(() => {
        if (runner.getState().done === 1) {
          off();
          res();
        }
      });
    });
    runner.cancel();
    expect(runner.getState().status).toBe('cancelling');
    await runner.whenIdle();
    const s = runner.getState();
    expect(s.status).toBe('idle');
    expect(s.finished?.cancelled).toBe(true);
    expect(s.done).toBe(1);
    expect([...stored.keys()]).toEqual(['c']);
  });

  it('joins games added during a run and ignores duplicates', async () => {
    const { runner } = setup({ pool: 1, delayMs: 3 });
    await runner.enqueue(['a', 'b'], { engine: 'lite', depth: 12 });
    expect(await runner.enqueue(['b', 'c'], { engine: 'full', depth: 20 })).toEqual({ queued: 1, skipped: 1 });
    expect(runner.getState()).toMatchObject({ total: 3, engine: 'lite', depth: 12 });
    await runner.whenIdle();
    expect(runner.getState().done).toBe(3);
  });

  it('gives up with an error when no engine can start', async () => {
    const { runner } = setup({ engineFails: true });
    await runner.enqueue(['a', 'b', 'c'], { engine: 'lite', depth: 12 });
    await runner.whenIdle();
    const s = runner.getState();
    expect(s.error).toBe('no engine');
    expect(s.done).toBe(0);
    expect(s.queue).toEqual([]);
  });
});
