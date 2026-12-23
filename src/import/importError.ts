import Dexie from 'dexie';
import { isStorageFull } from '../db/storageFull';

/** What to tell the user about an error that ended an import. */
export function importError(e: unknown): string {
  if (isStorageFull(e))
    return "This browser's storage is full. The games added so far are kept; free some space, then import again.";
  if (e instanceof Dexie.DexieError)
    return 'The browser could not store the games. The ones added so far are kept; reload the page and import again.';
  return (e as Error).message || 'The import stopped with an error.';
}

class BusyError extends Error {}

/** Nothing to do about it but to try again later: no connection, or another tab is importing. */
export const isPassing = (e: unknown) =>
  e instanceof BusyError || (e instanceof Error && 'kind' in e && e.kind === 'network');

const LOCK = 'chess-stats:import';

/** Runs one import at a time over all tabs: the page itself starts only one (runner.ts). */
export async function onlyOne<T>(run: () => Promise<T>, waitMs = 3000): Promise<T> {
  const locks = globalThis.navigator?.locks as LockManager | undefined;
  if (!locks) return run();
  // a short wait: an import that was just cancelled may still hold it
  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), waitMs);
  let started = false;
  try {
    return await locks.request(LOCK, { signal: giveUp.signal }, () => {
      started = true;
      clearTimeout(timer);
      return run();
    });
  } catch (e) {
    if (started) throw e;
    throw new BusyError('Another tab is importing games. Wait until it has finished.', { cause: e });
  } finally {
    clearTimeout(timer);
  }
}
