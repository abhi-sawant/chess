// The page's side of puzzle.worker.ts. Two instances of the same worker, so building puzzles from the user's games
// never holds up finding the next puzzle.
import { todayKey } from './daily';
import type { PickRequest, PuzzleCall, PuzzleReply, PuzzleRequest } from './puzzle.worker';
import type { ReviewMethod } from '../review/types';
import type { Puzzle } from './types';

class PuzzleWorker {
  private worker?: Worker;
  private n = 0;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  call<T>(req: PuzzleCall): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const n = ++this.n;
      const w = this.start();
      this.pending.set(n, { resolve: resolve as (v: unknown) => void, reject });
      w.postMessage({ ...req, n } satisfies PuzzleRequest);
    });
  }

  private start(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('./puzzle.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<PuzzleReply>) => {
      const p = this.pending.get(e.data.n);
      this.pending.delete(e.data.n);
      if (e.data.error !== undefined) p?.reject(new Error(e.data.error));
      else p?.resolve(e.data.result);
    };
    // The worker script failed to load or crashed: fail what is waiting, and start a new one on the next call.
    w.onerror = () => {
      w.terminate();
      this.worker = undefined;
      for (const p of this.pending.values()) p.reject(new Error('The puzzle worker stopped.'));
      this.pending.clear();
    };
    this.worker = w;
    return w;
  }
}

const finder = new PuzzleWorker();
const mine = new PuzzleWorker();

export const requestPuzzle = (opts: PickRequest) => finder.call<Puzzle | undefined>({ op: 'pick', opts });
export const requestDaily = () => finder.call<Puzzle | undefined>({ op: 'daily', day: todayKey() });
export const requestById = (id: string, ratingHint?: number) =>
  finder.call<Puzzle | undefined>({ op: 'find', id, ratingHint });
/** puzzles from the user's reviewed games, judged with `method` (the worker can't read the Settings default) */
export const requestMine = (method: ReviewMethod) => mine.call<Puzzle[]>({ op: 'mine', method });
