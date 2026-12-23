import Dexie from 'dexie';
import { describe, expect, it, vi } from 'vitest';
import { factsStore } from './factsStore';

const settle = () => new Promise((r) => setTimeout(r));

describe('facts store', () => {
  it('says when the first read failed, and reads again on retry or for the next page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const read = vi.fn<() => Promise<number>>().mockRejectedValueOnce(new Error('blocked')).mockResolvedValue(7);
    const store = factsStore({ read, watches: () => false, every: 1 });
    const told = vi.fn();
    const off = store.subscribe(told);
    await settle();
    expect([store.get(), store.failed(), told.mock.calls.length]).toEqual([undefined, true, 1]);
    store.retry();
    expect(store.failed()).toBe(false);
    await settle();
    expect([store.get(), store.failed()]).toEqual([7, false]);
    off();

    const other = factsStore({
      read: vi.fn<() => Promise<number>>().mockRejectedValueOnce(new Error('blocked')).mockResolvedValue(8),
      watches: () => false,
      every: 1,
    });
    other.subscribe(told)();
    await settle();
    other.subscribe(told);
    await settle();
    expect(other.get()).toBe(8);
    vi.restoreAllMocks();
  });

  it('reads again soon after a read during which the computer slept', async () => {
    const now = vi
      .spyOn(performance, 'now')
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(8 * 3_600_000);
    const read = vi.fn(() => Promise.resolve(1));
    const store = factsStore({ read, watches: () => true, every: 1 });
    const off = store.subscribe(() => undefined);
    await settle();
    now.mockRestore();
    vi.useFakeTimers();
    Dexie.on.storagemutated.fire({ part: {} } as never);
    await vi.advanceTimersByTimeAsync(15_000);
    vi.useRealTimers();
    expect(read).toHaveBeenCalledTimes(2);
    off();
  });
});
