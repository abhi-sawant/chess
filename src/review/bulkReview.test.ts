import type { Game, SavedBulkQueue } from '../db/schema';
import { describe, expect, it } from 'vitest';
import type { Analyser } from '../engine/uci';
import { gameFens } from './analyzeGame';
import {
  bulkProgress,
  bulkTimeLeft,
  createBulkRunner,
  savedCount,
  type BulkDeps,
  type BulkRunner,
  type BulkState,
} from './bulkReview';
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
    /** engines load until this resolves */
    loading?: Promise<void>;
    /** this many engines fail to start, the rest start */
    failStarts?: number;
    /** saving a review fails once this many are stored */
    room?: number;
    /** the queue can't be saved either */
    queueFails?: boolean;
    /** another tab has the lock */
    elsewhere?: boolean;
    saved?: SavedBulkQueue;
  } = {},
) {
  const disk: { queue: SavedBulkQueue | null; held: number } = { queue: opts.saved ?? null, held: 0 };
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
      if (stored.size >= (opts.room ?? Infinity)) {
        throw Object.assign(new Error('AbortError'), { inner: new DOMException('full', 'QuotaExceededError') });
      }
      stored.set(r.gameId, r);
    },
    saveQueue: async (q) => {
      if (opts.queueFails) throw new Error('full');
      disk.queue = q && structuredClone(q);
    },
    loadQueue: async () => disk.queue,
    hold: async () => {
      if (opts.elsewhere) return null;
      disk.held++;
      return () => disk.held--;
    },
    makeEngine: async () => {
      await opts.loading;
      if (opts.engineFails) throw new Error('no engine');
      if (starts++ < (opts.failStarts ?? 0)) throw new Error('out of memory');
      engines++;
      return { engine: fakeEngine(failFen, opts.delayMs), used: 'lite' };
    },
    poolSize: (_id, mode) => (mode === 'balanced' ? 1 : (opts.pool ?? 2)),
    sizes: async (ids) => new Map(ids.filter((id) => GAMES[id]).map((id) => [id, GAMES[id].length + 1])),
    recordSpeed: (_e, _d, _m, positions) => recorded.push(positions),
  };
  return { runner: createBulkRunner(deps), stored, recorded, engines: () => engines, disk, opts };
}

/** Resolves when the runner's state satisfies `test`. */
const until = (runner: BulkRunner, test: (s: BulkState) => boolean) =>
  new Promise<void>((res) => {
    const off = runner.subscribe(() => {
      if (!test(runner.getState())) return;
      off();
      res();
    });
  });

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

  it('is cancelled at once while the engine is still loading', async () => {
    let loaded!: () => void;
    const { runner, stored } = setup({ pool: 1, loading: new Promise<void>((r) => (loaded = r)) });
    await runner.enqueue(['a'], { engine: 'lite', depth: 12 });
    await new Promise((r) => setTimeout(r, 5));
    runner.cancel();
    await runner.whenIdle();
    expect(runner.getState().status).toBe('idle');
    loaded();
    expect(stored.size).toBe(0);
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

describe('pausing, resuming and one run at a time', () => {
  const LITE = { engine: 'lite', depth: 12 } as const;

  it('pause keeps the unfinished games, resume goes on counting', async () => {
    const { runner, stored, disk } = setup({ pool: 1, delayMs: 3 });
    await runner.enqueue(['c', 'a', 'b'], LITE);
    await until(runner, (s) => s.done === 1);
    runner.pause();
    await runner.whenIdle();
    expect(runner.getState().finished?.left?.ids).toEqual(['a', 'b']);
    expect(disk.queue?.ids).toEqual(['a', 'b']);
    expect(disk.held).toBe(0);
    expect(await runner.resume()).toEqual({ queued: 2, skipped: 0 });
    expect(runner.getState()).toMatchObject({ done: 1, total: 3 });
    await runner.whenIdle();
    expect(runner.getState()).toMatchObject({ done: 3, posLeft: 0 });
    expect([...stored.keys()].sort()).toEqual(['a', 'b', 'c']);
    expect(disk.queue).toBeNull();
  });

  it('cancel drops the rest', async () => {
    const { runner, disk } = setup({ pool: 1, delayMs: 3 });
    await runner.enqueue(['c', 'a', 'b'], LITE);
    runner.cancel();
    await runner.whenIdle();
    expect(disk.queue).toBeNull();
    expect(runner.getState().finished).toMatchObject({ cancelled: true, left: undefined });
    runner.dismiss();
    expect(runner.getState().finished).toBeUndefined();
  });

  it('a resumed re-run analyses its games again', async () => {
    const reviews = { a: REVIEW_VERSION, b: REVIEW_VERSION };
    const saved = { ids: ['a', 'b'], ...LITE, savedAt: '' };
    const again = setup({ reviews, saved: { ...saved, rerun: true } });
    expect(await again.runner.resume()).toEqual({ queued: 2, skipped: 0 });
    await again.runner.whenIdle();
    expect(again.stored.get('a')?.plies).toHaveLength(4);
    // a plain queue skips what was reviewed meanwhile, and is gone when that is everything
    const plain = setup({ reviews, saved });
    expect(await plain.runner.resume()).toEqual({ queued: 0, skipped: 2 });
    expect(plain.disk.queue).toBeNull();
  });

  it('saves that a run is a re-run', async () => {
    const { runner, disk } = setup({ reviews: { a: REVIEW_VERSION }, delayMs: 3 });
    await runner.enqueue(['a'], { ...LITE, rerun: true });
    expect(disk.queue).toMatchObject({ ids: ['a'], rerun: true });
    await runner.whenIdle();
  });

  it('pauses when storage is full, with the unsaved game still to do', async () => {
    const { runner, stored, disk, opts } = setup({ pool: 1, room: 1 });
    await runner.enqueue(['c', 'a', 'b'], LITE);
    await runner.whenIdle();
    const s = runner.getState();
    expect(s.error).toMatch(/storage is full/i);
    expect(s.failed).toEqual([]);
    expect(stored.size).toBe(1);
    expect(disk.queue?.ids).toEqual(['a', 'b']);
    opts.room = undefined;
    await runner.resume();
    await runner.whenIdle();
    expect(stored.size).toBe(3);
  });

  it('keeps the queue when the engine cannot start', async () => {
    const { runner, disk } = setup({ engineFails: true });
    await runner.enqueue(['a', 'b'], LITE);
    await runner.whenIdle();
    expect(disk.queue?.ids.sort()).toEqual(['a', 'b']);
  });

  it('does not start while another tab runs a review', async () => {
    const saved = { ids: ['a'], ...LITE, savedAt: '' };
    const { runner, disk } = setup({ elsewhere: true, saved });
    expect(await runner.enqueue(['b'], LITE)).toEqual({ queued: 0, skipped: 0, elsewhere: true });
    expect(await runner.resume()).toMatchObject({ queued: 0, elsewhere: true });
    expect(runner.getState().status).toBe('idle');
    expect(disk.queue).toEqual(saved);
  });

  it('forgets a paused queue that another tab finished', async () => {
    const { runner, stored, disk } = setup({ pool: 1, delayMs: 3 });
    await runner.enqueue(['a', 'b'], { ...LITE, rerun: true });
    runner.pause();
    await runner.whenIdle();
    expect(disk.queue?.ids).toEqual(['a', 'b']);
    disk.queue = null;
    expect(await runner.resume()).toEqual({ queued: 0, skipped: 0 });
    await runner.enqueue(['c'], LITE);
    await runner.whenIdle();
    expect([...stored.keys()]).toEqual(['c']);
    expect(disk.queue).toBeNull();
  });

  it('resumes what is left when the queue could not be saved', async () => {
    const { runner, disk, opts } = setup({ pool: 1, delayMs: 3 });
    await runner.enqueue(['c', 'a', 'b'], { ...LITE, rerun: true });
    opts.queueFails = true;
    await until(runner, (s) => s.done === 1);
    runner.pause();
    await runner.whenIdle();
    expect(disk.queue?.ids).toEqual(['c', 'a', 'b']);
    expect(await runner.resume()).toEqual({ queued: 2, skipped: 0 });
    await runner.whenIdle();
    expect(runner.getState().done).toBe(3);
  });

  it('takes a game to the front, whether it was waiting or not', async () => {
    const { runner } = setup({ pool: 1, delayMs: 3 });
    await runner.enqueue(['long', 'b', 'c'], LITE);
    expect(runner.getState().queue).toEqual(['b', 'c']);
    expect(await runner.enqueue(['c'], { ...LITE, rerun: true, front: true })).toEqual({ queued: 1, skipped: 0 });
    expect(runner.getState()).toMatchObject({ queue: ['c', 'b'], total: 3 });
    await runner.enqueue(['a'], { ...LITE, front: true });
    expect(runner.getState()).toMatchObject({ queue: ['a', 'c', 'b'], total: 4 });
    runner.cancel();
    await runner.whenIdle();
  });

  it('a new run leaves a paused queue waiting', async () => {
    const saved = { ids: ['a', 'b', 'c'], engine: 'lite', depth: 20, savedAt: '' };
    const { runner, disk } = setup({ saved, delayMs: 3 });
    await runner.enqueue(['c'], { ...LITE, rerun: true, front: true });
    expect(runner.getState().single).toBe('c');
    expect(disk.queue).toMatchObject({ ids: ['c'], depth: 12, parked: { ids: ['a', 'b'], depth: 20 } });
    expect(savedCount(disk.queue!)).toBe(3);
    await runner.whenIdle();
    expect(disk.queue).toMatchObject({ ids: ['a', 'b'], depth: 20 });
  });

  it('leaves deleted games out of a run, whether they wait or are being analysed', async () => {
    const { runner, stored } = setup({ pool: 1, delayMs: 5 });
    await runner.enqueue(['long', 'a', 'b'], { engine: 'lite', depth: 12 });
    await until(runner, (s) => s.posDone > 0);
    await runner.drop(new Set(['long', 'b']));
    await runner.whenIdle();
    expect(runner.getState()).toMatchObject({ total: 1, done: 1, failed: [], posLeft: 0 });
    expect([...stored.keys()]).toEqual(['a']);
  });

  it('says nothing about a review whose game was deleted, and takes it out of a paused queue', async () => {
    const { runner, disk } = setup({
      pool: 1,
      delayMs: 5,
      saved: { ids: ['a', 'b'], engine: 'lite', depth: 12, savedAt: '' },
    });
    await runner.drop(new Set(['a']));
    expect(disk.queue?.ids).toEqual(['b']);
    await runner.enqueue(['long'], { engine: 'lite', depth: 12, front: true });
    await until(runner, (s) => s.posDone > 0);
    await runner.drop(new Set(['long', 'b']));
    await runner.whenIdle();
    expect(runner.getState()).toMatchObject({ status: 'idle', finished: undefined, total: 0 });
    expect(disk.queue).toBeNull();
  });

  it('retries the failed games', async () => {
    const { runner, stored } = setup({ pool: 1 });
    await runner.enqueue(['late', 'a'], LITE);
    await runner.whenIdle();
    expect(runner.getState().failed).toHaveLength(1);
    GAMES.late = ['e4'];
    expect(await runner.retryFailed()).toEqual({ queued: 1, skipped: 0 });
    await runner.whenIdle();
    delete GAMES.late;
    expect(runner.getState()).toMatchObject({ done: 1, failed: [] });
    expect(stored.has('late')).toBe(true);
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
