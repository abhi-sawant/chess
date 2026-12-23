import { db, type ChessDB, type StoredAnalysis } from '../db/schema';
import { openingAt } from '../openings/detectOpening';
import { addedSince, takeOldKept, type SavedAnalysis } from './analysis';
import { lineEnd, pathTo, ROOT } from './tree';

/**
 * The analyses kept from the analysis board, in `db.analyses`: the ones the user saved by name, and the last few the
 * app set aside because another one took their place on the board (`auto`). One that is on the board
 * (`SavedAnalysis.saved`) is written as it changes.
 */

/** set aside by the app: the oldest one goes when there are more */
export const MAX_AUTO = 5;

/** What makes two copies the same analysis; where the board stands in it doesn't count. */
export const contentOf = ({ tree, shapes, tags }: Pick<SavedAnalysis, 'tree' | 'shapes' | 'tags'>) =>
  JSON.stringify([tree, Object.entries(shapes).filter(([, s]) => s.length), tags ?? null]);

/** A name to start with: the players of a pasted game, else the opening. */
export function nameFor({ tree, tags }: Pick<SavedAnalysis, 'tree' | 'tags'>): string {
  const { White, Black } = tags ?? {};
  if (White && Black && White !== '?' && Black !== '?') return `${White} vs ${Black}`;
  for (const id of pathTo(tree, lineEnd(tree, ROOT)).reverse()) {
    const o = openingAt(tree.nodes[id].fen);
    if (o) return o.name;
  }
  return tree.nodes[ROOT].children.length ? 'Analysis' : 'Position';
}

/** Moves of the main line, as a player counts them. */
export const movesOf = ({ tree }: Pick<SavedAnalysis, 'tree'>) =>
  Math.ceil((pathTo(tree, lineEnd(tree, ROOT)).length - 1) / 2);

/** What goes on the board for a stored one. */
export const onBoard = (r: StoredAnalysis): SavedAnalysis => ({
  tree: r.tree,
  nodeId: r.tree.nodes[r.nodeId] ? r.nodeId : ROOT,
  shapes: r.shapes,
  tags: r.tags,
  saved: r.id,
});

const rowOf = (a: SavedAnalysis, name: string, now: string, auto?: true): StoredAnalysis => ({
  id: crypto.randomUUID(),
  name,
  ...(auto && { auto }),
  tree: a.tree,
  nodeId: a.nodeId,
  shapes: a.shapes,
  ...(a.tags && { tags: a.tags }),
  createdAt: now,
  updatedAt: now,
});

/** Saves the analysis under a name, as a new one or as the one it is already. Returns its id. */
export async function saveAs(a: SavedAnalysis, name: string, store: ChessDB = db): Promise<string> {
  const now = new Date().toISOString();
  return store.transaction('rw', store.analyses, async () => {
    const old = a.saved ? await store.analyses.get(a.saved) : undefined;
    if (!old) return store.analyses.add(rowOf(a, name, now));
    const { auto: _, ...row } = old;
    await store.analyses.put({ ...row, tree: a.tree, nodeId: a.nodeId, shapes: a.shapes, name, updatedAt: now });
    return old.id;
  });
}

/** Writes what changed on the board to its stored copy. Returns the new stamp; undefined when there was nothing to write. */
export function writeBoard(a: SavedAnalysis, store: ChessDB = db): Promise<string | undefined> {
  return store.transaction('rw', store.analyses, async () => {
    const old = a.saved ? await store.analyses.get(a.saved) : undefined;
    if (!old || contentOf(old) === contentOf(a)) return undefined;
    const updatedAt = new Date().toISOString();
    await store.analyses.put({ ...old, tree: a.tree, nodeId: a.nodeId, shapes: a.shapes, tags: a.tags, updatedAt });
    return updatedAt;
  });
}

/** Keeps the ones that aren't stored yet, before something else takes their place. Returns the new ids. */
export async function setAside(list: SavedAnalysis[], store: ChessDB = db): Promise<string[]> {
  const now = new Date().toISOString();
  const rows = list.filter((a) => !a.saved).map((a) => rowOf(a, nameFor(a), now, true));
  if (!rows.length) return [];
  await store.transaction('rw', store.analyses, async () => {
    const auto = (await store.analyses.orderBy('updatedAt').toArray()).filter((r) => r.auto);
    await store.analyses.bulkDelete(auto.slice(0, Math.max(0, auto.length + rows.length - MAX_AUTO)).map((r) => r.id));
    await store.analyses.bulkAdd(rows.slice(0, MAX_AUTO));
  });
  return rows.slice(0, MAX_AUTO).map((r) => r.id);
}

/** Deletes one; what comes back undoes it. */
export async function deleteAnalysis(r: StoredAnalysis, store: ChessDB = db): Promise<() => Promise<unknown>> {
  await store.analyses.delete(r.id);
  // stamped again: the deletion may have been synced, and the later change wins
  return () => store.analyses.put({ ...r, updatedAt: new Date().toISOString() });
}

/** What to do when the stored copy and the board differ after the stored one changed. */
export type Meeting =
  | { do: 'nothing' }
  /** it was deleted: the board keeps the moves, unsaved */
  | { do: 'detach' }
  /** another tab or device changed it. `loses`: the board has something the stored one doesn't */
  | { do: 'take'; state: SavedAnalysis; loses: boolean };

/** `written`: the stamp of this board's own last write, which is no news. */
export function meet(a: SavedAnalysis, row: StoredAnalysis | undefined, written: string | undefined): Meeting {
  if (!a.saved) return { do: 'nothing' };
  if (!row) return { do: 'detach' };
  if ((written && row.updatedAt <= written) || contentOf(row) === contentOf(a)) return { do: 'nothing' };
  const state = onBoard(row);
  return {
    do: 'take',
    state: a.tree.nodes[a.nodeId]?.fen === state.tree.nodes[a.nodeId]?.fen ? { ...state, nodeId: a.nodeId } : state,
    loses: addedSince(state, a),
  };
}

/** Earlier versions kept what links replaced in the browser's small storage: those become ordinary ones. */
export async function adoptOldKept(store: ChessDB = db): Promise<void> {
  const { list, putBack } = takeOldKept();
  if (!list.length) return;
  try {
    // the newest first there, the newest last here
    await setAside(list.reverse(), store);
  } catch {
    putBack();
  }
}
