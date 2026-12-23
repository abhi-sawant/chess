import Dexie from 'dexie';

/**
 * A table read whole and shared by every page that shows it. A store rather than a live query: an import, a sync or a
 * bulk review writes thousands of times, and a live query would read and clone all the rows again after each write. Here
 * the reload is coalesced to at most one per `every` ms, and only while a page is using it. The value is undefined only
 * on the very first load: later mounts start from the last result.
 */
export interface FactsStore<T> {
  subscribe: (fn: () => void) => () => void;
  get: () => T | undefined;
  /** The last read failed and there is nothing to show; `retry` reads again. */
  failed: () => boolean;
  retry: () => void;
}

export function factsStore<T>(opts: {
  read: () => Promise<T>;
  /** whether a write to these parts of the database (`storagemutated` keys) makes the value old */
  watches: (part: string) => boolean;
  every: number;
}): FactsStore<T> {
  let value: T | undefined;
  let failed = false;
  let loading = false;
  let again = false;
  let stale = true;
  let started = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const subs = new Set<() => void>();
  const tell = () => {
    for (const s of [...subs]) s();
  };

  async function load() {
    if (loading) {
      again = true;
      return;
    }
    loading = true;
    failed = false;
    try {
      do {
        again = false;
        stale = false;
        value = await opts.read();
        tell();
      } while (again);
    } catch (e) {
      // still old, so the next page that needs it reads it again
      stale = true;
      failed = value === undefined;
      console.error('Reading the statistics failed', e);
    } finally {
      loading = false;
    }
    if (failed) tell();
  }

  function schedule() {
    stale = true;
    if (timer || !subs.size) return;
    timer = setTimeout(() => {
      timer = null;
      void load();
    }, opts.every);
  }

  return {
    subscribe(fn) {
      if (!started) {
        started = true;
        Dexie.on('storagemutated', (parts) => {
          if (Object.keys(parts).some(opts.watches)) schedule();
        });
      }
      subs.add(fn);
      if (stale && !loading) void load();
      return () => {
        subs.delete(fn);
      };
    },
    get: () => value,
    failed: () => failed,
    retry() {
      void load();
      tell();
    },
  };
}
