import { useSyncExternalStore } from 'react';
import { db, type Game } from '../db/schema';
import { createEngine } from '../engine/createEngine';
import type { EngineId } from '../engine/engines';
import type { Analyser } from '../engine/uci';
import { AbortError, analyzeGame } from './analyzeGame';
import { makeStoredReview, REVIEW_MULTIPV, REVIEW_VERSION, type StoredReview } from './types';

/** Reviews many games in the background, outside React, so a run survives navigation inside the app. */

export interface BulkState {
  status: 'idle' | 'running' | 'cancelling';
  /** game ids waiting to be analysed */
  queue: string[];
  /** game ids being analysed now -> [positions done, positions total] */
  active: Record<string, [number, number]>;
  done: number;
  failed: { id: string; error: string }[];
  /** games in the current (or last) run */
  total: number;
  engine: EngineId;
  depth: number;
  notice?: string;
  error?: string;
  /** set when a run ends; cleared by dismiss() or a new run */
  finished?: { at: string; cancelled: boolean };
}

export interface EnqueueOptions {
  engine: EngineId;
  depth: number;
  /** also re-analyse games that already have an up-to-date review */
  rerun?: boolean;
}

interface CreatedEngine {
  engine: Analyser;
  used: string;
  notice?: string;
}

export interface BulkDeps {
  getGame(id: string): Promise<Pick<Game, 'id' | 'moves'> | undefined>;
  getReview(id: string): Promise<Pick<StoredReview, 'version'> | undefined>;
  putReview(r: StoredReview): Promise<unknown>;
  makeEngine(id: EngineId): Promise<CreatedEngine>;
  /** how many engines to run side by side for this build */
  poolSize(id: EngineId): number;
}

/** Engines run side by side: single-thread builds one per spare core (max 4; 2 for the 94 MB build), multi-thread alone. */
export function defaultPoolSize(id: EngineId): number {
  if (id === 'lite-mt') return 1;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
  return Math.max(1, Math.min(id === 'full' ? 2 : 4, cores - 1));
}

const IDLE: BulkState = {
  status: 'idle',
  queue: [],
  active: {},
  done: 0,
  failed: [],
  total: 0,
  engine: 'lite',
  depth: 16,
};

export function createBulkRunner(deps: BulkDeps) {
  let state: BulkState = IDLE;
  let ctrl: AbortController | null = null;
  let running: Promise<void> | null = null;
  const subs = new Set<() => void>();
  let emitTimer: ReturnType<typeof setTimeout> | null = null;

  const emit = () => {
    if (emitTimer) {
      clearTimeout(emitTimer);
      emitTimer = null;
    }
    for (const s of [...subs]) s();
  };
  /** replace state; progress-only updates are batched so the UI isn't re-rendered for every position */
  const set = (patch: Partial<BulkState>, lazy = false) => {
    state = { ...state, ...patch };
    if (!lazy) emit();
    else if (!emitTimer) emitTimer = setTimeout(emit, 200);
  };

  async function slot(signal: AbortSignal, shared: { engines: number; created: number }) {
    let created: CreatedEngine | undefined;
    try {
      while (state.queue.length && !signal.aborted) {
        if (!created) {
          try {
            created = await deps.makeEngine(state.engine);
            shared.created++;
            if (created.notice && !state.notice) set({ notice: created.notice });
          } catch (e) {
            shared.engines--;
            // the last slot that could not start an engine gives up on the whole run
            if (shared.engines === 0 && shared.created === 0) {
              set({ error: (e as Error).message || 'The engine could not start.', queue: [] });
            }
            return;
          }
          if (signal.aborted) break;
        }
        const id = state.queue[0];
        if (!id) break;
        set({ queue: state.queue.slice(1), active: { ...state.active, [id]: [0, 1] } });
        try {
          const game = await deps.getGame(id);
          if (!game) throw new Error('Game not found');
          const plies = await analyzeGame(game, created.engine, {
            depth: state.depth,
            multipv: REVIEW_MULTIPV,
            signal,
            onProgress: (d, tot) => {
              if (state.active[id]) set({ active: { ...state.active, [id]: [d, tot] } }, true);
            },
          });
          await deps.putReview(makeStoredReview(id, plies, created.used, state.depth));
          set({ done: state.done + 1 });
        } catch (e) {
          if (e instanceof AbortError || signal.aborted) break;
          set({ failed: [...state.failed, { id, error: (e as Error).message || 'Review failed' }] });
          // the worker may be unusable after an error: start a fresh one for the next game
          created.engine.terminate();
          created = undefined;
        } finally {
          const { [id]: _gone, ...rest } = state.active;
          set({ active: rest });
        }
      }
    } finally {
      created?.engine.terminate();
    }
  }

  async function run() {
    ctrl = new AbortController();
    const signal = ctrl.signal;
    const n = Math.max(1, Math.min(deps.poolSize(state.engine), state.queue.length));
    const shared = { engines: n, created: 0 };
    await Promise.all(Array.from({ length: n }, () => slot(signal, shared)));
    ctrl = null;
    running = null;
    set({
      status: 'idle',
      queue: [],
      active: {},
      finished: { at: new Date().toISOString(), cancelled: signal.aborted },
    });
  }

  return {
    getState: () => state,
    subscribe: (fn: () => void) => {
      subs.add(fn);
      return () => {
        subs.delete(fn);
      };
    },

    /**
     * Queue games for review. While a run is going, new games join it with that run's engine and depth.
     * Resolves with how many were queued and how many were skipped as already reviewed.
     */
    async enqueue(ids: string[], opts: EnqueueOptions): Promise<{ queued: number; skipped: number }> {
      const busy = state.status !== 'idle';
      const taken = new Set([...state.queue, ...Object.keys(state.active)]);
      const fresh = [...new Set(ids)].filter((id) => !taken.has(id));
      const todo: string[] = [];
      for (const id of fresh) {
        if (!opts.rerun) {
          const r = await deps.getReview(id);
          if (r && r.version >= REVIEW_VERSION) continue;
        }
        todo.push(id);
      }
      const skipped = ids.length - todo.length;
      if (!todo.length) return { queued: 0, skipped };
      if (busy && state.status === 'running') {
        set({ queue: [...state.queue, ...todo], total: state.total + todo.length });
      } else if (!busy) {
        set({
          status: 'running',
          queue: todo,
          active: {},
          done: 0,
          failed: [],
          total: todo.length,
          engine: opts.engine,
          depth: opts.depth,
          notice: undefined,
          error: undefined,
          finished: undefined,
        });
        running = run();
      } else {
        return { queued: 0, skipped: ids.length };
      }
      return { queued: todo.length, skipped };
    },

    /** Stop the run. Games already finished stay saved. */
    cancel() {
      if (state.status !== 'running') return;
      set({ status: 'cancelling', queue: [] });
      ctrl?.abort();
    },

    /** Take one waiting game out of the queue. */
    remove(id: string) {
      if (!state.queue.includes(id)) return;
      set({ queue: state.queue.filter((q) => q !== id), total: state.total - 1 });
    },

    /** Clear the finished summary. */
    dismiss() {
      if (state.status === 'idle') set({ ...IDLE, engine: state.engine, depth: state.depth });
    },

    /** for tests: resolves when the current run has ended */
    whenIdle: () => running ?? Promise.resolve(),
  };
}

export type BulkRunner = ReturnType<typeof createBulkRunner>;

let singleton: BulkRunner | null = null;

/** The app-wide runner, backed by IndexedDB and Stockfish workers. Created on first use. */
export function bulkReview(): BulkRunner {
  if (singleton) return singleton;
  singleton = createBulkRunner({
    getGame: (id) => db.games.get(id),
    getReview: (id) => db.reviews.get(id),
    putReview: (r) => db.reviews.put(r),
    makeEngine: (id) => createEngine(id),
    poolSize: defaultPoolSize,
  });
  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', (e) => {
      if (singleton && singleton.getState().status !== 'idle') e.preventDefault();
    });
  }
  return singleton;
}

export function useBulkReview(): BulkState {
  const r = bulkReview();
  return useSyncExternalStore(r.subscribe, r.getState);
}

/** Overall progress 0..1, counting partly analysed games. */
export function bulkProgress(s: BulkState): number {
  if (!s.total) return 0;
  const partial = Object.values(s.active).reduce((a, [d, t]) => a + d / Math.max(1, t), 0);
  return Math.min(1, (s.done + s.failed.length + partial) / s.total);
}
