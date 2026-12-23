import { useState } from 'react';
import { asksForStorage, requestPersistentStorage, usePwa } from '../pwa/pwa';
import { useAccount } from '../sync/account';
import { dismissBackupReminder, downloadBackup, needsBackup, useBackupState } from './backupReminder';
import Icon from './Icon';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

/** Asks the browser to protect this site's data; nothing when it already does or can't. */
function KeepDataButton() {
  const { persisted } = usePwa();
  const [denied, setDenied] = useState(false);
  if (persisted !== false) return null;
  if (denied) return <span className="text-sm text-muted-foreground">The browser declined to protect the data.</span>;
  return (
    <Button
      variant="outline"
      className="h-auto min-h-9 max-w-full whitespace-normal"
      onClick={() => void requestPersistentStorage().then((ok) => setDenied(!ok))}
    >
      Keep data on this device
    </Button>
  );
}

/** After an import, for browsers that ask the user before protecting data (the others are asked silently). */
export function KeepDataNote() {
  const { persisted } = usePwa();
  if (persisted !== false || !asksForStorage()) return null;
  return (
    <div className="mb-2.5 flex flex-wrap items-center gap-2.5">
      <p className="text-sm text-muted-foreground">
        The browser may clear these games when the device runs low on space.
      </p>
      <KeepDataButton />
    </div>
  );
}

/** Overview: a reminder that the only copy of the games is in this browser. Dismissible; see `needsBackup`. */
export default function BackupCard({ games }: { games: number }) {
  const account = useAccount();
  const state = useBackupState();
  const [now] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!needsBackup(state, { games, signedIn: !!account, now })) return null;

  async function save() {
    setBusy(true);
    setError('');
    try {
      await downloadBackup();
    } catch (e) {
      setError(`Export failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card role="region" aria-label="Backup reminder" className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className="min-w-0 flex-[1_1_18rem]">
        <h2 className="m-0">Back up your games</h2>
        <p className="text-sm text-muted-foreground">
          {state.exportedAt
            ? `Your last backup is from ${new Date(state.exportedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })} and misses your newer games.`
            : 'Your games are only in this browser. Clearing site data or losing this device loses them.'}
        </p>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <Button onClick={() => void save()} disabled={busy}>
          <Icon name="database" />
          {busy ? 'Preparing…' : 'Export backup'}
        </Button>
        <KeepDataButton />
        <Button variant="ghost" onClick={dismissBackupReminder}>
          Not now
        </Button>
      </div>
    </Card>
  );
}
