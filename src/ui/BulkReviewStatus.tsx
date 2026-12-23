import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../db/schema';
import {
  bulkProgress,
  bulkReview,
  bulkTimeLeft,
  savedCount,
  useBulkElsewhere,
  useBulkReview,
  useSavedBulkQueue,
} from '../review/bulkReview';
import { announce } from './announce';
import Icon from './Icon';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

function etaText(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return 'under a minute';
  if (min < 90) return `about ${min} min`;
  const h = min / 60;
  return h < 48 ? `about ${h < 10 ? h.toFixed(1) : Math.round(h)} h` : `about ${Math.round(h / 24)} days`;
}

/**
 * A running, paused or just finished review, with its details and controls in a popover. It sits in the sidebar;
 * `compact` is the short form for the top bar on small screens.
 */
export default function BulkReviewStatus({ compact = false }: { compact?: boolean }) {
  const s = useBulkReview();
  const stored = useSavedBulkQueue();
  const saved = s.finished?.unsaved ? s.finished.left : stored;
  const elsewhere = useBulkElsewhere();
  const [open, setOpen] = useState(false);
  const activeIds = Object.keys(s.active);
  const failedIds = s.failed.map((f) => f.id);
  const names =
    useLiveQuery(async () => {
      const ids = [...activeIds, ...failedIds];
      if (!ids.length) return {};
      const gs = await db.games.bulkGet(ids);
      return Object.fromEntries(gs.filter(Boolean).map((g) => [g!.id, g!.opponent ?? `${g!.white} vs ${g!.black}`]));
    }, [activeIds.join(), failedIds.join()]) ?? {};

  const waiting = saved ? savedCount(saved) : 0;

  const say = useEffectEvent(() => {
    if (s.error) announce(`Review failed. ${s.error}`);
    else if (s.finished?.left) announce('Review paused');
    else if (s.single && s.done) announce('Review ready');
    else if (s.done || s.failed.length)
      announce(
        `${s.finished?.cancelled ? 'Review stopped' : 'Review finished'}: ${s.done} reviewed${s.failed.length ? `, ${s.failed.length} failed` : ''}`,
      );
  });
  const ran = useRef(false);
  const runs = s.status !== 'idle';
  useEffect(() => {
    if (ran.current && !runs) say();
    ran.current = runs;
  }, [runs]);

  if (elsewhere) {
    return (
      <p
        role="status"
        className={cn('text-muted-foreground', compact ? 'max-w-32 text-xs leading-tight' : 'px-2.5 text-sm')}
        title="A review is running in another tab of this browser"
      >
        Review running in another tab
      </p>
    );
  }
  // paused, or interrupted (tab closed or reloaded), with nothing else to tell: one click carries on
  const paused = !!saved && s.status === 'idle' && (!s.finished || !!s.finished.left);
  if (s.status === 'idle' && (!s.finished || (paused && !s.error && !s.failed.length))) {
    if (!paused) return null;
    return (
      <div className="relative flex items-center">
        <Button
          variant="outline"
          className={cn('whitespace-nowrap', compact ? 'h-10 rounded-xl px-3' : 'min-w-0 flex-1 justify-start px-2.5')}
          onClick={() => void bulkReview().resume()}
          title="Continue the paused review"
          aria-label={`Resume review, ${waiting.toLocaleString()} left`}
        >
          <Icon name="cpu" />
          {compact ? 'Resume' : `Resume · ${waiting.toLocaleString()} left`}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className={cn('text-muted-foreground', !compact && 'size-8')}
          aria-label="Discard the unfinished review"
          title="Discard the unfinished review"
          onClick={() => void bulkReview().discardSaved()}
        >
          <Icon name="x" />
        </Button>
      </div>
    );
  }

  const finished = s.done + s.failed.length;
  const pct = Math.round(bulkProgress(s) * 100);
  const running = s.status !== 'idle';
  const leftMs = running ? bulkTimeLeft(s) : undefined;
  const eta = leftMs === undefined ? '' : etaText(leftMs);
  const label = running
    ? s.status === 'cancelling'
      ? s.single
        ? 'Cancelling…'
        : 'Stopping…'
      : s.single
        ? 'Reviewing a game'
        : `Reviewing ${Math.min(finished + 1, s.total)} / ${s.total}`
    : paused
      ? `Paused · ${waiting.toLocaleString()} left`
      : s.error
        ? 'Review failed'
        : s.single && s.done
          ? 'Review ready'
          : s.finished?.cancelled
            ? `Stopped · ${s.done} reviewed`
            : `${s.done} reviewed${s.failed.length ? ` · ${s.failed.length} failed` : ''}`;
  // compact: just the number that changes, so the page title keeps its room in the top bar
  const short = running
    ? s.status === 'cancelling'
      ? 'Stopping'
      : `${pct}%`
    : paused
      ? 'Paused'
      : s.error
        ? 'Failed'
        : s.finished?.cancelled
          ? 'Stopped'
          : 'Done';

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="relative">
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className={cn(
              'whitespace-nowrap tabular-nums',
              compact ? 'h-10 rounded-xl px-3' : 'h-auto w-full flex-wrap justify-start gap-y-1.5 px-2.5 py-2',
            )}
            title="Review progress"
            aria-label={`Review: ${label}${running ? `, ${pct}%` : ''}`}
          >
            <Icon name="cpu" />
            {compact ? short : label}
            {running && !compact && (
              <span className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <i className="block h-full bg-primary transition-[width] duration-300" style={{ width: `${pct}%` }} />
              </span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          side={compact ? 'bottom' : 'right'}
          align="end"
          sideOffset={compact ? 6 : 12}
          aria-label="Review"
          className="grid w-80 max-w-[calc(100vw-24px)] gap-2 rounded-xl p-3.5 text-sm shadow-pop"
        >
          <b>
            {running
              ? `Review · ${pct}%`
              : paused
                ? 'Review paused'
                : s.finished?.cancelled
                  ? 'Review stopped'
                  : 'Review finished'}
          </b>
          <span className="text-muted-foreground">
            {s.done} of {s.total} done{s.queue.length ? ` · ${s.queue.length} waiting` : ''} · depth {s.depth}
            {eta && ` · ${eta} left`}
          </span>
          {running && <progress value={pct} max={100} className="w-full" />}
          {activeIds.length > 0 && (
            <ul className="m-0 grid max-h-45 list-none gap-1 overflow-auto p-0">
              {activeIds.map((id) => (
                <li key={id} className="flex justify-between gap-2">
                  <Link to={`/game/${id}/review`} onClick={() => setOpen(false)}>
                    {names[id] ?? 'Game'}
                  </Link>
                  <span className="text-muted-foreground">
                    {Math.round((s.active[id][0] / Math.max(1, s.active[id][1])) * 100)}%
                  </span>
                </li>
              ))}
            </ul>
          )}
          {s.notice && <span className="text-muted-foreground">{s.notice}</span>}
          {s.error && <span className="text-destructive">{s.error}</span>}
          {s.failed.length > 0 && (
            <>
              <span className="text-destructive">{s.failed.length} failed</span>
              <ul className="m-0 grid max-h-45 list-none gap-1 overflow-auto p-0">
                {s.failed.map((f) => (
                  <li key={f.id} className="flex justify-between gap-2">
                    <Link to={`/game/${f.id}/review`} onClick={() => setOpen(false)}>
                      {names[f.id] ?? 'Game'}
                    </Link>
                    <span className="max-w-40 truncate text-muted-foreground" title={f.error}>
                      {f.error}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            {running ? (
              <>
                <Button
                  variant="outline"
                  onClick={() => bulkReview().cancel()}
                  disabled={s.status === 'cancelling'}
                  title="Stop and drop the games that are left. Finished reviews are kept."
                >
                  {s.single ? 'Cancel' : 'Discard the rest'}
                </Button>
                {!s.single && (
                  <Button onClick={() => bulkReview().pause()} disabled={s.status === 'cancelling'}>
                    Pause
                  </Button>
                )}
              </>
            ) : (
              <>
                {s.failed.length > 0 && (
                  <Button variant="outline" onClick={() => void bulkReview().retryFailed()}>
                    Retry failed games
                  </Button>
                )}
                {paused ? (
                  <>
                    <Button
                      variant="outline"
                      onClick={() => {
                        void bulkReview().discardSaved();
                        setOpen(false);
                      }}
                    >
                      Discard the rest
                    </Button>
                    <Button onClick={() => void bulkReview().resume()}>Resume</Button>
                  </>
                ) : (
                  <>
                    <Button asChild variant="outline">
                      <Link
                        to={s.single && s.done ? `/game/${s.single}/review` : '/games?review=reviewed'}
                        onClick={() => setOpen(false)}
                      >
                        {s.single && s.done ? 'Open the review' : 'Reviewed games'}
                      </Link>
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        bulkReview().dismiss();
                        setOpen(false);
                      }}
                    >
                      Dismiss
                    </Button>
                  </>
                )}
              </>
            )}
          </div>
        </PopoverContent>
      </div>
    </Popover>
  );
}
