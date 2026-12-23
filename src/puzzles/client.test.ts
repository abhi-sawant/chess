import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IDLE_MS, PuzzleWorker, WorkerMissing } from './client';
import type { PuzzleReply, PuzzleRequest } from './puzzle.worker';

class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage?: (e: { data: PuzzleReply }) => void;
  onerror?: () => void;
  sent: PuzzleRequest[] = [];
  stopped = false;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(m: PuzzleRequest) {
    this.sent.push(m);
  }
  terminate() {
    this.stopped = true;
  }
}

beforeEach(() => {
  FakeWorker.all = [];
  vi.useFakeTimers();
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('frees the memory of an idle worker, never of a busy one, and keeps the worker', async () => {
  const freed = () => a.sent.some((m) => m.op === 'free');
  const w = new PuzzleWorker();
  const first = w.call({ op: 'ready', targets: [] });
  const [a] = FakeWorker.all;
  vi.advanceTimersByTime(IDLE_MS * 2);
  expect(freed()).toBe(false);
  a.onmessage!({ data: { n: 1 } });
  await first;
  vi.advanceTimersByTime(IDLE_MS - 1);
  void w.call({ op: 'ready', targets: [] });
  vi.advanceTimersByTime(IDLE_MS);
  expect(freed()).toBe(false);
  a.onmessage!({ data: { n: 2 } });
  vi.advanceTimersByTime(IDLE_MS);
  expect(freed()).toBe(true);
  // after a deploy its script may be gone, so another one could not be started
  void w.call({ op: 'ready', targets: [] });
  expect(FakeWorker.all).toHaveLength(1);
  expect(a.stopped).toBe(false);
});

it('tells a script that is gone from a worker that crashed, and starts another on the next call', async () => {
  const w = new PuzzleWorker();
  const first = w.call({ op: 'ready', targets: [] });
  FakeWorker.all[0].onerror!();
  await expect(first).rejects.toBeInstanceOf(WorkerMissing);
  const second = w.call({ op: 'ready', targets: [] });
  FakeWorker.all[1].onmessage!({ data: { n: 2 } });
  await second;
  const third = w.call({ op: 'ready', targets: [] });
  FakeWorker.all[1].onerror!();
  await expect(third).rejects.not.toBeInstanceOf(WorkerMissing);
});

it('passes progress on, and tells the worker when the answer is no longer needed', () => {
  const w = new PuzzleWorker();
  const left = new AbortController();
  const onProgress = vi.fn();
  const settled = vi.fn();
  w.call({ op: 'find', id: 'x' }, { signal: left.signal, onProgress }).then(settled, settled);
  const [a] = FakeWorker.all;
  a.onmessage!({ data: { n: 1, progress: [3, 10] } });
  expect(onProgress).toHaveBeenCalledWith(3, 10);
  left.abort();
  expect(a.sent.at(-1)).toEqual({ op: 'cancel', n: 1 });
  a.onmessage!({ data: { n: 1 } }); // the answer that was already on its way
  expect(settled).not.toHaveBeenCalled();
});
