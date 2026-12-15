import { ChipSelect } from '@/components/ui/chip';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Game, type Platform, type TimeClass } from '../db/schema';
import BulkReviewDialog from '../review/BulkReviewDialog';
import { useBulkReview } from '../review/bulkReview';
import { allGameIds, countGames, pageGames, useGamesCount, type GamesFilter } from '../gamesQuery';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { EmptyState, PageHeader } from '@/components/page-header';
import Icon from '../ui/Icon';
import Pagination from '../ui/Pagination';
import { usePageSize } from '../ui/pageSize';
import { PLATFORM_LABEL, QUEUE_DAYS } from '../ui/reviewQueue';

const SEARCH_DELAY = 250;
const CLASSES: Array<TimeClass | 'all'> = ['all', 'bullet', 'blitz', 'rapid', 'classical', 'daily'];
const RESULT_LABEL = { win: 'Won', loss: 'Lost', draw: 'Drawn' } as const;
type ReviewFilter = 'all' | 'reviewed' | 'unreviewed' | 'todo';

/** Holds the last loaded value while a live query re-runs, so changing a filter doesn't blank the page. */
function useKept<T>(value: T | undefined): T | undefined {
  const [kept, setKept] = useState(value);
  if (value !== undefined && value !== kept) setKept(value);
  return value ?? kept;
}

/** The user's stored accuracy for a reviewed game. */
function Accuracy({ game }: { game: Game }) {
  const acc = useLiveQuery(
    async () => (await db.reviews.get(game.id))?.accuracy?.[game.myColor === 'black' ? 'black' : 'white'],
    [game.id, game.myColor],
  );
  return acc === undefined || !game.myColor ? <>–</> : <b className="font-semibold">{acc.toFixed(1)}</b>;
}

export default function Games() {
  const library = useGamesCount();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [dq, setDq] = useState(q); // the search the queries use, debounced so typing doesn't scan the library
  const [tc, setTc] = useState<TimeClass | 'all'>('all');
  const [result, setResult] = useState<'all' | 'win' | 'loss' | 'draw'>('all');
  const [platform, setPlatform] = useState<Platform | 'all'>('all');
  const rv = (params.get('review') as ReviewFilter | null) ?? 'all';
  const [pageSize, setPageSize] = usePageSize();
  const [pageRaw, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selecting, setSelecting] = useState(false);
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
  const allOn = count > 0 && selCount === count;
  const selectAll = async () => {
    if (allOn) return setSelected(new Set());
    setSelecting(true);
    try {
      setSelected(new Set(await allGameIds(filter)));
    } finally {
      setSelecting(false);
    }
  };
  const reviewMatching = async () => {
    setBulkFor(await allGameIds(filter));
  };
  const reviewSelected = async () => {
    setBulkFor([...selected]);
  };
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  if (library === undefined || total === undefined || rows === undefined)
    return <p className="text-sm text-muted-foreground">Loading…</p>;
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

  return (
    <>
      <PageHeader
        title={rv === 'todo' ? 'To review' : 'Games'}
        sub={
          rv === 'todo'
            ? `Losses from the last ${QUEUE_DAYS} days that have no engine review yet`
            : 'Every game in your library, newest first'
        }
      >
        {count > 0 && (
          <Button variant="outline" onClick={() => void reviewMatching()}>
            <Icon name="cpu" />
            Review {count === library ? 'all' : 'these'} {count.toLocaleString()}
          </Button>
        )}
        <ToggleGroup
          type="single"
          value={rv}
          onValueChange={(v) => v && setRv(v as typeof rv)}
          role="group"
          aria-label="Review status"
        >
          {(
            [
              ['all', 'All'],
              ['todo', 'To review'],
              ['reviewed', 'Reviewed'],
              ['unreviewed', 'Not reviewed'],
            ] as const
          ).map(([k, l]) => (
            <ToggleGroupItem key={k} value={k}>
              {l}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </PageHeader>
      {rv !== 'todo' && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            placeholder="Search opponent or opening"
            value={q}
            className="h-8 w-65 rounded-full"
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            aria-label="Search opponent or opening"
          />
          <ChipSelect
            on={!!(tc !== 'all')}
            value={tc}
            onChange={(e) => {
              setTc(e.target.value as TimeClass | 'all');
              setPage(1);
            }}
            aria-label="Time control"
          >
            {CLASSES.map((c) => (
              <option key={c} value={c}>
                {c === 'all' ? 'All time controls' : c[0].toUpperCase() + c.slice(1)}
              </option>
            ))}
          </ChipSelect>
          <ChipSelect
            on={!!(result !== 'all')}
            value={result}
            onChange={(e) => {
              setResult(e.target.value as typeof result);
              setPage(1);
            }}
            aria-label="Result"
          >
            <option value="all">All results</option>
            <option value="win">Wins</option>
            <option value="loss">Losses</option>
            <option value="draw">Draws</option>
          </ChipSelect>
          <ChipSelect
            on={!!(platform !== 'all')}
            value={platform}
            onChange={(e) => {
              setPlatform(e.target.value as Platform | 'all');
              setPage(1);
            }}
            aria-label="Platform"
          >
            <option value="all">All platforms</option>
            {(Object.keys(PLATFORM_LABEL) as Platform[]).map((p) => (
              <option key={p} value={p}>
                {PLATFORM_LABEL[p]}
              </option>
            ))}
          </ChipSelect>
          <span className="ml-auto text-xs text-muted-foreground">{count.toLocaleString()} games</span>
        </div>
      )}
      <Card flush>
        {count === 0 ? (
          <EmptyState title={rv === 'todo' ? 'All caught up' : 'No games match'}>
            {rv === 'todo' ? 'Every recent loss has a review.' : 'Clear the search or pick another filter.'}
          </EmptyState>
        ) : (
          <div className="tw">
            <table className="cards pick">
              <thead>
                <tr>
                  <th className="selcol">
                    <Checkbox
                      checked={allOn ? true : selCount > 0 ? 'indeterminate' : false}
                      aria-label={`Select all ${count} games`}
                      disabled={selecting}
                      onCheckedChange={() => void selectAll()}
                    />
                  </th>
                  <th className="left">Opponent</th>
                  <th className="left">Opening</th>
                  <th className="left">Side</th>
                  <th className="left">Result</th>
                  <th>Accuracy</th>
                  <th className="left hide-sm hide-md">Type</th>
                  <th>Date</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((g) => {
                  const done = !!pageReviewed?.has(g.id);
                  const act = bulk.active[g.id];
                  const queued = !act && waiting.has(g.id);
                  const on = selected.has(g.id);
                  return (
                    <tr key={g.id} className={`hover${on ? ' sel' : ''}`}>
                      <td className="selcol c-pick">
                        <Checkbox
                          className="max-sm:size-5.5"
                          checked={on}
                          onCheckedChange={() => toggle(g.id)}
                          aria-label={`Select ${g.opponent ? `game vs ${g.opponent}` : `${g.white} vs ${g.black}`}`}
                        />
                      </td>
                      <td className="left c-main">
                        <b className="font-semibold">{g.opponent ?? `${g.white} vs ${g.black}`}</b>
                        <div className="text-xs text-muted-foreground">
                          {g.oppRating ?? ''}
                          {g.oppRating ? ' · ' : ''}
                          {PLATFORM_LABEL[g.platform]}
                        </div>
                      </td>
                      <td className="left c-meta max-w-80 whitespace-normal">{g.opening.name}</td>
                      <td className="left c-meta c-side">
                        {g.myColor ? (
                          <>
                            <i className={`side${g.myColor === 'black' ? ' b' : ''}`} />
                            {g.myColor === 'white' ? 'White' : 'Black'}
                          </>
                        ) : (
                          '–'
                        )}
                      </td>
                      <td className="left c-end">
                        {g.myResult ? <Badge variant={g.myResult}>{RESULT_LABEL[g.myResult]}</Badge> : g.result}
                      </td>
                      <td className="c-meta" data-label="Accuracy">
                        {done ? <Accuracy game={g} /> : '–'}
                      </td>
                      <td className="left hide-sm hide-md c-meta capitalize">{g.timeClass}</td>
                      <td className="c-meta c-date">
                        {new Date(g.playedAt).toLocaleDateString(undefined, {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                      <td className="c-act">
                        <Button
                          asChild
                          variant={done || act || queued ? 'outline' : 'default'}
                          className="h-8 max-sm:w-full"
                        >
                          <Link to={`/game/${g.id}/review`}>
                            {act
                              ? `Reviewing ${Math.round((act[0] / Math.max(1, act[1])) * 100)}%`
                              : queued
                                ? 'Queued'
                                : done
                                  ? 'Open review'
                                  : 'Review'}
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {count > 0 && (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={count}
            onPage={setPage}
            onPageSize={(n) => {
              setPageSize(n);
              setPage(1);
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
    </>
  );
}
