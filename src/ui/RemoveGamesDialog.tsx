import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { canUndo, countRemoved } from '../db/gameFacts';
import { db } from '../db/schema';
import { useAccount } from '../sync/account';
import { count_, games_ } from './format';
import { deleteForUser } from './removedGames';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

/** Asks before deleting these games, saying what goes with them. `importId`: they are what this import added. */
export default function RemoveGamesDialog({
  ids,
  importId,
  onClose,
  onDeleted,
}: {
  ids: string[];
  importId?: number;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const account = useAccount();
  const n = useLiveQuery(() => countRemoved(db, ids), [ids]);
  // signed out, but these games are in an account this browser was signed in to: that sync goes on where it stopped
  const later = useLiveQuery(
    async () =>
      !account &&
      (await db.syncMeta
        .where('id')
        .anyOf(ids.map((id) => `game:${id}`))
        .count()) > 0,
    [ids, account],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const one = ids.length === 1;
  const its = one ? 'its' : 'their';

  async function go() {
    setBusy(true);
    try {
      await deleteForUser(ids, importId);
      onDeleted?.();
      onClose();
    } catch (e) {
      setBusy(false);
      setError(`Nothing was deleted: ${(e as Error).message}`);
    }
  }
  const also = n && [
    n.reviews && (one ? 'its review' : `${its} ${count_(n.reviews, 'review')}`),
    n.annotations && (one ? 'your notes on it' : `your notes on ${games_(n.annotations)}`),
    n.reviews && `puzzles made from ${one ? 'it' : 'them'}`,
  ];
  const parts = (also ?? []).filter((x) => !!x) as string[];
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent showCloseButton={false}>
        <DialogTitle>
          {importId === undefined ? `Delete ${one ? 'this game' : games_(ids.length)}?` : 'Undo this import?'}
        </DialogTitle>
        <DialogDescription>
          {importId !== undefined && `Deletes the ${games_(ids.length)} it added. `}
          {list && `This also deletes ${list}. `}
          {account
            ? `${one ? 'It is' : 'They are'} deleted from your account and your other signed-in devices too.`
            : later &&
              `${one ? 'It is' : 'They are'} deleted from your account and other devices too when you sign in here again.`}
        </DialogDescription>
        <p className="text-sm text-muted-foreground">
          The next Chess.com or Lichess sync leaves {one ? 'it' : 'them'} out. To get {one ? 'it' : 'them'} back later,
          import the file again or use “re-download all”.
        </p>
        {n && !canUndo(n) && (
          <p className="text-sm">This is too much to undo. Export a backup first if you want to keep them.</p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="mt-1 flex flex-wrap justify-end gap-2.5">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" disabled={busy || !n} onClick={() => void go()}>
            {busy ? 'Deleting…' : `Delete ${games_(ids.length)}`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
