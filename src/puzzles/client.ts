// The page's side of puzzle.worker.ts. Two instances of the same worker, so building puzzles from the user's games
// never holds up finding the next puzzle.
import { todayKey } from './daily';
import type { PickRequest, PuzzleCall, PuzzleReply, PuzzleRequest } from './puzzle.worker';
import type { Spot } from './spot';
import type { ReviewMethod } from '../review/types';
import type { Puzzle } from './types';

/**
 * An idle worker lets go of its unpacked files after this long (see MAX_SHARDS in source.ts). It isn't stopped: after a
 * deploy the script it was started from may be gone, and then a tab left open could not start another.
 */
export const IDLE_MS = 3 * 60_000;

/** The worker's script could not be fetched: no connection, or a newer version of the app replaced it. */
export class WorkerMissing extends Error {}

interface CallOptions {
  /** aborted when the answer is no longer needed (the page was left); the call then never settles */
  signal?: AbortSignal;
  onProgress?: (done: number, of: number) => void;
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  onProgress?: (done: number, of: number) => void;
}

export class PuzzleWorker {
  private worker?: Worker;
  private idle?: ReturnType<typeof setTimeout>;
  private n = 0;
  private pending = new Map<number, Pending>();

  call<T>(req: PuzzleCall, o: CallOptions = {}): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const n = ++this.n;
      const w = this.start();
      clearTimeout(this.idle);
      this.pending.set(n, { resolve: resolve as (v: unknown) => void, reject, onProgress: o.onProgress });
      w.postMessage({ ...req, n } satisfies PuzzleRequest);
      o.signal?.addEventListener('abort', () => {
        if (!this.pending.has(n)) return;
        this.done(n);
        w.postMessage({ op: 'cancel', n } satisfies PuzzleRequest);
      });
    });
  }

  private done(n: number) {
    this.pending.delete(n);
    if (this.pending.size) return;
    clearTimeout(this.idle);
    this.idle = setTimeout(() => {
      this.worker?.postMessage({ op: 'free', n: 0 } satisfies PuzzleRequest);
    }, IDLE_MS);
  }

  private start(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('./puzzle.worker.ts', import.meta.url), { type: 'module' });
    let ran = false;
    w.onmessage = (e: MessageEvent<PuzzleReply>) => {
      ran = true;
      const p = this.pending.get(e.data.n);
      if (e.data.progress) {
        p?.onProgress?.(...e.data.progress);
        return;
      }
      this.done(e.data.n);
      if (e.data.error !== undefined) p?.reject(new Error(e.data.error));
      else p?.resolve(e.data.result);
    };
    // The worker script failed to load or crashed: fail what is waiting, and start a new one on the next call.
    w.onerror = () => {
      w.terminate();
      this.worker = undefined;
      const why = ran ? new Error('The puzzle worker stopped.') : new WorkerMissing('The puzzle worker did not start.');
      for (const p of this.pending.values()) p.reject(why);
      this.pending.clear();
    };
    this.worker = w;
    return w;
  }
}

const finder = new PuzzleWorker();
const mine = new PuzzleWorker();

export const requestPuzzle = (opts: PickRequest) => finder.call<Puzzle | undefined>({ op: 'pick', opts });
export const requestDaily = (day = todayKey()) => finder.call<Puzzle | undefined>({ op: 'daily', day });
/** One puzzle by id. Looks at more than a few nearby files only with `everywhere`, which downloads the database. */
export const requestById = (
  id: string,
  { ratingHint, everywhere, ...o }: CallOptions & { ratingHint?: number; everywhere?: boolean } = {},
) => finder.call<Puzzle | undefined>({ op: 'find', id, ratingHint, everywhere }, o);
/** Resolves once the files a run needs for puzzles around these ratings are on the device. */
export const requestReady = (targets: number[]) => finder.call<undefined>({ op: 'ready', targets });
/** The puzzles of a new set. */
export const requestSet = (opts: Extract<PuzzleCall, { op: 'set' }>['opts']) =>
  finder.call<Puzzle[]>({ op: 'set', opts });
/** A blunder to find among a few moves of a reviewed game. */
export const requestSpot = (method: ReviewMethod, seen: string[]) =>
  mine.call<Spot | undefined>({ op: 'spot', method, seen });
/** One puzzle from the user's own games by its id, also one that `requestMine` no longer lists. */
export const requestOwn = (id: string, method: ReviewMethod) =>
  mine.call<Puzzle | undefined>({ op: 'own', id, method });
/** puzzles from the user's reviewed games, judged with `method` (the worker can't read the Settings default) */
export const requestMine = (method: ReviewMethod) => mine.call<Puzzle[]>({ op: 'mine', method });
