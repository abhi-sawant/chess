import { useState } from 'react';
import UndoBar from '../review/ui/UndoBar';
import { games_ } from './format';
import { forgetRemoved, undoRemoved, useRemoved } from './removedGames';

/** "Deleted 3 games · Undo", for a few seconds after a delete, on whichever page the user is by then. */
export default function UndoRemoved() {
  const removed = useRemoved();
  const [tries, setTries] = useState(0);
  const [error, setError] = useState('');
  if (!removed) return null;
  const undo = async () => {
    setError((await undoRemoved()) ?? '');
    setTries((n) => n + 1);
  };
  return (
    <UndoBar
      // a new delete, or a failed undo, gets the full time again
      key={`${removed.games[0]?.id}|${removed.games.length}|${tries}`}
      label={
        removed.restoring
          ? `Restoring ${games_(removed.games.length)}…`
          : error || `Deleted ${games_(removed.games.length)}`
      }
      busy={removed.restoring}
      // above the bar of a new selection on the Games page
      className="[body:has(.bulkbar)_&]:bottom-20"
      onUndo={() => void undo()}
      onDone={() => {
        setError('');
        forgetRemoved();
      }}
    />
  );
}
