/** Keeps the screen on while something long runs, so a phone doesn't go to sleep and freeze the tab. */

interface Lock {
  release(): Promise<void>;
  addEventListener(type: 'release', fn: () => void): void;
}

export interface WakeLockDeps {
  request(): Promise<Lock>;
  visible(): boolean;
  onVisibilityChange(fn: () => void): void;
}

/** Firefox before 126 and Safari before 16.4 don't have it. */
export const canKeepScreenOn = () => typeof navigator !== 'undefined' && 'wakeLock' in navigator;

/**
 * Returns a switch. The browser drops the lock whenever the tab is hidden, so it is asked for again when the tab
 * comes back. A refusal (battery saver) is ignored: the review itself doesn't depend on it.
 */
export function createWakeLock(deps: WakeLockDeps): (on: boolean) => void {
  let wanted = false;
  let lock: Lock | null = null;
  let busy = false;

  async function update() {
    if (busy) return;
    const want = wanted;
    busy = true;
    try {
      if (want && !lock && deps.visible()) {
        const l = await deps.request();
        lock = l;
        l.addEventListener('release', () => {
          if (lock === l) lock = null;
        });
      } else if (!want && lock) {
        const l = lock;
        lock = null;
        await l.release();
      }
    } catch {
      // not allowed right now
    } finally {
      busy = false;
    }
    // switched while the browser was answering
    if (want !== wanted) void update();
  }

  deps.onVisibilityChange(() => void update());
  return (on) => {
    if (on === wanted) return;
    wanted = on;
    void update();
  };
}

export function screenWakeLock(): (on: boolean) => void {
  if (!canKeepScreenOn()) return () => undefined;
  return createWakeLock({
    request: () => navigator.wakeLock.request('screen'),
    visible: () => document.visibilityState === 'visible',
    onVisibilityChange: (fn) => document.addEventListener('visibilitychange', fn),
  });
}
