import { Link } from 'react-router-dom';
import type { LegacyColumnDef } from '@tanstack/react-table/legacy';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import type { DataTableMeta } from '@/components/ui/data-table';
import type { Game, GameMark } from '../db/schema';
import { endingOf } from '../db/ratingFacts';
import { dayLabel } from '../import/dates';
import { formatAccuracy, METHOD_INFO, type ReviewMethod } from '../review/methods';
import { TERMINATION_LABEL } from '../stats';
import Icon from '../ui/Icon';
import { PLATFORM_LABEL } from '../ui/reviewQueue';

const RESULT_LABEL = { win: 'Won', loss: 'Lost', draw: 'Drawn' } as const;

export type GamesColumnsContext = {
  reviewed: Set<string> | undefined;
  /** your accuracy in this page's games, by `method` */
  accuracy: Map<string, number> | undefined;
  method: ReviewMethod;
  /** the stars and lessons of this page's games */
  marks: Map<string, GameMark> | undefined;
  waiting: Set<string>;
  active: Record<string, [number, number] | undefined>;
};

/** What only a wide window has room for. */
const WIDE = 'max-[1399px]:hidden max-sm:hidden';

const col = (meta: DataTableMeta) => meta;

export function gamesColumns(ctx: GamesColumnsContext): LegacyColumnDef<Game, never>[] {
  const { reviewed, accuracy, method, marks, waiting, active } = ctx;
  const name = (g: Game) => (g.opponent ? `game vs ${g.opponent}` : `${g.white} vs ${g.black}`);
  return [
    {
      id: 'select',
      meta: col({
        className:
          // phones: the whole left strip of the card (44px, over the link that covers it) ticks the box; on tablets, where
          // the row opens the game, the whole cell and a little beside it
          'w-px sm:max-[960px]:relative max-sm:col-start-1 max-sm:row-span-3 max-sm:row-start-1 max-sm:relative max-sm:z-10 max-sm:mr-3 max-sm:w-auto max-sm:self-stretch max-sm:pt-0.5',
      }),
      // the table's rows are the visible page, so this selects that page only
      header: ({ table }) => (
        <Checkbox
          checked={table.getIsAllRowsSelected() ? true : table.getIsSomeRowsSelected() ? 'indeterminate' : false}
          aria-label="Select all games on this page"
          onCheckedChange={(v) => table.toggleAllRowsSelected(v === true)}
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          className="max-sm:after:absolute max-sm:after:-inset-y-3 max-sm:after:-right-3 max-sm:after:-left-4 sm:max-[960px]:after:absolute sm:max-[960px]:after:inset-y-0 sm:max-[960px]:after:-right-2 sm:max-[960px]:after:left-0"
          checked={row.getIsSelected()}
          onCheckedChange={() => row.toggleSelected()}
          aria-label={`Select ${name(row.original)}`}
        />
      ),
    },
    {
      id: 'opponent',
      header: 'Opponent',
      meta: col({
        className:
          'text-left max-sm:col-span-4 max-sm:col-start-2 max-sm:row-start-1 max-sm:flex max-sm:min-w-0 max-sm:items-baseline',
      }),
      cell: ({ row }) => {
        const g = row.original;
        const mark = marks?.get(g.id);
        const lesson = mark?.note.trim();
        return (
          <>
            {/* phones: a long name is cut short, never the icons after it. Wider screens: it wraps, or it would push the
                Review button out of the table */}
            <b className="font-semibold max-sm:flex max-sm:min-w-0 sm:block sm:max-w-44 sm:break-words sm:whitespace-normal min-[73.75rem]:max-w-60">
              <span className="max-sm:truncate">{g.opponent ?? `${g.white} vs ${g.black}`}</span>
              {mark?.star && (
                <span title="Starred" className="shrink-0">
                  <Icon name="star" size="sm" className="ml-1.5 inline fill-warn align-[-0.1em] text-warn" />
                  <span className="sr-only">Starred</span>
                </span>
              )}
              {lesson && (
                <span title={lesson} className="shrink-0">
                  <Icon name="note" size="sm" className="ml-1.5 inline align-[-0.1em] text-muted-foreground" />
                  <span className="sr-only">Has a lesson</span>
                </span>
              )}
            </b>
            <div className="text-xs text-muted-foreground max-sm:ml-1.5 max-sm:shrink-0">
              {g.oppRating ?? ''}
              {/* phones: the site is on the date line */}
              <span className="max-sm:hidden">
                {g.oppRating ? ' · ' : ''}
                {PLATFORM_LABEL[g.platform]}
              </span>
            </div>
          </>
        );
      },
    },
    {
      id: 'opening',
      header: 'Opening',
      meta: col({
        className:
          'max-w-80 text-left whitespace-normal text-muted-foreground max-sm:col-span-4 max-sm:col-start-2 max-sm:row-start-2 max-sm:line-clamp-2 max-sm:max-w-none max-sm:text-[13px] max-sm:leading-5',
      }),
      cell: ({ row }) => row.original.opening.name,
    },
    {
      id: 'side',
      header: 'Side',
      meta: col({
        className:
          // just above 960px the sidebar takes its room: hidden, so that the Review button stays in view
          'text-left text-muted-foreground max-sm:col-start-2 max-sm:row-start-3 max-sm:text-xs max-sm:whitespace-nowrap min-[961px]:max-[1130px]:hidden',
      }),
      cell: ({ row }) => {
        const c = row.original.myColor;
        return c ? (
          <>
            <i className={`side${c === 'black' ? ' b' : ''}`} />
            {/* tablets: the square alone, to leave room for the Review button */}
            <span className="sm:max-[900px]:sr-only">{c === 'white' ? 'White' : 'Black'}</span>
          </>
        ) : (
          '–'
        );
      },
    },
    {
      id: 'rating',
      header: 'Your rating',
      meta: col({ className: `text-right text-muted-foreground tabular-nums ${WIDE}` }),
      cell: ({ row }) => row.original.myRating ?? '–',
    },
    {
      id: 'result',
      header: 'Result',
      meta: col({ className: 'text-left max-sm:col-start-6 max-sm:row-start-1 max-sm:ml-3 max-sm:justify-self-end' }),
      cell: ({ row }) => {
        const g = row.original;
        return g.myResult ? (
          <>
            <Badge variant={g.myResult} className="max-sm:bg-transparent max-sm:p-0 max-sm:text-sm">
              {RESULT_LABEL[g.myResult]}
            </Badge>
            <div className={`mt-0.5 text-xs text-muted-foreground ${WIDE}`}>{TERMINATION_LABEL[endingOf(g)]}</div>
          </>
        ) : (
          g.result
        );
      },
    },
    {
      id: 'moves',
      header: 'Moves',
      meta: col({ className: `text-right text-muted-foreground tabular-nums ${WIDE}` }),
      cell: ({ row }) => Math.ceil(row.original.moves.length / 2),
    },
    {
      id: 'accuracy',
      header: 'Accuracy',
      meta: col({
        className:
          'text-right text-muted-foreground max-sm:col-start-6 max-sm:row-start-2 max-sm:ml-3 max-sm:justify-self-end max-sm:text-sm max-sm:whitespace-nowrap max-sm:text-foreground',
      }),
      cell: ({ row }) => {
        const acc = accuracy?.get(row.original.id);
        // phones: an unreviewed game says so with its Review button instead
        if (acc === undefined) return <span className="max-sm:hidden">–</span>;
        return (
          <b className="font-semibold" title={`${METHOD_INFO[method].label} method`}>
            {formatAccuracy(method, acc)}
          </b>
        );
      },
    },
    {
      id: 'type',
      header: 'Type',
      meta: col({
        className:
          "text-left text-muted-foreground [td&]:capitalize max-[1180px]:hidden max-sm:col-start-3 max-sm:row-start-3 max-sm:block max-sm:text-xs max-sm:before:mx-1.5 max-sm:before:content-['·']",
      }),
      cell: ({ row }) => row.original.timeClass,
    },
    {
      id: 'date',
      header: 'Date',
      meta: col({
        className:
          "text-right text-muted-foreground max-sm:col-start-4 max-sm:row-start-3 max-sm:text-xs max-sm:whitespace-nowrap max-sm:before:mx-1.5 max-sm:before:content-['·']",
      }),
      cell: ({ row }) => (
        <>
          {dayLabel(row.original)}
          <span className="sm:hidden"> · {PLATFORM_LABEL[row.original.platform]}</span>
        </>
      ),
    },
    {
      id: 'review',
      meta: col({
        className: 'text-right max-sm:col-start-6 max-sm:row-start-3 max-sm:ml-3 max-sm:justify-self-end',
      }),
      header: () => <span className="sr-only">Review</span>,
      cell: ({ row }) => {
        const id = row.original.id;
        const done = !!reviewed?.has(id);
        const act = active[id];
        const queued = !act && waiting.has(id);
        const to = `/game/${id}/review`;
        const status = act ? `Reviewing ${Math.round((act[0] / Math.max(1, act[1])) * 100)}%` : queued ? 'Queued' : '';
        return (
          <>
            <Button
              asChild
              variant={done || act || queued ? 'outline' : 'default'}
              className="h-8 max-[900px]:h-7 max-[900px]:px-2.5 max-[900px]:text-xs max-sm:hidden min-[961px]:max-[1130px]:h-7 min-[961px]:max-[1130px]:px-2.5 min-[961px]:max-[1130px]:text-xs"
            >
              <Link to={to}>
                {status ||
                  (done ? (
                    <>
                      Open<span className="max-[900px]:sr-only min-[961px]:max-[1130px]:sr-only"> review</span>
                    </>
                  ) : (
                    'Review'
                  ))}
              </Link>
            </Button>
            {/* phones: the whole card opens the game; only a running or queued review keeps a status line */}
            <Link
              to={to}
              aria-label={`${done ? 'Open review of' : 'Review'} ${name(row.original)}`}
              className="absolute inset-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset active:bg-foreground/5 sm:hidden"
            />
            {status && <span className="text-xs text-muted-foreground tabular-nums sm:hidden">{status}</span>}
          </>
        );
      },
    },
  ];
}
