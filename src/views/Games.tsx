import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { useSearchBox } from '../ui/useSearchBox';
import { useLiveQuery } from 'dexie-react-hooks';
import type { RowSelectionState } from '@tanstack/react-table';
import { db, type Platform } from '../db/schema';
import { loadPrefs } from '../engine/prefs';
import BulkReviewDialog from '../review/BulkReviewDialog';
import { useBulkReview } from '../review/bulkReview';
import {
  accuraciesOf,
  allGameIds,
  findGames,
  marksOf,
  pageGames,
  useGamesCount,
  useHasOtherClass,
  useHasOwnGames,
  usePlatforms,
  type GamesFilter,
} from '../gamesQuery';
import {
  effectiveFilter,
  filterCount,
  gamesScroll,
  leaveGames,
  NO_FILTER,
  readGamesUrl,
  TIME_CLASSES,
  writeGamesUrl,
} from '../gamesFilter';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { EmptyState, PageHeader } from '@/components/page-header';
import { games_ } from '../ui/format';
import ExportGamesDialog from '../ui/ExportGamesDialog';
import { FilterChips, MoreFilters } from '../ui/GamesFilters';
import HeadToHead from '../ui/HeadToHead';
import RemoveGamesDialog from '../ui/RemoveGamesDialog';
import GetNewGames from '../ui/GetNewGames';
import Icon from '../ui/Icon';
import { PAGE_SIZES, usePageSize } from '../ui/pageSize';
import { gamesColumns } from './gamesColumns';
import { PLATFORM_LABEL, QUEUE_DAYS } from '../ui/reviewQueue';
import { useNarrow } from '../ui/useNarrow';

/** Holds the last loaded value while a live query re-runs, so changing a filter doesn't blank the page. */
function useKept<T>(value: T | undefined): T | undefined {
  const [kept, setKept] = useState(value);
  if (value !== undefined && value !== kept) setKept(value);
  return value ?? kept;
}

/**
 * Returning to the list (Back, or the review page's back button) puts it where it was; another search, filter or page
 * starts at the top. `ready`: the rows are drawn.
 */
function useListScroll(ready: boolean) {
  const loc = useLocation();
  const { search } = loc;
  const nav: string = useNavigationType();
  const returning = nav === 'POP' || (loc.state as { back?: boolean } | null)?.back === true;
  const [saved] = useState(() => (returning ? gamesScroll(search) : undefined));
  const ref = useRef<HTMLDivElement>(null);
  const body = () => ref.current?.querySelector('[data-slot=table-container]');
  useLayoutEffect(() => {
    if (!ready || !saved) return;
    body()?.scrollTo(0, saved.body);
    window.scrollTo(0, saved.page);
  }, [ready, saved]);
  useLayoutEffect(
    () => () => {
      const el = body();
      leaveGames(search, el ? { body: el.scrollTop, page: window.scrollY } : undefined);
    },
    [search],
  );
  const shown = useRef(search);
  useLayoutEffect(() => {
    if (shown.current === search) return;
    shown.current = search;
    const at = nav === 'POP' ? gamesScroll(search) : undefined;
    body()?.scrollTo(0, at?.body ?? 0);
    if (nav !== 'POP') window.scrollTo(0, 0);
  }, [search, nav]);
  return ref;
}

export default function Games() {
  const library = useGamesCount();
  const hasOwn = useHasOwnGames();
  const hasOther = useHasOtherClass();
  const platforms = usePlatforms();
  const [params, setParams] = useSearchParams();
  // every filter, the search and the page live in the URL (gamesFilter.ts)
  const { filter: asked, page: pageRaw } = readGamesUrl(params);
  const update = (change: Parameters<typeof writeGamesUrl>[1]) =>
    setParams(writeGamesUrl(params, change), { replace: true });
  const { timeClass: tc, result, platform, review: rv } = asked;
  const [q, setQ] = useSearchBox(asked.search, (search) => update({ search }));
  // phones fold the filter selects behind one button; wider screens always show them
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilters = filterCount(asked);
  const [pageSize, setPageSize] = usePageSize();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkFor, setBulkFor] = useState<string[] | null>(null);
  const [exporting, setExporting] = useState<string[] | null>(null);
  const [removing, setRemoving] = useState<string[] | null>(null);
  const bulk = useBulkReview();
  const navigate = useNavigate();
  const narrow = useNarrow();

  // one object per filter, so turning a page doesn't run the count again
  const filterKey = JSON.stringify(effectiveFilter(asked));
  const filter = useMemo(() => JSON.parse(filterKey) as GamesFilter, [filterKey]);

  // a selection only makes sense for the rows it was made on
  useEffect(() => setSelected(new Set()), [filterKey]);

  // The table reads one indexed page at a time (gamesQuery.ts); the library is never loaded whole. A search has to read
  // a row of every game: once, for the count and all pages. Until it has, the last list stays, marked as busy.
  const found = useLiveQuery(async () => ({ filter, ...(await findGames(filter)) }), [filter]);
  const total = found?.total;
  const busy = !!found && (found.filter !== filter || q !== asked.search);
  const page = total === undefined ? pageRaw : Math.min(pageRaw, Math.max(1, Math.ceil(total / pageSize)));
  const rows = useKept(
    useLiveQuery(
      async () => found && pageGames(found.filter, (page - 1) * pageSize, pageSize, found.ids),
      [found, page, pageSize],
    ),
  );

  const listRef = useListScroll(total !== undefined && rows !== undefined);

  // which rows of this page have a review, and which are waiting in a bulk run (a Set: the queue can hold 50k ids)
  const pageReviewed = useLiveQuery(
    async () =>
      new Set((await db.gameFacts.bulkGet((rows ?? []).map((g) => g.id))).filter((f) => f?.reviewed).map((f) => f!.id)),
    [rows],
  );
  const { method } = loadPrefs();
  const accuracy = useLiveQuery(() => accuraciesOf(rows ?? [], method), [rows, method]);
  const marks = useLiveQuery(() => marksOf(rows ?? []), [rows]);
  // the runner takes ids off the queue in place, so the length is what says it changed
  const queueLen = bulk.queue.length;
  const waiting = useMemo(() => new Set(queueLen ? bulk.queue : []), [bulk.queue, queueLen]);

  const count = total ?? 0;
  const selCount = selected.size;
  const reviewMatching = async () => {
    setBulkFor(await allGameIds(filter));
  };
  const reviewSelected = () => setBulkFor([...selected]);
  const exportMatching = async () => setExporting(await allGameIds(filter));
  const selectMatching = async () => setSelected(new Set(await allGameIds(filter)));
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
        accuracy,
        method,
        marks,
        waiting,
        active: bulk.active,
      }),
    [pageReviewed, accuracy, method, marks, waiting, bulk.active],
  );

  const which = count === library && count > 1 ? 'all' : count === 1 ? 'this' : 'these';
  const reviewWhat = count === 1 ? 'this game' : `${which} ${games_(count)}`;
  const clearFilters = () => {
    setQ('');
    update(NO_FILTER);
  };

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
      <>
        <PageHeader title={title} />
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
      </>
    );
  }

  const statusSelect = (
    <Select value={rv} onValueChange={(v) => update({ review: v as typeof rv })}>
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
    <div
      ref={listRef}
      // only in a window tall enough to leave the list some room; else the page scrolls
      className="flex flex-col gap-4 sm:[@media(min-height:600px)]:h-[calc(100dvh-6.125rem)] min-[60.0625rem]:[@media(min-height:600px)]:h-[calc(100dvh-2rem)]"
    >
      <PageHeader
        title={title}
        note={rv === 'todo' && `Losses in the ${QUEUE_DAYS} days before your newest game, with no engine review yet`}
        end={
          <>
            {count > 0 && (
              <Button
                variant="outline"
                className="w-9 px-0 max-sm:hidden"
                onClick={() => void exportMatching()}
                aria-label={`Export ${reviewWhat} as PGN`}
                title={`Export ${reviewWhat} as PGN`}
              >
                <Icon name="file" />
              </Button>
            )}
            {count > 0 && (
              <Button
                variant="outline"
                className="max-sm:hidden"
                onClick={() => void reviewMatching()}
                aria-label={`Review ${reviewWhat}`}
              >
                <Icon name="cpu" />
                Review {which} {count.toLocaleString()}
              </Button>
            )}
            <GetNewGames />
          </>
        }
      >
        {rv === 'todo' ? (
          statusSelect
        ) : (
          <>
            <div className="relative min-w-30 flex-1 sm:max-w-55">
              <Input
                placeholder="Search opponent or opening"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label="Search opponent or opening"
                className={cn('w-full', busy && 'pr-9')}
              />
              {busy && <Spinner className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground" />}
            </div>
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
              <Select value={tc} onValueChange={(v) => update({ timeClass: v as typeof tc })}>
                <SelectTrigger aria-label="Time control">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All time controls</SelectItem>
                  {TIME_CLASSES.filter((c) => c !== 'other' || hasOther || tc === 'other').map((c) => (
                    <SelectItem key={c} value={c}>
                      {c[0].toUpperCase() + c.slice(1)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={result} onValueChange={(v) => update({ result: v as typeof result })}>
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
              {(platform !== 'all' || (platforms && platforms.length > 1)) && (
                <Select value={platform} onValueChange={(v) => update({ platform: v as typeof platform })}>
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
              )}
              <MoreFilters filter={asked} onChange={update} className="max-sm:last:odd:col-span-2" />
            </div>
            <FilterChips filter={asked} onChange={update} />
          </>
        )}
      </PageHeader>
      {rv !== 'todo' && asked.opponent && <HeadToHead opponent={asked.opponent} platform={platform} />}
      {/* phones: the header row is hidden there, and the pages are counted only under the list */}
      {count > 0 && (
        <div className="-mt-1 flex flex-wrap items-center gap-x-4 text-sm sm:hidden">
          <span className="mr-auto text-muted-foreground tabular-nums">{games_(count)}</span>
          <Button variant="link" className="py-2.5" onClick={() => void selectMatching()}>
            Select all
          </Button>
          <Button
            variant="link"
            className="py-2.5"
            onClick={() => void reviewMatching()}
            aria-label={`Review ${reviewWhat}`}
          >
            Review {which}
          </Button>
          <Button
            variant="link"
            className="py-2.5"
            onClick={() => void exportMatching()}
            aria-label={`Export ${reviewWhat} as PGN`}
          >
            Export
          </Button>
        </div>
      )}
      <Card
        flush
        aria-busy={busy}
        className={cn('sm:flex sm:min-h-0 sm:flex-col', busy && 'opacity-60 transition-opacity delay-200')}
      >
        {count === 0 ? (
          rv !== 'todo' ? (
            <EmptyState
              title="No games match"
              actions={
                <Button variant="outline" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            >
              No game fits this search and these filters.
            </EmptyState>
          ) : hasOwn !== false ? (
            <EmptyState title="All caught up">No recent losses left to review.</EmptyState>
          ) : (
            <EmptyState
              title="None of your games are matched to you"
              actions={
                <Button asChild>
                  <Link to="/settings">Add usernames</Link>
                </Button>
              }
            >
              Add the names you play under, and your recent losses are listed here.
            </EmptyState>
          )
        ) : (
          <DataTable
            className="cards"
            // phones: each row is a card on one grid (pick | side | type | date | spacer | result, accuracy, status); a link covers the card
            rowClassName={() =>
              'max-sm:relative max-sm:grid-cols-[auto_auto_auto_auto_minmax(0,1fr)_auto] max-sm:items-center max-sm:gap-x-0 max-sm:gap-y-0.5 max-sm:px-4 max-sm:py-3'
            }
            scrollBody
            // tablets: the row opens the game, like the cards on phones (there a link covers each card)
            onRowClick={narrow ? (g) => void navigate(`/game/${g.id}/review`) : undefined}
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
                  update({ page: 1 });
                } else update({ page: next.pageIndex + 1 });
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
          {selCount < count && (
            // phones have the same link above the list
            <span className="max-sm:hidden">
              <Button variant="link" onClick={() => void selectMatching()}>
                Select all {count.toLocaleString()}
              </Button>
            </span>
          )}
          <Button
            variant="outline"
            className="rounded-full max-sm:w-9 max-sm:px-0"
            onClick={() => setExporting([...selected])}
            aria-label="Export the selected games as PGN"
            title="Export the selected games as PGN"
          >
            <Icon name="file" />
            <span className="max-sm:hidden">Export</span>
          </Button>
          <Button
            variant="danger"
            className="rounded-full max-sm:w-9 max-sm:px-0"
            onClick={() => setRemoving([...selected])}
            aria-label="Delete the selected games"
            title="Delete the selected games"
          >
            <Icon name="trash" />
            <span className="max-sm:hidden">Delete</span>
          </Button>
          <Button className="rounded-full" onClick={reviewSelected}>
            <Icon name="cpu" className="max-sm:hidden" />
            Review<span className="max-sm:hidden"> selected</span>
          </Button>
        </div>
      )}
      {bulkFor && (
        <BulkReviewDialog ids={bulkFor} onClose={() => setBulkFor(null)} onQueued={() => setSelected(new Set())} />
      )}
      {exporting && <ExportGamesDialog ids={exporting} onClose={() => setExporting(null)} />}
      {removing && (
        <RemoveGamesDialog ids={removing} onClose={() => setRemoving(null)} onDeleted={() => setSelected(new Set())} />
      )}
    </div>
  );
}
