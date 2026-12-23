// The games deleted last, held in memory for a few seconds so that they can be put back (ui/UndoRemoved.tsx, mounted in
// App: the bar stays while the page changes).
import { useSyncExternalStore } from 'react';
import { removeGames, restoreGames, type RemovedGames } from '../db/gameFacts';
import { db } from '../db/schema';
import { importError } from '../import/importError';
import { bulkReview } from '../review/bulkReview';
import { announce } from './announce';
import { games_ } from './format';

interface Removed extends RemovedGames {
  /** set when a whole import was undone */
  importId?: number;
  /** Undo was pressed and they are being put back: the bar stays until they are, so nobody closes the tab too early */
  restoring?: boolean;
}
let last: Removed | undefined;
const subs = new Set<() => void>();
const set = (next: Removed | undefined) => {
  last = next;
  subs.forEach((f) => f());
};

/** Deletes games with their reviews and notes, and offers to undo it unless there are too many (`canUndo`). */
export async function deleteForUser(ids: string[], importId?: number): Promise<void> {
  const removed = await removeGames(db, ids);
  if (importId !== undefined) await db.imports.update(importId, { undone: new Date().toISOString() });
  void bulkReview().drop(new Set(ids));
  set(removed && { ...removed, importId });
  announce(`Deleted ${games_(ids.length)}.`);
}

export const forgetRemoved = () => {
  if (!last?.restoring) set(undefined);
};

/** Puts the games back. Returns what went wrong, if anything; the games can then be tried again. */
export async function undoRemoved(): Promise<string | undefined> {
  const r = last;
  if (!r || r.restoring) return undefined;
  const restoring = { ...r, restoring: true };
  set(restoring);
  // other games can be deleted meanwhile: those keep their own Undo
  const done = (next?: Removed) => {
    if (last === restoring) set(next);
  };
  try {
    await restoreGames(db, r);
    if (r.importId !== undefined) await db.imports.update(r.importId, { undone: undefined });
    done();
    announce(`${games_(r.games.length)} restored.`);
    return undefined;
  } catch (e) {
    done(r);
    return importError(e);
  }
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
export const lastRemoved = () => last;
export const useRemoved = () => useSyncExternalStore(subscribe, lastRemoved);
