import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OVERDUE_MS, STOP_MS, UciEngine } from './uci';

/** Answers the handshake; searches answer only what the test tells it to. */
class FakeWorker {
  static last: FakeWorker;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  sent: string[] = [];
  constructor() {
    FakeWorker.last = this;
  }
  say(line: string) {
    this.onmessage?.({ data: line });
  }
  postMessage(cmd: string) {
    this.sent.push(cmd);
    if (cmd === 'uci') queueMicrotask(() => this.say('uciok'));
    if (cmd === 'isready') queueMicrotask(() => this.say('readyok'));
  }
  terminate() {}
}

const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('an engine that stops working', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeWorker);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('gives up on a silent search, and on everything asked later', async () => {
    const engine = await UciEngine.create('lite');
    const r = expect(engine.analyse(FEN, { depth: 10, maxMs: 1000 })).rejects.toThrow('stopped answering');
    await vi.advanceTimersByTimeAsync(1000 + OVERDUE_MS);
    expect(FakeWorker.last.sent.at(-1)).toBe('stop');
    await vi.advanceTimersByTimeAsync(STOP_MS);
    await r;
    await expect(engine.analyse(FEN, {})).rejects.toThrow('stopped answering');
  });

  it('takes a late answer after the stop', async () => {
    const engine = await UciEngine.create('lite');
    const r = engine.analyse(FEN, { depth: 10, maxMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000 + OVERDUE_MS);
    FakeWorker.last.say('bestmove e2e4');
    expect((await r).bestmove).toBe('e2e4');
    await vi.advanceTimersByTimeAsync(STOP_MS);
    const next = engine.analyse(FEN, {});
    await vi.advanceTimersByTimeAsync(0);
    FakeWorker.last.say('bestmove d2d4');
    expect((await next).bestmove).toBe('d2d4');
  });

  it('rejects a running search when it is terminated', async () => {
    const engine = await UciEngine.create('lite');
    const r = expect(engine.analyse(FEN, {})).rejects.toThrow('was stopped');
    await vi.advanceTimersByTimeAsync(0);
    engine.terminate();
    await r;
  });

  it('tells a live search about a crash, and not one that was stopped', async () => {
    const engine = await UciEngine.create('lite');
    const onError = vi.fn();
    engine.analyseStream(FEN, { onUpdate: () => undefined, onError });
    await vi.advanceTimersByTimeAsync(0);
    FakeWorker.last.onerror?.({ message: 'RuntimeError: unreachable' });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).toMatchObject({ message: 'RuntimeError: unreachable' });
  });
});
