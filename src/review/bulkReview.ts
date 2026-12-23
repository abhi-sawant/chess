import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { putReviews } from '../db/gameFacts';
import { db, type Game, type SavedBulkQueue } from '../db/schema';
import { isStorageFull } from '../db/storageFull';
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

/** Reviews games (one or many) in the background, outside React, so a run survives navigation inside the app. */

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
  /** the game of a run started for one game from its review page; absent once others join */
  single?: string;
  /** set when a run ends; cleared by dismiss() or a new run. `left`: it was paused, or stopped by an error, with these to do */
  finished?: {
    at: string;
    cancelled: boolean;
    left?: SavedBulkQueue;
    /** `left` could not be saved, so only this tab has it */
    unsaved?: boolean;
  };
}

export interface EnqueueOptions {
  engine: EngineId;
  depth: number;
  /** how much of the processor to use */
  mode?: PoolMode;
  /** also re-analyse games that already have an up-to-date review */
  rerun?: boolean;
  /** analyse these before the games already waiting */
  front?: boolean;
}

export interface EnqueueResult {
  queued: number;
  skipped: number;
  /** nothing was queued: another tab is running a review */
  elsewhere?: boolean;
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
  loadQueue?(): Promise<SavedBulkQueue | null | undefined>;
  /** one run at a time across all tabs: resolves with the way to end the hold, or null when another tab has it */
  hold?(): Promise<(() => void) | null>;
}

const SAVE_EVERY_MS = 15_000;

const STORAGE_FULL_ONE = 'Browser storage is full, so the review could not be saved. Free up some space first.';
const STORAGE_FULL_RUN = 'Browser storage is full, so the review was paused. Free up some space, then resume.';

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

/** Games left in a saved queue, those of older paused runs included. */
export const savedCount = (q: SavedBulkQueue): number => q.ids.length + (q.parked ? savedCount(q.parked) : 0);

/** A saved queue without `ids`; undefined when nothing is left. */
function without(q: SavedBulkQueue | null | undefined, ids: ReadonlySet<string>): SavedBulkQueue | undefined {
  if (!q) return undefined;
  const parked = without(q.parked, ids);
  const left = q.ids.filter((id) => !ids.has(id));
  return left.length ? { ...q, ids: left, parked } : parked;
}

interface Claim {
  g: OpenGame;
  part: [number, number];
}

/** What `p` gives, or undefined as soon as `signal` aborts. */
function orAborted<T>(p: Promise<T>, signal: AbortSignal): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const stop = () => resolve(undefined);
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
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
  /** What this run still has to do, unless it was discarded. */
  const unfinished = (): SavedBulkQueue | undefined => {
    const ids = stopping === 'discard' ? [] : [...Object.keys(state.active), ...state.queue];
    if (!ids.length) return undefined;
    const { engine, depth, mode } = state;
    return { ids, engine, depth, mode, rerun, savedAt: new Date().toISOString(), parked };
  };
  /** Throttled: a 50k-id queue is rewritten at most every SAVE_EVERY_MS, not once per game. */
  const persist = (now = false): Promise<unknown> => {
    const write = async () => {
      saveTimer = null;
      learn();
      // full storage keeps the row saved before, which holds at least as many games
      await deps.saveQueue?.(unfinished() ?? parked ?? null).catch(() => undefined);
    };
    if (now) {
      if (saveTimer) clearTimeout(saveTimer);
      return write();
    }
    saveTimer ??= setTimeout(() => void write(), SAVE_EVERY_MS);
    return Promise.resolve();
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
  /** the queue holds games to review again, so a resumed run must not skip them as already reviewed */
  let rerun = false;
  /** a queue paused earlier with settings of its own: it waits until this run is over */
  let parked: SavedBulkQueue | undefined;
  /** why the run is being stopped: keep what is left for later, or drop it */
  let stopping: 'pause' | 'discard' | undefined;
  /**
   * The queue paused earlier. The saved one counts, not what this tab remembers: another tab may have finished it or
   * thrown it away since.
   */
  const paused = async (): Promise<SavedBulkQueue | null | undefined> =>
    state.finished?.unsaved ? state.finished.left : deps.loadQueue?.();
  /** calls to enqueue take turns, so two of them can't both start a run */
  let turn: Promise<unknown> = Promise.resolve();

  /** hand the speed of this run so far to the estimates; small leftovers wait for the next call */
  const learn = () => {
    const positions = state.posDone - recorded.positions;
    // one game says little: most of its time goes to starting engines and waiting for the last one
    if (positions < 100 || state.single) return;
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

  /** End the run: `pause` keeps the unfinished games for later. */
  const stop = (how: 'pause' | 'discard', error?: string) => {
    if (state.status !== 'running') return;
    stopping = how;
    set({ status: 'cancelling', ...(how === 'discard' && { queue: [] }), ...(error && { error }) });
    ctrl?.abort();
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
            const made = deps.makeEngine(state.engine);
            const first = await orAborted(made, signal);
            if (!first) {
              // cancelled while it was loading: don't wait for it, only throw it away when it is there
              made.then(
                (c) => c.engine.terminate(),
                () => undefined,
              );
              live--;
              return;
            }
            created = first;
            lastAt ||= Date.now();
            if (created.notice && !state.notice) set({ notice: created.notice });
          } catch (e) {
            live--;
            // not the game's fault: hand its positions to an engine that did start
            g.work.release(part);
            // the last engine is gone with work left: give up on the whole run
            if (live === 0) stop('pause', (e as Error).message || 'The engine could not start.');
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
          void persist();
        } catch (e) {
          // the next games could not be saved either: stop, with this one still to do
          if (isStorageFull(e)) stop('pause', state.single ? STORAGE_FULL_ONE : STORAGE_FULL_RUN);
          else fail(g, e);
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

  async function run(release: () => void) {
    ctrl = new AbortController();
    const signal = ctrl.signal;
    open = [];
    live = 0;
    lastAt = 0;
    recorded = { positions: state.posDone, busyMs: state.busyMs };
    fillPool(signal);
    while (slots.size) await Promise.all(slots);
    // a single game that failed says so on its page, where it can be started again
    const left = state.single && state.error ? undefined : unfinished();
    learn();
    ctrl = null;
    open = [];
    sizes.clear();
    set({
      status: 'idle',
      queue: [],
      active: {},
      posLeft: 0,
      finished: { at: new Date().toISOString(), cancelled: signal.aborted, left },
    });
    if ((state.single && stopping === 'discard') || !state.total) dismiss(); // nothing to tell about it
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    try {
      await deps.saveQueue?.(left ?? parked ?? null);
    } catch {
      if (left && state.finished?.left === left) set({ finished: { ...state.finished, unsaved: true } });
    }
    release();
  }

  interface Start extends EnqueueOptions {
    /** the saved queue these games come from: the run goes on counting where it was paused */
    resume?: SavedBulkQueue;
  }

  async function add(ids: string[], opts: Start): Promise<EnqueueResult> {
    if (opts.front && state.status === 'running') {
      // already waiting: only its place changes
      const waiting = new Set(state.queue);
      const move = ids.filter((id) => waiting.has(id));
      for (const id of move) state.queue.splice(state.queue.indexOf(id), 1);
      state.queue.unshift(...move);
      if (move.length) set({ queue: state.queue });
      if (move.length === ids.length) return { queued: move.length, skipped: 0 };
    }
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
    /** the last run may still be saving what it left */
    const settle = async () => {
      if (state.status === 'idle') await running;
    };
    await settle();
    // checked only now: the run may have ended while the lookups above were going on
    if (state.status === 'running' && ctrl) {
      addSizes();
      if (opts.front) state.queue.unshift(...todo);
      else for (const id of todo) state.queue.push(id);
      rerun ||= !!opts.rerun;
      const again = new Set(todo);
      const failed = state.failed.filter((f) => !again.has(f.id));
      set({
        queue: state.queue,
        failed,
        total: state.total + todo.length - (state.failed.length - failed.length),
        posLeft: state.posLeft + positions,
        single: undefined,
      });
      void persist(true);
      fillPool(ctrl.signal); // engines that had already run out of work
      return { queued: todo.length, skipped };
    }
    if (state.status !== 'idle') return { queued: 0, skipped: ids.length };
    const release = deps.hold ? await deps.hold() : () => undefined;
    if (!release) return { queued: 0, skipped, elsewhere: true };
    const { resume } = opts;
    const before = resume ? resume.parked : await paused();
    parked = without(before, new Set(todo));
    addSizes();
    rerun = !!opts.rerun;
    stopping = undefined;
    const mode = opts.mode ?? DEFAULT_POOL_MODE;
    const goOn = resume && state.finished?.left ? state : IDLE;
    set({
      status: 'running',
      queue: todo,
      active: {},
      done: goOn.done,
      failed: goOn.failed,
      total: goOn.done + goOn.failed.length + todo.length,
      engine: opts.engine,
      depth: opts.depth,
      mode,
      posDone: goOn.posDone,
      posLeft: positions,
      busyMs: goOn.busyMs,
      expectedMs: deps.expectedMs?.(opts.engine, opts.depth, mode),
      single: opts.front && todo.length === 1 ? todo[0] : undefined,
      notice: undefined,
      error: undefined,
      finished: undefined,
    });
    void persist(true);
    running = run(release);
    return { queued: todo.length, skipped };
  }

  const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
    const p = turn.then(job);
    turn = p.catch(() => undefined);
    return p;
  };
  const dismiss = () => {
    if (state.status !== 'idle') return;
    const { engine, depth, mode } = state;
    const gone = { single: undefined, finished: undefined, error: undefined, notice: undefined };
    set({ ...IDLE, ...gone, engine, depth, mode });
  };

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
     * Resolves with how many were queued and how many were skipped as already reviewed. A queue paused earlier waits
     * until the new run is over.
     */
    enqueue: (ids: string[], opts: EnqueueOptions): Promise<EnqueueResult> => inTurn(() => add(ids, opts)),

    /** Carry on with a queue that was paused or interrupted. */
    resume: (): Promise<EnqueueResult> =>
      inTurn(async () => {
        if (state.status === 'idle') await running; // it may still be saving what it left
        const q = await paused();
        if (!q || state.status !== 'idle') return { queued: 0, skipped: 0 };
        const { engine, depth, mode, rerun: again } = q;
        const r = await add(q.ids, { engine: engine as EngineId, depth, mode, rerun: again, resume: q });
        if (!r.queued && !r.elsewhere) {
          // nothing of it is left to do
          await deps.saveQueue?.(q.parked ?? null);
          dismiss();
        }
        return r;
      }),

    /** Stop for now. What is left stays saved, for `resume`. */
    pause: () => stop('pause'),

    /** Stop the run and drop what is left of it. Games already finished stay saved. */
    cancel() {
      if (state.status === 'idle') dismiss();
      else stop('discard');
    },

    /** Drop a paused queue. */
    async discardSaved() {
      if (state.status !== 'idle') return;
      dismiss();
      await deps.saveQueue?.(null);
    },

    /** Analyse the failed games of this run once more, with its settings. */
    retryFailed: (): Promise<EnqueueResult> => {
      const { failed, engine, depth, mode } = state;
      return inTurn(() =>
        add(
          failed.map((f) => f.id),
          { engine, depth, mode, rerun: true },
        ),
      );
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
      void persist();
    },

    /** These games were deleted: leave them out, running, waiting or paused, instead of failing on each. */
    async drop(ids: ReadonlySet<string>) {
      if (state.status === 'idle') {
        const q = await paused();
        const left = without(q, ids);
        if (!q || (left && savedCount(left) === savedCount(q))) return;
        if (state.finished?.left) set({ finished: { ...state.finished, left } });
        await deps.saveQueue?.(left ?? null);
        return;
      }
      parked = without(parked, ids);
      const queue = state.queue.filter((id) => !ids.has(id));
      let gone = 0;
      let positions = 0;
      for (const id of state.queue)
        if (ids.has(id)) {
          gone++;
          positions += sizeOf(id);
          sizes.delete(id);
        }
      const active = { ...state.active };
      for (const g of open.filter((o) => ids.has(o.id) && !o.work.complete)) {
        gone++;
        positions += g.work.total - g.work.done;
        g.work.failed = true; // its engines stop after the position they are at
        delete active[g.id];
      }
      if (!gone) return;
      open = open.filter((o) => !o.work.failed);
      set({ queue, active, total: state.total - gone, posLeft: state.posLeft - positions });
      void persist();
    },

    /** Clear the finished summary. */
    dismiss,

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

const LOCK = 'chess-stats:bulk-review';

/** this tab has the lock */
let holding = false;

/** Taken for as long as a run lasts, and freed by the browser if the tab goes away. */
async function holdLock(): Promise<(() => void) | null> {
  if (!navigator.locks) return () => undefined;
  // the lock of a run that has just ended takes a moment to come free: ask again before blaming another tab
  return (await askLock()) ?? (await new Promise((r) => setTimeout(r, 200)), askLock());
}

function askLock(): Promise<(() => void) | null> {
  return new Promise((resolve) => {
    navigator.locks
      .request(LOCK, { ifAvailable: true }, async (lock) => {
        if (!lock) {
          resolve(null);
          return;
        }
        holding = true;
        await new Promise<void>((release) => resolve(release));
      })
      .catch(() => resolve(() => undefined))
      .finally(() => (holding = false));
  });
}

/** True while another tab runs a review. */
export function useBulkElsewhere(): boolean {
  const mine = useBulkReview().status !== 'idle';
  // a run saves its queue when it starts, which is what tells the other tabs to look
  const savedAt = useSavedBulkQueue()?.savedAt;
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const locks = navigator.locks as LockManager | undefined;
    if (mine || !locks) {
      setHeld(false);
      return;
    }
    const ctrl = new AbortController();
    const watch = async () => {
      const { held: now } = await locks.query();
      if (ctrl.signal.aborted) return;
      // our own is let go a moment after the run ends
      const on = !holding && !!now?.some((l) => l.name === LOCK);
      setHeld(on);
      // granted when the run is over
      if (on) await locks.request(LOCK, { mode: 'shared', signal: ctrl.signal }, () => setHeld(false));
    };
    watch().catch(() => undefined);
    return () => ctrl.abort();
  }, [mine, savedAt]);
  return held && !mine;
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
    loadQueue: async () => {
      const row = await db.settings.get('bulkQueue');
      return row?.key === 'bulkQueue' ? row.value : null;
    },
    hold: holdLock,
    sizes: positionsOf,
    expectedMs: (engine, depth, mode) => knownSpeed(engine, depth, mode)?.ms,
    recordSpeed,
    makeEngine: (id) => createReviewEngine(id),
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
