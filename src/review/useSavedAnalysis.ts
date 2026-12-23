import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useEffectEvent, useRef } from 'react';
import { db, type StoredAnalysis } from '../db/schema';
import type { SavedAnalysis } from './analysis';
import { adoptOldKept, meet, writeBoard } from './savedAnalyses';

/**
 * Keeps the analysis on the board and its stored copy the same: changes here are written at once, changes from another
 * tab or device are taken over (`onTaken`; `loses`: the board had moves they don't have). Returns the stored copy.
 */
export function useSavedAnalysis(
  state: SavedAnalysis,
  setState: (next: SavedAnalysis) => void,
  onTaken: (loses: boolean) => void,
): StoredAnalysis | undefined {
  useEffect(() => void adoptOldKept(), []);

  const { saved } = state;
  const last = useRef(state);
  /** this board's own writes: how many are under way, and the stamp of the last one */
  const writing = useRef(0);
  const written = useRef<string>(undefined);
  useEffect(() => {
    const before = last.current;
    last.current = state;
    if (!state.saved) return;
    if (before.saved !== state.saved) {
      written.current = undefined;
      return;
    }
    if (before.tree === state.tree && before.shapes === state.shapes) return;
    writing.current++;
    writeBoard(state)
      .then((at) => {
        if (at) written.current = at;
      })
      // storage full or blocked: the board itself still has it
      .catch(() => undefined)
      .finally(() => writing.current--);
  }, [state]);

  const read = useLiveQuery(
    async () => (saved ? { id: saved, row: await db.analyses.get(saved) } : undefined),
    [saved],
  );
  const arrived = useEffectEvent((id: string, row: StoredAnalysis | undefined) => {
    if (id !== state.saved || writing.current) return;
    const m = meet(state, row, written.current);
    if (m.do === 'detach') setState({ ...state, saved: undefined });
    if (m.do === 'take') {
      onTaken(m.loses);
      setState(m.state);
    }
  });
  useEffect(() => {
    if (read) arrived(read.id, read.row);
  }, [read]);
  return read && read.id === saved ? read.row : undefined;
}
