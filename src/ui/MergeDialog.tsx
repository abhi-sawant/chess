import { useState } from 'react';
import { answerMerge, type PendingMerge } from '../sync/scheduler';
import { describeKinds } from './syncText';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

/** Asks before signing in combines two libraries. Nothing is synced until the answer; closing it is a no. */
export default function MergeDialog({ merge }: { merge: PendingMerge }) {
  const [busy, setBusy] = useState(false);
  const answer = (combine: boolean) => {
    setBusy(true);
    void answerMerge(combine);
  };
  const rows = [
    ['In this browser', describeKinds(merge.local) || 'Only usernames or a puzzle rating'],
    [
      `In the account ${merge.account.email}`,
      merge.remote ? describeKinds(merge.remote) || 'Nothing yet' : 'Could not be checked',
    ],
  ];
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && answer(false)}>
      <DialogContent showCloseButton={false}>
        <DialogTitle>Combine this browser’s data with the account?</DialogTitle>
        <DialogDescription>
          {merge.reason === 'other'
            ? 'The data in this browser was last synced with a different account.'
            : 'Both this browser and the account already have data.'}
        </DialogDescription>
        <dl className="m-0 grid gap-2 text-sm">
          {rows.map(([where, what]) => (
            <div key={where}>
              <dt className="break-words text-muted-foreground">{where}</dt>
              <dd className="m-0 font-medium tabular-nums">{what}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-muted-foreground">
          If you combine them, everything here, usernames included, is added to the account and to every device signed
          in to it, and the other way round. This can’t be undone. If the data here belongs to someone else, cancel.
        </p>
        <div className="mt-1 flex flex-wrap items-center justify-end gap-2.5">
          <Button variant="outline" onClick={() => answer(false)} disabled={busy}>
            Cancel sign-in
          </Button>
          <Button onClick={() => answer(true)} disabled={busy}>
            Combine
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
