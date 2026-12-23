import { useState } from 'react';
import { cn } from '@/lib/utils';
import { likelyRange, MIN_GAMES, mostlyRated, type ScoreRow } from '../stats/insights';
import { GamesLink } from './GamesLink';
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
 * Groups with fewer than `min` games are dimmed, so a handful of games never reads as a finding. Pressing a
 * row opens a line with its won, drawn and lost games, and a link to them with `gamesOf`.
 */
export function ScoreBars({
  rows,
  min = MIN_GAMES,
  reference = 'expected',
  diffTitle,
  className,
  gamesOf,
}: {
  rows: ScoreRow[];
  min?: number;
  /** what the tick is, where a row's `expPct` isn't the ratings' expectation */
  reference?: string;
  diffTitle?: string;
  className?: string;
  /** link to a row's games, where the Games list can show them */
  gamesOf?: (r: ScoreRow) => string;
}) {
  const [open, setOpen] = useState<string>();
  return (
    <div className={cn('grid gap-2.5', className)}>
      {rows.map((r) => {
        const few = r.games < min;
        // over mostly unrated games the difference would be about other games than the bar
        const showExp = !few && r.expPct !== undefined && mostlyRated(r);
        const [from, to] = likelyRange(r.pct, r.games);
        const results = `${r.wins} won · ${r.draws} drawn · ${r.losses} lost`;
        return (
          <div key={r.key} className={cn(few && 'opacity-55')}>
            <button
              type="button"
              aria-expanded={open === r.key}
              onClick={() => setOpen(open === r.key ? undefined : r.key)}
              className={cn(
                'h-auto w-full cursor-pointer rounded-md border-0 bg-transparent p-0 text-left font-normal text-foreground outline-none hover:bg-transparent focus-visible:ring-2 focus-visible:ring-ring',
                // on a phone the bar moves under the label when large text leaves it no room
                'flex flex-wrap items-center justify-start gap-x-3 sm:grid sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)_5.5rem]',
              )}
            >
              <div className="min-w-0 max-sm:w-26">
                <div className="truncate text-sm max-sm:whitespace-normal">{r.label}</div>
                <div className="text-xs text-muted-foreground">{games_(r.games)}</div>
              </div>
              <div className="relative h-2.5 rounded-full bg-muted max-sm:min-w-16 max-sm:flex-1">
                {r.games > 0 && (
                  <span className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${r.pct}%` }} />
                )}
                {showExp && (
                  <span
                    className="absolute -top-1 h-4.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
                    style={{ left: `${r.expPct}%` }}
                    title={`${reference} ${fmtPct(r.expPct!)}`}
                  />
                )}
              </div>
              <div className="text-right max-sm:ml-auto max-sm:w-16">
                <div className="text-sm font-semibold tabular-nums" title={r.games ? results : ''}>
                  {r.games ? fmtPct(r.pct) : '–'}
                </div>
                {showExp && <Diff value={r.diff} title={diffTitle} />}
              </div>
            </button>
            {open === r.key && (
              <p className="mt-1 text-xs text-muted-foreground">
                {r.games ? `${results} · likely between ${from}% and ${to}%` : 'No games'}
                {showExp && ` · ${reference} ${fmtPct(r.expPct!)}`}
                {gamesOf && r.games > 0 && (
                  <>
                    {' · '}
                    <GamesLink n={r.games} to={gamesOf(r)}>
                      See {games_(r.games)}
                    </GamesLink>
                  </>
                )}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** The key under a `ScoreBars` with expectation ticks. */
export function ScoreKey({ reference = 'Expected from the ratings' }: { reference?: string }) {
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <i className="h-2 w-4 rounded-full bg-primary" />
        Your score
      </span>
      <span className="inline-flex items-center gap-1.5">
        <i className="h-3 w-0.5 rounded-full bg-foreground" />
        {reference}
      </span>
    </p>
  );
}
