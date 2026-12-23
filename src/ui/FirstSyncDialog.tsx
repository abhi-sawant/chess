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
  { kind: 'gameMark', icon: 'star', one: 'starred game or lesson', many: 'starred games and lessons' },
  { kind: 'puzzleAttempt', icon: 'puzzle', one: 'puzzle result', many: 'puzzle results' },
  { kind: 'puzzleCard', icon: 'retry', one: 'puzzle on repeat', many: 'puzzles on repeat' },
  { kind: 'puzzleSet', icon: 'layers', one: 'puzzle set', many: 'puzzle sets' },
  { kind: 'openingDrill', icon: 'book', one: 'practised opening line', many: 'practised opening lines' },
  { kind: 'repertoire', icon: 'openings', one: 'repertoire move', many: 'repertoire moves' },
  { kind: 'analysis', icon: 'analysis', one: 'saved analysis', many: 'saved analyses' },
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
  const failed = (s.state === 'error' || s.state === 'offline') && running;
  const p = s.progress;
  const pushing = p?.phase === 'push';
  const pct = fs.finishedAt ? 100 : Math.min(99, Math.round(downloadFraction(u, p) * 100));
  const elapsed = (fs.finishedAt ?? now) - fs.startedAt;
  const left = remainingSeconds(u, p, now - fs.legAt, fs.mbps, fs.legFrom);

  const status = fs.finishedAt
    ? `${items.toLocaleString()} items arrived in ${formatDuration(elapsed / 1000).replace('about ', '')}.`
    : failed
      ? pushing
        ? `Your data is here. Uploading what was already in this browser stopped: ${s.error}`
        : s.state === 'offline'
          ? 'The connection was lost. The download goes on when it is back.'
          : `The download stopped: ${s.error}`
      : pushing
        ? `Adding what was already in this browser${p.total ? ` · ${p.done.toLocaleString()} of ${p.total.toLocaleString()}` : ''}…`
        : p
          ? `Downloading · ${Math.min(p.done, items).toLocaleString()} of ${items.toLocaleString()} items`
          : 'Connecting…';

  return (
    <Dialog open onOpenChange={(o) => !o && showFirstSync(false)}>
      <DialogContent showCloseButton={false} className="gap-4.5 sm:max-w-120" aria-describedby="fsync-desc">
        <div className="flex items-center gap-3.5">
          <Tile size="xl" tone={fs.finishedAt ? 'solid' : 'soft'}>
            <Icon name={fs.finishedAt ? 'check' : 'cloud'} />
          </Tile>
          <div>
            <DialogTitle className="m-0 mb-1.5 text-base font-semibold tracking-tight">
              {fs.finishedAt ? 'Your data is on this browser' : 'Bringing your data to this browser'}
            </DialogTitle>
            <DialogDescription id="fsync-desc" asChild>
              <small className="text-sm text-muted-foreground">{account.email}</small>
            </DialogDescription>
          </div>
        </div>

        <ul
          className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(96px,1fr))] gap-2 p-0"
          aria-label="In your cloud copy"
        >
          {KINDS.filter((k) => (u.kinds[k.kind] ?? 0) > 0).map((k) => {
            const n = u.kinds[k.kind]!;
            return (
              <li
                key={k.kind}
                className="grid grid-cols-[auto_1fr] items-center gap-x-2 rounded-xl bg-accent px-3 py-2.5"
              >
                <Icon name={k.icon} className="row-span-2 text-primary" />
                <b className="text-lg leading-tight font-bold tracking-tight tabular-nums">{n.toLocaleString()}</b>
                <small className="text-xs text-muted-foreground">{n === 1 ? k.one : k.many}</small>
              </li>
            );
          })}
        </ul>

        <div className="flex gap-7">
          <span className="grid">
            <small className="text-xs tracking-wide text-muted-foreground uppercase">Download</small>
            <b className="text-base tabular-nums">{formatSize(downloadChars(u))}</b>
          </span>
          <span className="grid">
            <small className="text-xs tracking-wide text-muted-foreground uppercase">
              {fs.finishedAt ? 'Took' : 'Estimated time'}
            </small>
            <b className="text-base tabular-nums">
              {fs.finishedAt ? formatDuration(elapsed / 1000).replace('about ', '') : formatDuration(fs.estimate)}
            </b>
          </span>
        </div>

        <div className="grid gap-2">
          <div
            className="h-2 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Download progress"
          >
            <i className="block h-full bg-primary transition-[width] duration-300" style={{ width: `${pct}%` }} />
          </div>
          <div className="flex flex-wrap justify-between gap-3 text-sm tabular-nums">
            <span
              role={failed ? 'alert' : fs.finishedAt ? 'status' : undefined}
              className={s.state === 'error' && failed ? 'text-destructive' : undefined}
            >
              {status}
            </span>
            {running && !failed && !pushing && (
              <span className="text-muted-foreground">
                {pct}% · {left < 10 ? 'almost done' : `${formatDuration(left)} left`}
              </span>
            )}
          </div>
        </div>

        {!fs.finishedAt && (
          <p className="m-0 text-sm text-muted-foreground">
            You can keep using the app while this runs. Games, stats and reviews fill in as they arrive. Keep this tab
            open until it finishes; if it closes, the download picks up where it stopped.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <Button variant={failed ? 'outline' : 'default'} onClick={() => showFirstSync(false)} autoFocus>
            {fs.finishedAt ? 'Done' : failed ? 'Close' : 'Continue in background'}
          </Button>
          {failed && <Button onClick={() => void syncNow()}>Try again</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
