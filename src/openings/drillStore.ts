import { db, type ChessDB, type OpeningDrill } from '../db/schema';
import { resetDrill } from './drill';
import { oldDrillId } from './drillCard';

/** Changes to the practised lines from the My lines list. Each gives back what undoes it. */

/** Starts a line over: due now, without its streak or the wait it had earned. */
export async function resetLine(d: OpeningDrill, store: ChessDB = db): Promise<() => Promise<unknown>> {
  await store.openingDrills.put(resetDrill(d, new Date()));
  // stamped again: the reset may have been sent already, and the later change wins on the other devices
  return () => store.openingDrills.put({ ...d, updatedAt: new Date().toISOString() });
}

/**
 * Forgets a line, on the other devices too: the account sync deletes what `syncMeta` knows and is gone here. Apps from
 * before 3.0.0 left a copy under another key in the cloud, which would bring the line back on a new device, so that one
 * is marked as known as well (the server ignores a key it doesn't have).
 */
export async function removeLine(d: OpeningDrill, store: ChessDB = db): Promise<() => Promise<unknown>> {
  const old = `openingDrill:${oldDrillId(d)}`;
  const tables = [store.openingDrills, store.syncMeta];
  await store.transaction('rw', tables, async () => {
    await store.openingDrills.delete(d.id);
    if (await store.syncMeta.get(`openingDrill:${d.id}`)) await store.syncMeta.put({ id: old, stamp: 'removed' });
  });
  return () =>
    store.transaction('rw', tables, async () => {
      await store.syncMeta.delete(old);
      await store.openingDrills.put({ ...d, updatedAt: new Date().toISOString() });
    });
}
