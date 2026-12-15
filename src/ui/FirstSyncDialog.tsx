import { Tile } from '@/components/ui/tile';
import { useEffect, useState } from 'react';
import { useAccount } from '../sync/account';
import type { SyncKind } from '../sync/api';
import { downloadChars, downloadFraction, formatDuration, formatSize, itemCount, remainingSeconds } from '../sync/eta';
import { showFirstSync, syncNow, useSyncStatus } from '../sync/scheduler';
import Icon, { type IconName } from './Icon';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

const KINDS: { kind: SyncKind; icon: IconName; one: string; many: string }[] = [
  { kind: 'game', icon: 'games', one: 'game', many: 'games' },
  { kind: 'review', icon: 'review', one: 'review', many: 'reviews' },
  { kind: 'annotation', icon: 'file', one: 'annotated game', many: 'annotated games' },
  { kind: 'puzzleAttempt', icon: 'puzzle', one: 'puzzle result', many: 'puzzle results' },
];

/**
 * Shown when signing in on a browser that has never synced this account and the cloud copy is large
 * (scheduler.ts FIRST_SYNC_MIN_ITEMS): what is coming, how big it is and how long it should take. Hiding it
 * only hides it: the download continues and the top-bar indicator reopens it.
 */
export default function FirstSyncDialog() {
  const account = useAccount();
  const s = useSyncStatus();
  const fs = s.firstSync;
  const open = !!(account && fs?.open);
  const running = !!fs && !fs.finishedAt;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!open || !running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [open, running]);

  if (!open || !fs) return null;

  const u = fs.usage;
  const items = itemCount(u);
  const failed = s.state === 'error' && running;
  const p = s.progress;
  const pushing = p?.phase === 'push';
  const pct = fs.finishedAt ? 100 : Math.min(99, Math.round(downloadFraction(u, p) * 100));
  const elapsed = (fs.finishedAt ?? now) - fs.startedAt;
  const left = remainingSeconds(u, p, elapsed, fs.mbps);

  const status = fs.finishedAt
    ? `${items.toLocaleString()} items arrived in ${formatDuration(elapsed / 1000).replace('about ', '')}.`
    : failed
      ? `The download stopped: ${s.error}`
      : pushing
        ? `Adding what was already in this browser${p.total ? ` · ${p.done.toLocaleString()} of ${p.total.toLocaleString()}` : ''}…`
        : p
          ? `Downloading · ${Math.min(p.done, items).toLocaleString()} of ${items.toLocaleString()} items`
          : 'Connecting…';

  return (
    <Dialog open onOpenChange={(o) => !o && showFirstSync(false)}>
      <DialogContent showCloseButton={false} className="fsync gap-4.5 sm:max-w-120" aria-describedby="fsync-desc">
        <div className="fsync-head">
          <Tile size="xl" tone={fs.finishedAt ? 'solid' : 'soft'}>
            <Icon name={fs.finishedAt ? 'check' : 'cloud'} />
          </Tile>
          <div>
            <DialogTitle className="m-0 mb-1.5 text-base font-semibold tracking-tight">
              {fs.finishedAt ? 'Your data is on this browser' : 'Bringing your data to this browser'}
            </DialogTitle>
            <DialogDescription id="fsync-desc" asChild>
              <small>{account.email}</small>
            </DialogDescription>
          </div>
        </div>

        <ul className="fsync-kinds" aria-label="In your cloud copy">
          {KINDS.filter((k) => (u.kinds[k.kind] ?? 0) > 0).map((k) => {
            const n = u.kinds[k.kind]!;
            return (
              <li key={k.kind}>
                <Icon name={k.icon} />
                <b>{n.toLocaleString()}</b>
                <small>{n === 1 ? k.one : k.many}</small>
              </li>
            );
          })}
        </ul>

        <div className="fsync-size">
          <span>
            <small>Download</small>
            <b>{formatSize(downloadChars(u))}</b>
          </span>
          <span>
            <small>{fs.finishedAt ? 'Took' : 'Estimated time'}</small>
            <b>{fs.finishedAt ? formatDuration(elapsed / 1000).replace('about ', '') : formatDuration(fs.estimate)}</b>
          </span>
        </div>

        <div className="fsync-progress">
          <div
            className="fsync-bar"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Download progress"
          >
            <i style={{ width: `${pct}%` }} />
          </div>
          <div className="fsync-line">
            <span className={failed ? 'text-destructive' : undefined}>{status}</span>
            {running && !failed && !pushing && (
              <span className="text-muted-foreground">
                {pct}% · {left < 10 ? 'almost done' : `${formatDuration(left)} left`}
              </span>
            )}
          </div>
        </div>

        {!fs.finishedAt && (
          <p className="fsync-note text-muted-foreground">
            You can keep using the app while this runs. Games, stats and reviews fill in as they arrive. Keep this tab
            open until it finishes; if it closes, the download picks up where it stopped.
          </p>
        )}

        <div className="fsync-actions flex flex-wrap items-center gap-2.5">
          {failed && (
            <Button variant="outline" onClick={() => void syncNow()}>
              Try again
            </Button>
          )}
          <Button onClick={() => showFirstSync(false)} autoFocus>
            {fs.finishedAt ? 'Done' : 'Continue in background'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
