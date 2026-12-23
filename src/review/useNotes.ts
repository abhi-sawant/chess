import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { db, type Shape } from '../db/schema';
import { NotesSaver, type NoteChange, type Notes } from './annotations';
import { sameGame, type MoveTree } from './tree';

function write(gameId: string, change: NoteChange) {
  if (change.type === 'put')
    // not for a game that was deleted meanwhile
    void db.transaction('rw', db.games, db.annotations, async () => {
      if (await db.games.where('id').equals(gameId).count()) await db.annotations.put(change.row);
    });
  else void db.annotations.delete(gameId);
}

/**
 * The same write while the page is being closed. The browser drops a transaction that is still open when the page goes,
 * and Dexie leaves its own open until a later tick, so this one is made and committed on the spot. Dexie (and so the
 * account sync) doesn't see it: when the page turns out to stay, the row is written once more the normal way.
 */
function writeNow(gameId: string, change: NoteChange) {
  try {
    const tx = db.backendDB().transaction('annotations', 'readwrite');
    const store = tx.objectStore('annotations');
    if (change.type === 'put') store.put(change.row);
    else store.delete(gameId);
    tx.commit();
    const again = async () => {
      const stored = await db.annotations.get(gameId);
      if (stored?.updatedAt === (change.type === 'put' ? change.row.updatedAt : undefined)) write(gameId, change);
    };
    setTimeout(() => void again());
  } catch {
    write(gameId, change);
  }
}

/**
 * The saved variations, comments and drawings of one game, loaded once and saved after each real edit (`NotesSaver`).
 * `fromPgn` are the notes the game's PGN came with: they are shown while nothing is saved, and saved with the first edit.
 * Use it in a component keyed by the game. `tree` is null until they are loaded. `onReplace` runs when newer notes from
 * another device take the place of the ones shown.
 */
export function useNotes(
  gameId: string,
  baseTree: MoveTree | null,
  fromPgn: Notes | null,
  onReplace: (next: MoveTree, prev: MoveTree) => void,
) {
  const row = useLiveQuery(async () => (await db.annotations.get(gameId)) ?? null, [gameId]);
  const [notes, setNotes] = useState<Notes | null>(null);
  const saver = useRef<NotesSaver | null>(null);
  const urgent = useRef(false);
  const closing = useRef(false);
  const replaced = useEffectEvent(onReplace);

  useEffect(() => {
    if (!baseTree || row === undefined) return;
    const stored = row && sameGame(row.tree, baseTree) ? row : null;
    if (!saver.current) {
      const loaded = stored
        ? { tree: stored.tree, shapes: stored.shapes ?? {} }
        : (fromPgn ?? { tree: baseTree, shapes: {} });
      saver.current = new NotesSaver(
        gameId,
        loaded,
        stored?.updatedAt ?? '',
        (c) => (closing.current ? writeNow : write)(gameId, c),
        !!fromPgn,
      );
      setNotes(loaded);
      return;
    }
    const shown = saver.current.current.tree;
    const newer = stored && saver.current.adopt(stored);
    if (newer) {
      setNotes(newer);
      replaced(newer.tree, shown);
    }
  }, [gameId, baseTree, fromPgn, row]);

  useEffect(() => {
    if (!notes || !saver.current) return;
    saver.current.update(notes);
    if (urgent.current) saver.current.flush();
    urgent.current = false;
  }, [notes]);

  // leaving the page, or the browser putting it away, must not drop the last edit
  useEffect(() => {
    const flush = () => saver.current?.flush();
    const onLeave = () => {
      closing.current = true;
      flush();
      // the page can come back from the back/forward cache
      closing.current = false;
    };
    // on a phone being hidden can be the last thing a page hears (iOS may never fire the two events above)
    const onHide = () => {
      if (document.visibilityState === 'hidden') onLeave();
    };
    // beforeunload too: by pagehide Dexie's own listener may have closed the database
    window.addEventListener('beforeunload', onLeave);
    window.addEventListener('pagehide', onLeave);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('beforeunload', onLeave);
      window.removeEventListener('pagehide', onLeave);
      document.removeEventListener('visibilitychange', onHide);
      flush();
    };
  }, []);

  /** `now` saves at once instead of waiting for more edits (a written comment) */
  const setTree = useCallback((tree: MoveTree, now = false) => {
    urgent.current ||= now;
    setNotes((n) => n && { ...n, tree });
  }, []);
  const setShapes = useCallback((change: (all: Record<string, Shape[]>) => Record<string, Shape[]>) => {
    setNotes((n) => n && { ...n, shapes: change(n.shapes) });
  }, []);

  return { tree: notes?.tree ?? null, shapes: notes?.shapes ?? NONE, setTree, setShapes };
}

const NONE: Record<string, Shape[]> = {};
