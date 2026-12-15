import { useLiveQuery } from 'dexie-react-hooks';
import { useSyncExternalStore } from 'react';
import { putReviews } from '../db/gameFacts';
import { db, type Game, type SavedBulkQueue } from '../db/schema';
import { createEngine } from '../engine/createEngine';
import type { EngineId } from '../engine/engines';
import type { Analyser } from '../engine/uci';
import { AbortError, analyzeGame } from './analyzeGame';
import { makeStoredReview } from './buildReview';
import { REVIEW_MULTIPV, REVIEW_VERSION, type StoredReview } from './types';

/** Reviews many games in the background, outside React, so a run survives navigation inside the app. */

export interface BulkState {
  status: 'idle' | 'running' | 'cancelling';
  /** game ids waiting to be analysed */
  queue: string[];
  /** game ids being analysed now -> [positions done, positions total] */
  active: Record<string, [number, number]>;
  done: number;
  /** when the run started (ms), for the time-left estimate */
  startedAt?: number;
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
  getGame(id: string): Promise<Pick<Game, 'id' | 'moves' | 'opening'> | undefined>;
  /** which of these ids already have an up-to-date review (asked in one go, never one game at a time) */
  upToDate(ids: string[]): Promise<Set<string>>;
  putReview(r: StoredReview): Promise<unknown>;
  makeEngine(id: EngineId): Promise<CreatedEngine>;
  /** how many engines to run side by side for this build */
  poolSize(id: EngineId): number;
  /** keeps what is left of the queue so a reload can offer to resume it; null clears it */
  saveQueue?(q: SavedBulkQueue | null): Promise<unknown>;
}

const SAVE_EVERY_MS = 15_000;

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
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Throttled: a 50k-id queue is rewritten at most every SAVE_EVERY_MS, not once per game. */
  const persist = (now = false) => {
    if (!deps.saveQueue) return;
    const write = () => {
      saveTimer = null;
      const ids = [...Object.keys(state.active), ...state.queue];
      void deps
        .saveQueue?.(
          state.status === 'running' && ids.length
            ? { ids, engine: state.engine, depth: state.depth, savedAt: new Date().toISOString() }
            : null,
        )
        .catch(() => undefined);
    };
    if (now) {
      if (saveTimer) clearTimeout(saveTimer);
      write();
    } else saveTimer ??= setTimeout(write, SAVE_EVERY_MS);
  };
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
        // taken in place: copying a 50k-id queue for every game would be quadratic
        state.queue.shift();
        set({ queue: state.queue, active: { ...state.active, [id]: [0, 1] } });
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
          await deps.putReview(makeStoredReview(game, plies, created.used, state.depth));
          set({ done: state.done + 1 });
          persist();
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
    persist(true);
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
      const done = opts.rerun ? new Set<string>() : await deps.upToDate(fresh);
      const todo = fresh.filter((id) => !done.has(id));
      const skipped = ids.length - todo.length;
      if (!todo.length) return { queued: 0, skipped };
      if (busy && state.status === 'running') {
        for (const id of todo) state.queue.push(id);
        set({ queue: state.queue, total: state.total + todo.length });
        persist(true);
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
          startedAt: Date.now(),
          notice: undefined,
          error: undefined,
          finished: undefined,
        });
        persist(true);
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
      persist(true);
    },

    /** Take one waiting game out of the queue. */
    remove(id: string) {
      if (!state.queue.includes(id)) return;
      set({ queue: state.queue.filter((q) => q !== id), total: state.total - 1 });
      persist();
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

/**
 * Ids that already have a current-version review: the facts' reviewed flag (one slim row each) minus the few
 * reviews the `version` index lists as outdated. Nothing is loaded one game at a time and no review is read.
 */
async function upToDateIds(ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const stale = new Set(await db.reviews.where('version').below(REVIEW_VERSION).primaryKeys());
  for (let i = 0; i < ids.length; i += 1000) {
    const facts = await db.gameFacts.bulkGet(ids.slice(i, i + 1000));
    for (const f of facts) if (f?.reviewed && !stale.has(f.id)) out.add(f.id);
  }
  return out;
}

/** What is left of a bulk review that was interrupted (tab closed, reload). undefined while loading. */
export function useSavedBulkQueue(): SavedBulkQueue | null | undefined {
  return useLiveQuery(async () => {
    const row = await db.settings.get('bulkQueue');
    return row?.key === 'bulkQueue' ? row.value : null;
  }, []);
}

let singleton: BulkRunner | null = null;

/** The app-wide runner, backed by IndexedDB and Stockfish workers. Created on first use. */
export function bulkReview(): BulkRunner {
  if (singleton) return singleton;
  singleton = createBulkRunner({
    getGame: (id) => db.games.get(id),
    upToDate: upToDateIds,
    putReview: (r) => putReviews(db, [r]),
    saveQueue: (q) => (q ? db.settings.put({ key: 'bulkQueue', value: q }) : db.settings.delete('bulkQueue')),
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
