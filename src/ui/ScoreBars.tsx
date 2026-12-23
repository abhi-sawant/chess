import { useState } from 'react';
import { cn } from '@/lib/utils';
import { margin, MIN_GAMES, type ScoreRow } from '../stats/insights';
import { diffTone, fmtDiff, fmtPct, games_ } from './format';

export function Diff({
  value,
  className,
  title = 'Score compared with what the rating gaps predicted, in percentage points',
}: {
  value: number | undefined;
  className?: string;
  title?: string;
}) {
  if (value === undefined) return null;
  return (
    <span className={cn('text-xs font-semibold tabular-nums', diffTone(value), className)} title={title}>
      {fmtDiff(value)}
    </span>
  );
}

/**
 * One bar per group: the score (draws count half), a tick where the ratings predicted it would be, and the difference.
 * Groups with fewer than `min` games are dimmed and say so, so a handful of games never reads as a finding. Pressing a
 * row opens a line with its won, drawn and lost games.
 */
export function ScoreBars({
  rows,
  min = MIN_GAMES,
  expected = true,
  className,
}: {
  rows: ScoreRow[];
  min?: number;
  /** Draw the expectation tick and difference (off where most games are unrated). */
  expected?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState<string>();
  return (
    <div className={cn('grid gap-2.5', className)}>
      {rows.map((r) => {
        const few = r.games < min;
        const showExp = expected && !few && r.expPct !== undefined;
        return (
          <button
            key={r.key}
            type="button"
            aria-expanded={open === r.key}
            onClick={() => setOpen(open === r.key ? undefined : r.key)}
            className={cn(
              'grid h-auto w-full cursor-pointer rounded-md border-0 bg-transparent p-0 text-left font-normal text-foreground outline-none hover:bg-transparent focus-visible:ring-[3px] focus-visible:ring-ring/25',
              'grid-cols-[minmax(0,9rem)_minmax(0,1fr)_5.5rem] items-center gap-x-3 max-sm:grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)_5rem]',
              few && 'opacity-55',
            )}
          >
            <div className="min-w-0">
              <div className="truncate text-sm">{r.label}</div>
              <div className="text-xs text-muted-foreground">{few && r.games ? 'few games' : games_(r.games)}</div>
            </div>
            <div className="relative h-2.5 rounded-full bg-muted">
              {r.games > 0 && (
                <span className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${r.pct}%` }} />
              )}
              {showExp && (
                <span
                  className="absolute -top-1 h-4.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
                  style={{ left: `${r.expPct}%` }}
                  title={`Expected ${fmtPct(r.expPct!)}`}
                />
              )}
            </div>
            <div className="text-right">
              <div
                className="text-sm font-semibold tabular-nums"
                title={
                  r.games ? `${r.wins} won · ${r.draws} drawn · ${r.losses} lost · ±${margin(r.pct, r.games)}` : ''
                }
              >
                {r.games ? fmtPct(r.pct) : '–'}
              </div>
              {showExp && <Diff value={r.diff} />}
            </div>
            {open === r.key && (
              <span className="col-span-full mt-1 text-xs text-muted-foreground">
                {r.games
                  ? `${r.wins} won · ${r.draws} drawn · ${r.losses} lost · give or take ${margin(r.pct, r.games)} points`
                  : 'No games'}
                {showExp && ` · expected ${fmtPct(r.expPct!)}`}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** The key under a `ScoreBars` with expectation ticks. */
export function ScoreKey() {
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <i className="h-2 w-4 rounded-full bg-primary" />
        Your score
      </span>
      <span className="inline-flex items-center gap-1.5">
        <i className="h-3 w-0.5 rounded-full bg-foreground" />
        Expected from the ratings
      </span>
    </p>
  );
}
