import { describe, expect, it, vi } from 'vitest';
import { createEngineDownload } from './engineDownload';

function setup() {
  let finish!: () => void;
  let progress!: (loaded: number, total: number) => void;
  const download = vi.fn(
    (onProgress: (loaded: number, total: number) => void, signal: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        finish = resolve;
        progress = onProgress;
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      }),
  );
  const store = createEngineDownload({
    download,
    isCached: async () => false,
    remove: async () => undefined,
    size: 100,
  });
  return { store, download, finish: () => finish(), progress: (n: number) => progress(n, 100) };
}

describe('engine download', () => {
  it('runs once at a time and keeps its progress outside the page', async () => {
    const { store, download, finish, progress } = setup();
    const first = store.start();
    expect(await store.start()).toBe(false);
    expect(download).toHaveBeenCalledTimes(1);
    progress(40);
    expect(store.getState().progress).toEqual({ loaded: 40, total: 100 });
    finish();
    expect(await first).toBe(true);
    expect(store.getState()).toEqual({ cached: true, progress: null, error: '' });
  });

  it('stops at once when cancelled, without an error, and can start again', async () => {
    const { store, download, finish } = setup();
    const first = store.start();
    store.cancel();
    expect(store.getState().progress).toBeNull();
    const second = store.start();
    expect(await first).toBe(false);
    expect(store.getState().progress).not.toBeNull();
    expect(store.getState().error).toBe('');
    expect(download).toHaveBeenCalledTimes(2);
    finish();
    expect(await second).toBe(true);
  });

  it('says why it failed', async () => {
    const store = createEngineDownload({
      download: () => Promise.reject(new Error('HTTP 503')),
      isCached: async () => false,
      remove: async () => undefined,
      size: 1,
    });
    expect(await store.start()).toBe(false);
    expect(store.getState()).toMatchObject({ progress: null, error: 'HTTP 503' });
  });
});
