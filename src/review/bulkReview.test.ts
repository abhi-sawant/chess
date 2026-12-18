import type { Game } from '../db/schema';
import { describe, expect, it } from 'vitest';
import type { Analyser } from '../engine/uci';
import { gameFens } from './analyzeGame';
import { bulkProgress, bulkTimeLeft, createBulkRunner, type BulkDeps } from './bulkReview';
import { REVIEW_VERSION, SCORES_VERSION, type StoredReview } from './types';

const GAMES: Record<string, string[]> = {
  a: ['e4', 'e5', 'Nf3'],
  b: ['d4', 'd5'],
  c: ['c4'],
  bad: ['h4'],
  // 121 positions: knights going out and back
  long: Array.from({ length: 30 }, () => ['Nf3', 'Nf6', 'Ng1', 'Ng8']).flat(),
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
    /** this many engines fail to start, the rest start */
    failStarts?: number;
  } = {},
) {
  const stored = new Map<string, StoredReview>();
  for (const [id, version] of Object.entries(opts.reviews ?? {})) {
    stored.set(id, { gameId: id, version, engine: 'lite', depth: 12, multipv: 3, createdAt: '', plies: [] });
  }
  let engines = 0;
  let starts = 0;
  const recorded: number[] = [];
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
      if (starts++ < (opts.failStarts ?? 0)) throw new Error('out of memory');
      engines++;
      return { engine: fakeEngine(failFen, opts.delayMs), used: 'lite' };
    },
    poolSize: (_id, mode) => (mode === 'balanced' ? 1 : (opts.pool ?? 2)),
    sizes: async (ids) => new Map(ids.filter((id) => GAMES[id]).map((id) => [id, GAMES[id].length + 1])),
    recordSpeed: (_e, _d, _m, positions) => recorded.push(positions),
  };
  return { runner: createBulkRunner(deps), stored, recorded, engines: () => engines };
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
    // scored by every method
    expect(Object.keys(stored.get('b')?.scores ?? {}).sort()).toEqual(['chesscom', 'custom', 'lichess']);
    expect(stored.get('b')?.scored).toBe(SCORES_VERSION);
  });

  it("hands an engine's positions to the others when it cannot start", async () => {
    const { runner, stored, engines } = setup({ pool: 3, failStarts: 2 });
    await runner.enqueue(['a', 'b', 'c'], { engine: 'lite', depth: 12 });
    await runner.whenIdle();
    const s = runner.getState();
    expect(s.failed).toEqual([]);
    expect(s.error).toBeUndefined();
    expect(s.done).toBe(3);
    expect(engines()).toBe(1);
    expect(stored.get('a')?.plies).toHaveLength(4);
  });

  it('sizes the pool by the mode, maximum unless told otherwise', async () => {
    const one = setup({ pool: 2 });
    await one.runner.enqueue(['a', 'b', 'c'], { engine: 'lite', depth: 12, mode: 'balanced' });
    await one.runner.whenIdle();
    expect(one.engines()).toBe(1);
    expect(one.runner.getState()).toMatchObject({ done: 3, mode: 'balanced' });
    const two = setup({ pool: 2 });
    await two.runner.enqueue(['a', 'b', 'c'], { engine: 'lite', depth: 12 });
    expect(two.runner.getState().mode).toBe('maximum');
    await two.runner.whenIdle();
    expect(two.engines()).toBe(2);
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

  it('shares one long game between all engines and keeps the positions in order', async () => {
    const { runner, stored, engines, recorded } = setup({ pool: 4 });
    await runner.enqueue(['long'], { engine: 'lite', depth: 12 });
    await runner.whenIdle();
    expect(engines()).toBe(4);
    const plies = stored.get('long')!.plies;
    expect(plies).toHaveLength(121);
    expect(plies.map((p) => p.fen)).toEqual(gameFens(GAMES.long));
    expect(runner.getState()).toMatchObject({ done: 1, posDone: 121, posLeft: 0 });
    expect(recorded).toEqual([121]);
  });

  it('counts progress by positions and drops those of failed games', async () => {
    const { runner } = setup({ failGame: 'bad', pool: 2 });
    await runner.enqueue(['bad', 'missing', 'a'], { engine: 'lite', depth: 12 });
    await runner.whenIdle();
    expect(runner.getState()).toMatchObject({ done: 1, posLeft: 0 });
    expect(bulkProgress(runner.getState())).toBe(1);
  });

  it('starts idle engines again for games that join near the end of a run', async () => {
    const { runner, stored, engines } = setup({ pool: 3, delayMs: 5 });
    await runner.enqueue(['c'], { engine: 'lite', depth: 12 });
    expect(await runner.enqueue(['long'], { engine: 'lite', depth: 12 })).toEqual({ queued: 1, skipped: 0 });
    await runner.whenIdle();
    expect(stored.size).toBe(2);
    expect(engines()).toBe(3);
  });
});

describe('bulkTimeLeft', () => {
  it('uses this run once it has data, and earlier runs before that', () => {
    expect(bulkTimeLeft({ posDone: 10, posLeft: 100, busyMs: 5000 })).toBeUndefined();
    expect(bulkTimeLeft({ posDone: 0, posLeft: 100, busyMs: 0, expectedMs: 300 })).toBe(30_000);
    expect(bulkTimeLeft({ posDone: 100, posLeft: 100, busyMs: 50_000 })).toBe(50_000);
    expect(bulkTimeLeft({ posDone: 10, posLeft: 0, busyMs: 1, expectedMs: 300 })).toBeUndefined();
  });
});
