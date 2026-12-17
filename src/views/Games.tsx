import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import type { RowSelectionState } from '@tanstack/react-table';
import { db, type Platform, type TimeClass } from '../db/schema';
import BulkReviewDialog from '../review/BulkReviewDialog';
import { useBulkReview } from '../review/bulkReview';
import { allGameIds, countGames, pageGames, useGamesCount, type GamesFilter } from '../gamesQuery';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { EmptyState, PageHeader } from '@/components/page-header';
import Icon from '../ui/Icon';
import { PAGE_SIZES, usePageSize } from '../ui/pageSize';
import { gamesColumns } from './gamesColumns';
import { PLATFORM_LABEL, QUEUE_DAYS } from '../ui/reviewQueue';

const SEARCH_DELAY = 250;
const CLASSES: Array<TimeClass | 'all'> = ['all', 'bullet', 'blitz', 'rapid', 'classical', 'daily'];
type ReviewFilter = 'all' | 'reviewed' | 'unreviewed' | 'todo';

/** Holds the last loaded value while a live query re-runs, so changing a filter doesn't blank the page. */
function useKept<T>(value: T | undefined): T | undefined {
  const [kept, setKept] = useState(value);
  if (value !== undefined && value !== kept) setKept(value);
  return value ?? kept;
}

export default function Games() {
  const library = useGamesCount();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [dq, setDq] = useState(q); // the search the queries use, debounced so typing doesn't scan the library
  const [tc, setTc] = useState<TimeClass | 'all'>('all');
  const [result, setResult] = useState<'all' | 'win' | 'loss' | 'draw'>('all');
  const [platform, setPlatform] = useState<Platform | 'all'>('all');
  // phones fold the filter selects behind one button; wider screens always show them
  const [filtersOpen, setFiltersOpen] = useState(false);
  const rv = (params.get('review') as ReviewFilter | null) ?? 'all';
  const activeFilters = [rv, tc, result, platform].filter((v) => v !== 'all').length;
  const [pageSize, setPageSize] = usePageSize();
  const [pageRaw, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkFor, setBulkFor] = useState<string[] | null>(null);
  const bulk = useBulkReview();

  // a selection only makes sense for the rows it was made on
  useEffect(() => setSelected(new Set()), [dq, tc, result, platform, rv]);

  useEffect(() => {
    if (q === dq) return;
    const t = setTimeout(() => {
      setDq(q);
      setPage(1);
    }, SEARCH_DELAY);
    return () => clearTimeout(t);
  }, [q, dq]);

  useEffect(() => {
    const next = params.get('q') ?? '';
    setQ(next);
    setDq(next);
    setPage(1);
  }, [params]);
  const setRv = (v: ReviewFilter) => {
    const p = new URLSearchParams(params);
    if (v === 'all') p.delete('review');
    else p.set('review', v);
    setParams(p, { replace: true });
  };

  const filter = useMemo<GamesFilter>(
    () => ({ timeClass: tc, result, review: rv, platform, search: dq }),
    [tc, result, rv, platform, dq],
  );
  // The table reads one indexed page at a time (gamesQuery.ts); the library is never loaded whole.
  const total = useKept(useLiveQuery(() => countGames(filter), [filter]));
  const page = Math.min(pageRaw, Math.max(1, Math.ceil((total ?? 0) / pageSize)));
  const rows = useKept(
    useLiveQuery(() => pageGames(filter, (page - 1) * pageSize, pageSize), [filter, page, pageSize]),
  );

  // which rows of this page have a review, and which are waiting in a bulk run (a Set: the queue can hold 50k ids)
  const pageReviewed = useLiveQuery(
    async () =>
      new Set((await db.gameFacts.bulkGet((rows ?? []).map((g) => g.id))).filter((f) => f?.reviewed).map((f) => f!.id)),
    [rows],
  );
  // the runner takes ids off the queue in place, so the length is what says it changed
  const queueLen = bulk.queue.length;
  const waiting = useMemo(() => new Set(queueLen ? bulk.queue : []), [bulk.queue, queueLen]);

  const count = total ?? 0;
  const selCount = selected.size;
  const reviewMatching = async () => {
    setBulkFor(await allGameIds(filter));
  };
  const reviewSelected = async () => {
    setBulkFor([...selected]);
  };
  const pageRows = useMemo(() => rows ?? [], [rows]);
  const rowSelection = useMemo(
    () => Object.fromEntries(pageRows.filter((g) => selected.has(g.id)).map((g) => [g.id, true as const])),
    [pageRows, selected],
  );
  // the table reports this page's selection; ids selected on other pages stay as they were
  const onRowSelectionChange = (next: RowSelectionState) =>
    setSelected((s) => {
      const n = new Set(s);
      for (const g of pageRows) {
        if (next[g.id]) n.add(g.id);
        else n.delete(g.id);
      }
      return n;
    });
  const columns = useMemo(
    () =>
      gamesColumns({
        reviewed: pageReviewed,
        waiting,
        active: bulk.active,
      }),
    [pageReviewed, waiting, bulk.active],
  );

  const title = rv === 'todo' ? 'To review' : 'Games';
  if (library === undefined || total === undefined || rows === undefined)
    return (
      <>
        <PageHeader title={title} />
        <p className="text-sm text-muted-foreground">Loading…</p>
      </>
    );
  if (library === 0) {
    return (
      <Card role="region" className="p-0 max-sm:p-0">
        <EmptyState
          title="No games yet"
          className="max-sm:p-4"
          actions={
            <Button asChild>
              <Link to="/import">
                <Icon name="import" />
                Import games
              </Link>
            </Button>
          }
        >
          Import games from Chess.com, Lichess or any PGN to browse and review them.
        </EmptyState>
      </Card>
    );
  }

  const statusSelect = (
    <Select value={rv} onValueChange={(v) => setRv(v as ReviewFilter)}>
      <SelectTrigger aria-label="Review status">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">Any status</SelectItem>
        <SelectItem value="todo">To review</SelectItem>
        <SelectItem value="reviewed">Reviewed</SelectItem>
        <SelectItem value="unreviewed">Not reviewed</SelectItem>
      </SelectContent>
    </Select>
  );

  return (
    // the list fills the window: 2rem is the page padding, and small screens also have the top bar
    <div className="flex flex-col gap-4 sm:h-[calc(100vh-6.125rem)] lg:h-[calc(100vh-2rem)] min-[961px]:h-[calc(100vh-2rem)]">
      <PageHeader
        title={title}
        note={rv === 'todo' && `Losses from the last ${QUEUE_DAYS} days with no engine review yet`}
        end={
          count > 0 && (
            <Button
              variant="outline"
              className="max-sm:px-3"
              onClick={() => void reviewMatching()}
              aria-label={`Review ${count === library ? 'all' : 'these'} ${count.toLocaleString()} games`}
            >
              <Icon name="cpu" />
              <span className={rv === 'todo' ? undefined : 'max-sm:hidden'}>
                Review {count === library ? 'all' : 'these'} {count.toLocaleString()}
              </span>
            </Button>
          )
        }
      >
        {rv === 'todo' ? (
          statusSelect
        ) : (
          <>
            <Input
              placeholder="Search opponent or opening"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              aria-label="Search opponent or opening"
              className="min-w-30 flex-1 sm:max-w-55"
            />
            <Button
              variant="outline"
              className="sm:hidden aria-expanded:bg-accent aria-expanded:text-primary"
              aria-expanded={filtersOpen}
              aria-controls="games-filters"
              onClick={() => setFiltersOpen((o) => !o)}
            >
              <Icon name="sliders" />
              Filters
              {activeFilters > 0 && (
                <span className="grid size-5 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground tabular-nums">
                  {activeFilters}
                </span>
              )}
            </Button>
            <div
              id="games-filters"
              className={cn(
                // phones: the open filters take a row of their own, under the search
                'max-sm:order-last max-sm:w-full max-sm:grid-cols-2 max-sm:gap-2 sm:contents max-sm:[&>button]:w-full',
                filtersOpen ? 'max-sm:grid' : 'max-sm:hidden',
              )}
            >
              {statusSelect}
              <Select
                value={tc}
                onValueChange={(v) => {
                  setTc(v as TimeClass | 'all');
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Time control">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CLASSES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c === 'all' ? 'All time controls' : c[0].toUpperCase() + c.slice(1)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={result}
                onValueChange={(v) => {
                  setResult(v as typeof result);
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Result">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All results</SelectItem>
                  <SelectItem value="win">Wins</SelectItem>
                  <SelectItem value="loss">Losses</SelectItem>
                  <SelectItem value="draw">Draws</SelectItem>
                </SelectContent>
              </Select>
              <Select
                value={platform}
                onValueChange={(v) => {
                  setPlatform(v as Platform | 'all');
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Platform">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All platforms</SelectItem>
                  {(Object.keys(PLATFORM_LABEL) as Platform[]).map((p) => (
                    <SelectItem key={p} value={p}>
                      {PLATFORM_LABEL[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </>
        )}
      </PageHeader>
      <Card flush className="sm:flex sm:min-h-0 sm:flex-col">
        {count === 0 ? (
          <EmptyState title={rv === 'todo' ? 'All caught up' : 'No games match'}>
            {rv === 'todo' ? 'Every recent loss has a review.' : 'Clear the search or pick another filter.'}
          </EmptyState>
        ) : (
          <DataTable
            className="cards"
            // phones: each row is a card on one grid (pick | side | type | date | spacer | result, accuracy, status); a link covers the card
            rowClassName={() =>
              'max-sm:relative max-sm:grid-cols-[auto_auto_auto_auto_minmax(0,1fr)_auto] max-sm:items-center max-sm:gap-x-0 max-sm:gap-y-0.5 max-sm:px-4 max-sm:py-3'
            }
            scrollBody
            columns={columns}
            data={pageRows}
            getRowId={(g) => g.id}
            rowSelection={rowSelection}
            onRowSelectionChange={onRowSelectionChange}
            pagination={{
              pageIndex: page - 1,
              pageSize,
              total: count,
              pageSizes: PAGE_SIZES,
              selectedCount: selCount,
              onChange: (next) => {
                if (next.pageSize !== pageSize) {
                  setPageSize(next.pageSize);
                  setPage(1);
                } else setPage(next.pageIndex + 1);
              },
            }}
          />
        )}
      </Card>
      {selCount > 0 && (
        <div className="bulkbar" role="region" aria-label="Selected games">
          <b>{selCount.toLocaleString()} selected</b>
          <Button variant="link" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
          <Button className="rounded-full" onClick={() => void reviewSelected()}>
            <Icon name="cpu" />
            Review selected
          </Button>
        </div>
      )}
      {bulkFor && (
        <BulkReviewDialog ids={bulkFor} onClose={() => setBulkFor(null)} onQueued={() => setSelected(new Set())} />
      )}
    </div>
  );
}
