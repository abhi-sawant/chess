import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../db/schema';
import type { EngineId } from '../engine/engines';
import { loadPrefs } from '../engine/prefs';
import { bulkProgress, bulkReview, bulkTimeLeft, useBulkReview, useSavedBulkQueue } from '../review/bulkReview';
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
 * A running (or just finished) bulk review, with details and cancel in a popover. It sits in the sidebar; `compact` is the
 * short form for the top bar on small screens.
 */
export default function BulkReviewStatus({ compact = false }: { compact?: boolean }) {
  const s = useBulkReview();
  const saved = useSavedBulkQueue();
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

  if (s.status === 'idle' && !s.finished) {
    if (!saved) return null;
    // a bulk review was interrupted (tab closed or reloaded): offer to carry on with what was left
    const resume = async () => {
      const r = await bulkReview().enqueue(saved.ids, {
        engine: saved.engine as EngineId,
        depth: saved.depth,
        mode: saved.mode ?? loadPrefs().mode,
      });
      if (r.queued === 0) await db.settings.delete('bulkQueue');
    };
    return (
      <div className="relative flex items-center">
        <Button
          variant="outline"
          className={cn('whitespace-nowrap', compact ? 'h-10 rounded-xl px-3' : 'min-w-0 flex-1 justify-start px-2.5')}
          onClick={() => void resume()}
          title="Continue the bulk review that was interrupted"
          aria-label={`Resume review, ${saved.ids.length.toLocaleString()} left`}
        >
          <Icon name="cpu" />
          {compact ? 'Resume' : `Resume · ${saved.ids.length.toLocaleString()} left`}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 text-muted-foreground"
          aria-label="Discard the unfinished review"
          title="Discard the unfinished review"
          onClick={() => void db.settings.delete('bulkQueue')}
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
      ? 'Stopping…'
      : `Reviewing ${Math.min(finished + 1, s.total)} / ${s.total}`
    : s.error
      ? 'Bulk review failed'
      : s.finished?.cancelled
        ? `Stopped · ${s.done} reviewed`
        : `${s.done} reviewed${s.failed.length ? ` · ${s.failed.length} failed` : ''}`;
  // compact: just the number that changes, so the page title keeps its room in the top bar
  const short = running
    ? s.status === 'cancelling'
      ? 'Stopping'
      : `${pct}%`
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
            title="Bulk review progress"
            aria-label={`Bulk review: ${label}${running ? `, ${pct}%` : ''}`}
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
          aria-label="Bulk review"
          className="grid w-80 max-w-[calc(100vw-24px)] gap-2 rounded-xl p-3.5 text-sm shadow-pop"
        >
          <b>
            {running ? `Bulk review · ${pct}%` : s.finished?.cancelled ? 'Bulk review stopped' : 'Bulk review finished'}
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
              <Button variant="outline" onClick={() => bulkReview().cancel()} disabled={s.status === 'cancelling'}>
                Stop
              </Button>
            ) : (
              <>
                <Button asChild variant="outline">
                  <Link to="/games?review=reviewed" onClick={() => setOpen(false)}>
                    Reviewed games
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
          </div>
        </PopoverContent>
      </div>
    </Popover>
  );
}
