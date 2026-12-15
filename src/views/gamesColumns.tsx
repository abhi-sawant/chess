import { Link } from 'react-router-dom';
import type { LegacyColumnDef } from '@tanstack/react-table/legacy';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import type { DataTableMeta } from '@/components/ui/data-table';
import type { Game } from '../db/schema';
import GameAccuracy from '../ui/GameAccuracy';
import { PLATFORM_LABEL } from '../ui/reviewQueue';

const RESULT_LABEL = { win: 'Won', loss: 'Lost', draw: 'Drawn' } as const;

export type GamesColumnsContext = {
  count: number;
  selCount: number;
  selecting: boolean;
  reviewed: Set<string> | undefined;
  waiting: Set<string>;
  active: Record<string, [number, number] | undefined>;
  selectAll: () => void;
};

const col = (meta: DataTableMeta) => meta;

export function gamesColumns(ctx: GamesColumnsContext): LegacyColumnDef<Game, never>[] {
  const { count, selCount, selecting, reviewed, waiting, active, selectAll } = ctx;
  const allOn = count > 0 && selCount === count;
  const name = (g: Game) => (g.opponent ? `game vs ${g.opponent}` : `${g.white} vs ${g.black}`);
  return [
    {
      id: 'select',
      meta: col({ className: 'c-pick w-px' }),
      header: () => (
        <Checkbox
          checked={allOn ? true : selCount > 0 ? 'indeterminate' : false}
          aria-label={`Select all ${count} games`}
          disabled={selecting}
          onCheckedChange={selectAll}
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          className="max-sm:size-5.5"
          checked={row.getIsSelected()}
          onCheckedChange={() => row.toggleSelected()}
          aria-label={`Select ${name(row.original)}`}
        />
      ),
    },
    {
      id: 'opponent',
      header: 'Opponent',
      meta: col({ className: 'c-main text-left' }),
      cell: ({ row }) => {
        const g = row.original;
        return (
          <>
            <b className="font-semibold">{g.opponent ?? `${g.white} vs ${g.black}`}</b>
            <div className="text-xs text-muted-foreground">
              {g.oppRating ?? ''}
              {g.oppRating ? ' · ' : ''}
              {PLATFORM_LABEL[g.platform]}
            </div>
          </>
        );
      },
    },
    {
      id: 'opening',
      header: 'Opening',
      meta: col({ className: 'c-meta max-w-80 text-left whitespace-normal text-muted-foreground' }),
      cell: ({ row }) => row.original.opening.name,
    },
    {
      id: 'side',
      header: 'Side',
      meta: col({ className: 'c-meta c-side text-left text-muted-foreground' }),
      cell: ({ row }) => {
        const c = row.original.myColor;
        return c ? (
          <>
            <i className={`side${c === 'black' ? ' b' : ''}`} />
            {c === 'white' ? 'White' : 'Black'}
          </>
        ) : (
          '–'
        );
      },
    },
    {
      id: 'result',
      header: 'Result',
      meta: col({ className: 'c-end text-left max-sm:text-right' }),
      cell: ({ row }) => {
        const g = row.original;
        return g.myResult ? <Badge variant={g.myResult}>{RESULT_LABEL[g.myResult]}</Badge> : g.result;
      },
    },
    {
      id: 'accuracy',
      header: 'Accuracy',
      meta: col({ className: 'c-meta text-right text-muted-foreground max-sm:text-left', label: 'Accuracy' }),
      cell: ({ row }) => (reviewed?.has(row.original.id) ? <GameAccuracy game={row.original} /> : '–'),
    },
    {
      id: 'type',
      header: 'Type',
      meta: col({ className: 'hide-sm hide-md c-meta text-left text-muted-foreground capitalize' }),
      cell: ({ row }) => row.original.timeClass,
    },
    {
      id: 'date',
      header: 'Date',
      meta: col({ className: 'c-meta c-date text-right text-muted-foreground max-sm:text-left' }),
      cell: ({ row }) =>
        new Date(row.original.playedAt).toLocaleDateString(undefined, {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        }),
    },
    {
      id: 'review',
      meta: col({ className: 'c-act text-right' }),
      header: () => <span className="sr-only">Review</span>,
      cell: ({ row }) => {
        const id = row.original.id;
        const done = !!reviewed?.has(id);
        const act = active[id];
        const queued = !act && waiting.has(id);
        return (
          <Button asChild variant={done || act || queued ? 'outline' : 'default'} className="h-8 max-sm:w-full">
            <Link to={`/game/${id}/review`}>
              {act
                ? `Reviewing ${Math.round((act[0] / Math.max(1, act[1])) * 100)}%`
                : queued
                  ? 'Queued'
                  : done
                    ? 'Open review'
                    : 'Review'}
            </Link>
          </Button>
        );
      },
    },
  ];
}
