import { useState } from 'react';
import { describeCounts, describeRestore, restoreBackup, type BackupInfo } from '../backup';
import { useAccount } from '../sync/account';
import { loadUi, saveUi } from '../review/uiPrefs';
import { applyTheme } from '../theme';
import { PLATFORM_LABEL } from './reviewQueue';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';

/** Shows what a backup file holds before it is merged into this browser's data. `onDone` gets the result to show. */
export default function RestoreDialog({
  file,
  info,
  onClose,
  onDone,
}: {
  file: File;
  info: BackupInfo;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const account = useAccount();
  const [done, setDone] = useState<number | null>(null); // records handled; null before the start
  const busy = done !== null;
  const counts = describeCounts(info.counts);
  const total = Object.values(info.counts).reduce((a, n) => a + n, 0);

  async function restore() {
    setDone(0);
    try {
      const result = await restoreBackup(file, setDone);
      if (result.prefs) {
        // tell what is on screen now
        saveUi(loadUi());
        applyTheme();
      }
      onDone(describeRestore(result));
    } catch (e) {
      onDone(`Restore failed: ${(e as Error).message}`);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent showCloseButton={false}>
        <DialogTitle>Restore this backup?</DialogTitle>
        <DialogDescription className="break-words">
          {info.exportedAt
            ? `Made on ${new Date(info.exportedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`
            : file.name}
        </DialogDescription>
        {counts.length ? (
          <ul className="m-0 grid list-disc gap-1 pl-5 text-sm tabular-nums">
            {counts.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        ) : (
          <p className="text-sm">This backup has no games or puzzle results.</p>
        )}
        {info.usernames.length > 0 && (
          <p className="text-sm break-words">
            Usernames: {info.usernames.map((u) => `${u.name} (${PLATFORM_LABEL[u.platform]})`).join(', ')}
          </p>
        )}
        {info.missing > 0 && (
          <p className="text-sm text-destructive">
            This file is incomplete: {info.missing.toLocaleString()}{' '}
            {info.missing === 1 ? 'record is missing' : 'records are missing'}. The rest can still be restored.
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          Adds what is missing here and deletes nothing. When something is on both sides, the newer copy stays.
          {account && ' The result is synced to your account.'}
        </p>
        <div className="mt-1 flex flex-wrap items-center justify-end gap-2.5">
          {busy && (
            <span className="mr-auto text-sm text-muted-foreground tabular-nums" role="status">
              {done.toLocaleString()} of {total.toLocaleString()}
            </span>
          )}
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void restore()} disabled={busy}>
            {busy && <Spinner />}
            {busy ? 'Restoring…' : 'Restore'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
