import { useEffect, useState } from 'react';
import { db } from '../db/schema';
import { cloud } from '../sync/api';
import { kindsOff } from '../sync/choices';
import { loadDeleted, restoreDeleted, type DeletedGroup } from '../sync/deleted';
import { getSyncStatus, syncNow } from '../sync/scheduler';
import { describeKinds } from './syncText';
import { Button } from '@/components/ui/button';
import { DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });

/** Deleted reviews and annotations that the account still has, by the day they were deleted. Goes in a `Dialog`. */
export default function DeletedDialog({ token, onClose }: { token: string; onClose: () => void }) {
  const [found, setFound] = useState<Awaited<ReturnType<typeof loadDeleted>> | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    let live = true;
    loadDeleted(cloud, token, db, kindsOff()).then(
      (r) => live && setFound(r),
      (e: Error) => live && setErr(e.message),
    );
    return () => {
      live = false;
    };
  }, [token]);

  async function restore(g: DeletedGroup) {
    setBusy(g.day);
    setErr('');
    setMsg('');
    try {
      const n = await restoreDeleted(cloud, token, g.items);
      await syncNow();
      const s = getSyncStatus();
      if (s.state === 'off') return; // the sign-in was gone: the card says so
      setMsg(
        s.state === 'idle'
          ? n === g.items.length
            ? `Restored ${describeKinds(g.kinds)}.`
            : `Restored ${n.toLocaleString()} of ${g.items.length.toLocaleString()}. The others were changed or cleared meanwhile.`
          : 'Restored in your account. They arrive here with the next sync.',
      );
      setFound(await loadDeleted(cloud, token, db, kindsOff()));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  return (
    <DialogContent>
      <DialogTitle className="pr-10 leading-tight">Deleted reviews and annotations</DialogTitle>
      <DialogDescription>
        Your account keeps them for 30 days, or until it needs the space. Restoring brings them back on every signed-in
        device.
      </DialogDescription>
      {!found && !err && <p className="text-sm text-muted-foreground">Loading…</p>}
      {!!found?.groups.length && (
        <ul className="m-0 max-h-[45dvh] list-none overflow-y-auto p-0 text-sm">
          {found.groups.map((g) => (
            <li key={g.day} className="flex min-h-12 items-center justify-between gap-3 border-t py-2 first:border-t-0">
              <span>
                <b className="font-medium">{describeKinds(g.kinds)}</b>
                <span className="block text-xs text-muted-foreground">Deleted {day(g.at)}</span>
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={!!busy}
                aria-label={`Restore ${describeKinds(g.kinds)}, deleted ${day(g.at)}`}
                onClick={() => void restore(g)}
              >
                {busy === g.day ? 'Restoring…' : 'Restore'}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {found && !found.groups.length && !msg && <p className="text-sm">Nothing to restore in this browser.</p>}
      {!!found?.elsewhere && (
        <p className="text-sm text-muted-foreground">
          {found.elsewhere.toLocaleString()} more {found.elsewhere === 1 ? 'belongs to a game' : 'belong to games'} that{' '}
          {found.elsewhere === 1 ? 'is' : 'are'} not in this browser. Import {found.elsewhere === 1 ? 'it' : 'them'}{' '}
          again first to restore {found.elsewhere === 1 ? 'it' : 'them'}.
        </p>
      )}
      <p className="text-sm text-muted-foreground empty:hidden" role="status">
        {msg}
      </p>
      {err && (
        <p role="alert" className="text-sm text-destructive">
          {err}
        </p>
      )}
      <div className="mt-1 flex justify-end">
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>
    </DialogContent>
  );
}
