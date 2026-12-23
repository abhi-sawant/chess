import { useLiveQuery } from 'dexie-react-hooks';
import { useSyncExternalStore } from 'react';
import { putReviews } from '../db/gameFacts';
import { db, type Game, type SavedBulkQueue } from '../db/schema';
import type { EngineId } from '../engine/engines';
import {
  createReviewEngine,
  DEFAULT_POOL_MODE,
  reviewLimits,
  reviewPoolSize,
  type PoolMode,
} from '../engine/reviewEngine';
import { knownSpeed, recordSpeed } from '../engine/speed';
import type { Analyser } from '../engine/uci';
import { chunkSize, GameWork } from './analyzeGame';
import { makeStoredReview, type ReviewGame } from './buildReview';
import { REVIEW_MULTIPV, REVIEW_VERSION, type StoredReview } from './types';
import { screenWakeLock } from './wakeLock';

/** Reviews many games in the background, outside React, so a run survives navigation inside the app. */

export interface BulkState {
  status: 'idle' | 'running' | 'cancelling';
  /** game ids waiting to be analysed */
  queue: string[];
  /** game ids being analysed now -> [positions done, positions total] */
  active: Record<string, [number, number]>;
  done: number;
  /** positions analysed in this run, and still to do (waiting games counted by their move count) */
  posDone: number;
  posLeft: number;
  /** time spent analysing so far; a sleeping computer doesn't count */
  busyMs: number;
  /** wall time per position expected from earlier runs, until this run has its own */
  expectedMs?: number;
  failed: { id: string; error: string }[];
  /** games in the current (or last) run */
  total: number;
  engine: EngineId;
  depth: number;
  mode: PoolMode;
  notice?: string;
  error?: string;
  /** set when a run ends; cleared by dismiss() or a new run */
  finished?: { at: string; cancelled: boolean };
}

export interface EnqueueOptions {
  engine: EngineId;
  depth: number;
  /** how much of the processor to use */
  mode?: PoolMode;
  /** also re-analyse games that already have an up-to-date review */
  rerun?: boolean;
}

interface CreatedEngine {
  engine: Analyser;
  used: string;
  notice?: string;
}

export interface BulkDeps {
  getGame(id: string): Promise<(Pick<Game, 'id'> & ReviewGame) | undefined>;
  /** which of these ids already have an up-to-date review (asked in one go, never one game at a time) */
  upToDate(ids: string[]): Promise<Set<string>>;
  /** positions per game, for progress and time left; games missing here count as a typical one */
  sizes?(ids: string[]): Promise<Map<string, number>>;
  /** earlier speed (ms per position) for these settings */
  expectedMs?(engine: EngineId, depth: number, mode: PoolMode): number | undefined;
  /** a stretch of this run, to learn the device's speed from */
  recordSpeed?(engine: EngineId, depth: number, mode: PoolMode, positions: number, busyMs: number): void;
  putReview(r: StoredReview): Promise<unknown>;
  makeEngine(id: EngineId): Promise<CreatedEngine>;
  /** how many engines to run side by side for this build */
  poolSize(id: EngineId, mode: PoolMode): number;
  /** keeps what is left of the queue so a reload can offer to resume it; null clears it */
  saveQueue?(q: SavedBulkQueue | null): Promise<unknown>;
}

const SAVE_EVERY_MS = 15_000;

const TYPICAL_POSITIONS = 70;
/** longer gaps between two finished positions mean the computer slept, not that the engine was slow */
const MAX_GAP_MS = 30_000;

const IDLE: BulkState = {
  status: 'idle',
  queue: [],
  active: {},
  done: 0,
  posDone: 0,
  posLeft: 0,
  busyMs: 0,
  failed: [],
  total: 0,
  engine: 'lite',
  depth: 16,
  mode: DEFAULT_POOL_MODE,
};

interface OpenGame {
  id: string;
  game: Pick<Game, 'id'> & ReviewGame;
  work: GameWork;
}

interface Claim {
  g: OpenGame;
  part: [number, number];
}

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
      learn();
      const ids = [...Object.keys(state.active), ...state.queue];
      void deps
        .saveQueue?.(
          state.status === 'running' && ids.length
            ? { ids, engine: state.engine, depth: state.depth, mode: state.mode, savedAt: new Date().toISOString() }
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

  // the current run
  /** positions of each waiting game */
  const sizes = new Map<string, number>();
  const sizeOf = (id: string) => sizes.get(id) ?? TYPICAL_POSITIONS;
  /** games being analysed, oldest first */
  let open: OpenGame[] = [];
  /** engine slots still taking work */
  let live = 0;
  const slots = new Set<Promise<void>>();
  let claims: Promise<unknown> = Promise.resolve();
  let lastAt = 0;
  let recorded = { positions: 0, busyMs: 0 };

  /** hand the speed of this run so far to the estimates; small leftovers wait for the next call */
  const learn = () => {
    const positions = state.posDone - recorded.positions;
    if (positions < 100) return;
    deps.recordSpeed?.(state.engine, state.depth, state.mode, positions, state.busyMs - recorded.busyMs);
    recorded = { positions: state.posDone, busyMs: state.busyMs };
  };

  const close = (g: OpenGame, patch: Partial<BulkState>) => {
    open = open.filter((o) => o !== g);
    const { [g.id]: _gone, ...rest } = state.active;
    set({ active: rest, ...patch });
  };

  const fail = (g: OpenGame, e: unknown) => {
    if (g.work.failed) return;
    const left = g.work.total - g.work.done;
    g.work.failed = true;
    close(g, {
      posLeft: state.posLeft - left,
      failed: [...state.failed, { id: g.id, error: (e as Error).message || 'Review failed' }],
    });
  };

  /** Next run of positions: from a game already started if it has any left, else from the next waiting game. */
  async function claimNow(signal: AbortSignal): Promise<Claim | undefined> {
    while (!signal.aborted) {
      const g = open.find((o) => o.work.unclaimed > 0);
      if (g) {
        const unclaimed = open.reduce((a, o) => a + o.work.unclaimed, 0);
        return { g, part: g.work.claim(chunkSize(unclaimed, live, state.queue.length > 0)) };
      }
      // taken in place: copying a 50k-id queue for every game would be quadratic
      const id = state.queue.shift();
      if (!id) return undefined;
      const size = sizeOf(id);
      sizes.delete(id);
      set({ queue: state.queue, active: { ...state.active, [id]: [0, 1] } });
      try {
        const game = await deps.getGame(id);
        if (!game) throw new Error('Game not found');
        const next: OpenGame = { id, game, work: new GameWork(game.moves) };
        open.push(next);
        set({ posLeft: state.posLeft + next.work.total - size });
      } catch (e) {
        const { [id]: _gone, ...rest } = state.active;
        set({
          active: rest,
          posLeft: state.posLeft - size,
          failed: [...state.failed, { id, error: (e as Error).message || 'Review failed' }],
        });
      }
    }
    return undefined;
  }

  /** One engine at a time, so two idle engines don't open two games when one has enough for both. */
  function claim(signal: AbortSignal): Promise<Claim | undefined> {
    const p = claims.then(async () => {
      const c = await claimNow(signal);
      if (!c) live--; // counted out in the same step, so games added right after this start a new engine
      return c;
    });
    claims = p.catch(() => undefined);
    return p;
  }

  const onPosition = (g: OpenGame) => {
    const now = Date.now();
    const busyMs = state.busyMs + Math.min(MAX_GAP_MS, Math.max(0, now - lastAt));
    lastAt = now;
    set(
      {
        busyMs,
        posDone: state.posDone + 1,
        posLeft: state.posLeft - 1,
        active: { ...state.active, [g.id]: [g.work.done, g.work.total] },
      },
      true,
    );
  };

  async function slot(signal: AbortSignal) {
    let created: CreatedEngine | undefined;
    try {
      for (;;) {
        const c = await claim(signal);
        if (!c) return;
        const { g, part } = c;
        if (!created) {
          try {
            created = await deps.makeEngine(state.engine);
            lastAt ||= Date.now();
            if (created.notice && !state.notice) set({ notice: created.notice });
          } catch (e) {
            live--;
            // not the game's fault: hand its positions to an engine that did start
            g.work.release(part);
            // the last engine is gone with work left: give up on the whole run
            if (live === 0 && !signal.aborted) {
              set({ error: (e as Error).message || 'The engine could not start.', queue: [] });
            }
            return;
          }
        }
        try {
          const limits = reviewLimits(created.used as EngineId, state.depth);
          const opts = { depth: state.depth, multipv: REVIEW_MULTIPV, ...limits };
          await g.work.run(part, created.engine, opts, signal, () => onPosition(g));
        } catch (e) {
          if (signal.aborted) {
            live--;
            return;
          }
          fail(g, e);
          // the worker may be unusable after an error: start a fresh one for the next run of positions
          created.engine.terminate();
          created = undefined;
          continue;
        }
        if (!g.work.complete) continue;
        try {
          await deps.putReview(makeStoredReview(g.game, g.work.result(), created.used, state.depth));
          close(g, { done: state.done + 1 });
          persist();
        } catch (e) {
          fail(g, e);
        }
      }
    } finally {
      created?.engine.terminate();
    }
  }

  /** Start engines until the pool is full, or there is one for every few positions left. */
  function fillPool(signal: AbortSignal) {
    const n = Math.max(1, Math.min(deps.poolSize(state.engine, state.mode), Math.ceil(state.posLeft / 4)));
    while (live < n) {
      live++;
      const p = slot(signal).finally(() => slots.delete(p));
      slots.add(p);
    }
  }

  async function run() {
    ctrl = new AbortController();
    const signal = ctrl.signal;
    open = [];
    live = 0;
    lastAt = 0;
    recorded = { positions: 0, busyMs: 0 };
    fillPool(signal);
    while (slots.size) await Promise.all(slots);
    learn();
    ctrl = null;
    running = null;
    open = [];
    sizes.clear();
    set({
      status: 'idle',
      queue: [],
      active: {},
      posLeft: 0,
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
     * Queue games for review. While a run is going, new games join it with that run's engine, depth and mode.
     * Resolves with how many were queued and how many were skipped as already reviewed.
     */
    async enqueue(ids: string[], opts: EnqueueOptions): Promise<{ queued: number; skipped: number }> {
      const taken = new Set([...state.queue, ...Object.keys(state.active)]);
      const fresh = [...new Set(ids)].filter((id) => !taken.has(id));
      const done = opts.rerun ? new Set<string>() : await deps.upToDate(fresh);
      const todo = fresh.filter((id) => !done.has(id));
      const skipped = ids.length - todo.length;
      if (!todo.length) return { queued: 0, skipped };
      const found = await deps.sizes?.(todo);
      const positions = todo.reduce((a, id) => a + (found?.get(id) ?? TYPICAL_POSITIONS), 0);
      const addSizes = () => {
        for (const id of todo) sizes.set(id, found?.get(id) ?? TYPICAL_POSITIONS);
      };
      // checked only now: the run may have ended while the lookups above were going on
      if (state.status === 'running' && ctrl) {
        addSizes();
        for (const id of todo) state.queue.push(id);
        set({ queue: state.queue, total: state.total + todo.length, posLeft: state.posLeft + positions });
        persist(true);
        fillPool(ctrl.signal); // engines that had already run out of work
      } else if (state.status === 'idle') {
        addSizes();
        const mode = opts.mode ?? DEFAULT_POOL_MODE;
        set({
          status: 'running',
          queue: todo,
          active: {},
          done: 0,
          failed: [],
          total: todo.length,
          engine: opts.engine,
          depth: opts.depth,
          mode,
          posDone: 0,
          posLeft: positions,
          busyMs: 0,
          expectedMs: deps.expectedMs?.(opts.engine, opts.depth, mode),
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
      set({
        queue: state.queue.filter((q) => q !== id),
        total: state.total - 1,
        posLeft: state.posLeft - sizeOf(id),
      });
      sizes.delete(id);
      persist();
    },

    /** Clear the finished summary. */
    dismiss() {
      if (state.status === 'idle') set({ ...IDLE, engine: state.engine, depth: state.depth, mode: state.mode });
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
export async function upToDateIds(ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const stale = new Set(await db.reviews.where('version').below(REVIEW_VERSION).primaryKeys());
  for (let i = 0; i < ids.length; i += 1000) {
    const facts = await db.gameFacts.bulkGet(ids.slice(i, i + 1000));
    for (const f of facts) if (f?.reviewed && !stale.has(f.id)) out.add(f.id);
  }
  return out;
}

/** Positions per game (start position included), from the facts' move count. */
async function positionsOf(ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 1000) {
    for (const f of await db.gameFacts.bulkGet(ids.slice(i, i + 1000))) {
      if (f?.plies !== undefined) out.set(f.id, f.plies + 1);
    }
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
    // a game deleted while it was analysed leaves no review behind
    putReview: async (r) => {
      if (await db.games.where('id').equals(r.gameId).count()) await putReviews(db, [r]);
    },
    saveQueue: (q) => (q ? db.settings.put({ key: 'bulkQueue', value: q }) : db.settings.delete('bulkQueue')),
    sizes: positionsOf,
    expectedMs: (engine, depth, mode) => knownSpeed(engine, depth, mode)?.ms,
    recordSpeed,
    makeEngine: createReviewEngine,
    poolSize: reviewPoolSize,
  });
  const keepScreenOn = screenWakeLock();
  singleton.subscribe(() => keepScreenOn(singleton?.getState().status === 'running'));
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

/** Overall progress 0..1, by positions: games differ a lot in length. */
export function bulkProgress(s: BulkState): number {
  if (!s.total) return 0;
  const all = s.posDone + s.posLeft;
  return all ? Math.min(1, s.posDone / all) : 1;
}

/** the earlier speed counts as much as this many positions of the current run */
const PRIOR_POSITIONS = 50;

/** Time left (ms) from this run's speed, leaning on earlier runs at the start. Undefined until there is enough data. */
export function bulkTimeLeft(s: Pick<BulkState, 'posDone' | 'posLeft' | 'busyMs' | 'expectedMs'>): number | undefined {
  const prior = s.expectedMs === undefined ? 0 : PRIOR_POSITIONS;
  if (s.posLeft <= 0 || s.posDone + prior < 30) return undefined;
  return ((s.busyMs + prior * (s.expectedMs ?? 0)) / (s.posDone + prior)) * s.posLeft;
}
