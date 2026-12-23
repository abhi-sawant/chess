import { Tile } from '@/components/ui/tile';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { retryGameFacts, useGameFacts, useGameFactsFailed } from '../db/useGameFacts';
import { dayLabel } from '../import/dates';
import { applyFilters, openingTree, type OpeningRow } from '../stats';
import { gamePoints, MIN_GAMES, openingPoints, preGameRatings } from '../stats/insights';
import { db } from '../db/schema';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Card, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { EmptyState, PageHeader } from '@/components/page-header';
import { cn } from '@/lib/utils';
import Icon from '../ui/Icon';
import { count_, diffTone, fmtDiff, games_ } from '../ui/format';
import { courseFamily, courseHref } from '../openings/courses';
import OpeningInsights from '../openings/OpeningInsights';
import LeftBook from '../positions/LeftBook';
import { familyOf, UNCLASSIFIED } from '../openings/family';
import { mostlyAs, playedCourses, sortOpenings, type OpeningSort } from '../openings/playedSide';
import { useGamesHref, useStatsFilters } from '../ui/filterStore';
import { GamesLink, WdlLinks } from '../ui/GamesLink';
import { LoadingStats } from '../ui/LoadingStats';
import { PLATFORM_LABEL } from '../ui/reviewQueue';
import { StatsFilterControls } from '../ui/StatsFilters';

const int = (n: number) => n.toLocaleString();
const pct = (n: number) => `${n.toFixed(1)}%`;
/** Games of an opening listed at a time. */
const GAMES_PAGE = 50;
const RESULT_LABEL = { win: 'Won', loss: 'Lost', draw: 'Drawn' } as const;

function lineText(moves: string[]): string {
  return moves.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(' ');
}

/** Wide enough for the list and the details side by side. Keep it equal to the 1181px classes below. */
const twoColumns = () => window.matchMedia('(min-width: 1181px)').matches;

function Wdl({ o }: { o: OpeningRow }) {
  const w = (n: number) => `${o.games ? (n / o.games) * 100 : 0}%`;
  return (
    <span className="wdlbar" title={`${o.wins} won · ${o.draws} drawn · ${o.losses} lost`}>
      <i style={{ width: w(o.wins), background: 'var(--ok)' }} />
      <i style={{ width: w(o.draws), background: 'var(--draw)' }} />
      <i style={{ width: w(o.losses), background: 'var(--bad)' }} />
    </span>
  );
}

const FAMILY_LIMIT = 60;
const SORTS = [
  { k: 'games', label: 'Games' },
  { k: 'score', label: 'Score' },
  { k: 'points', label: 'Points ±' },
] as const;
/** The results bar: left out on a phone, and where the list beside the details has no room for it. */
const BAR = 'max-[641px]:hidden min-[1181px]:max-[1380px]:hidden';
const POINTS = "Points won or lost against what your opponents' ratings and your usual score with that colour predict";

const Arrow = ({ up }: { up: boolean }) => (
  <Icon name="chevron" size="sm" className={up ? '-rotate-90' : 'rotate-90'} />
);

export default function Openings() {
  const all = useGameFacts();
  const failed = useGameFactsFailed();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const navType: string = useNavigationType();
  /** how many details were opened from the list in a row (history entries), on a single-column layout */
  const depth = (useLocation().state as { depth?: number } | null)?.depth ?? 0;
  const { f, filtered, reset } = useStatsFilters();
  const gamesOf = useGamesHref();
  const [open, setOpen] = useState<string | null>(null); // expanded family
  // in the address, so that Back brings the order back; ?up=1 is lowest first
  const sort: OpeningSort = SORTS.find((s) => s.k === params.get('sort'))?.k ?? 'games';
  const up = params.get('up') === '1';
  const sortBy = (k: OpeningSort) =>
    setParams(
      (p) => {
        if (k === 'games') p.delete('sort');
        else p.set('sort', k);
        // the openings that cost the most points are the ones to look at first
        if (k === sort ? !up : k === 'points') p.set('up', '1');
        else p.delete('up');
        return p;
      },
      { replace: true, state: { depth } },
    );
  const [showAll, setShowAll] = useState(false); // a big library has hundreds of families: render the top ones first
  const picked = params.get('sel');
  /** only the games of the line with exactly this name, not of the whole family it is named like */
  const ownLine = !!picked && params.get('only') === 'line';
  const hrefOf = (name: string, line: boolean) => {
    const p = new URLSearchParams(params);
    p.set('sel', name);
    if (line) p.set('only', 'line');
    else p.delete('only');
    return `?${p}`;
  };
  const showList = () => {
    if (depth) return void navigate(-depth);
    setParams(
      (p) => {
        p.delete('sel');
        p.delete('only');
        return p;
      },
      { replace: true },
    );
  };

  const mine = useMemo(() => applyFilters(all ?? [], {}), [all]);
  // with the ratings from before each game, which the points are worked out from
  const pre = useMemo(() => preGameRatings(mine), [mine]);
  const games = useMemo(() => applyFilters(pre, f), [pre, f]);
  const tree = useMemo(() => openingTree(games), [games]);
  const byGame = useMemo(() => gamePoints(games), [games]);
  const points = useMemo(() => openingPoints(games, byGame), [games, byGame]);
  // Nothing picked yet: the details start on the most played opening. With one column they stay hidden until a pick.
  const sel = picked ?? tree[0]?.name;
  const hasMine = mine.length > 0;

  // A family or a variation picked from search or the overview shows the variations of the family.
  const pickedFamily = useMemo(
    () => (tree.find((t) => t.name === picked) ?? tree.find((t) => t.variations.some((v) => v.name === picked)))?.name,
    [picked, tree],
  );
  useEffect(() => {
    if (pickedFamily) setOpen(pickedFamily);
  }, [pickedFamily]);
  // Beside the list, a pick from search or the overview scrolls the list to its row.
  const list = useRef<HTMLTableSectionElement>(null);
  const variation = !!picked && picked !== pickedFamily;
  /** the pick already scrolled to: unfolding another family leaves the list where it is */
  const scrolledTo = useRef<string | null>(null);
  useEffect(() => {
    if (picked !== scrolledTo.current) scrolledTo.current = null;
    // a variation's row is there once its family has unfolded
    if (!pickedFamily || picked === scrolledTo.current || !twoColumns() || (variation && open !== pickedFamily)) return;
    scrolledTo.current = picked;
    list.current?.querySelector('[aria-current]')?.closest('tr')?.scrollIntoView({ block: 'nearest' });
  }, [picked, pickedFamily, variation, open]);
  // On a single-column layout the detail card sits above the list, so bring it into view when one is picked.
  // Going back restores the position by itself (ui/scrollMemory.ts).
  useEffect(() => {
    if (picked && navType !== 'POP' && !twoColumns()) window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [picked, ownLine, navType]);

  const family = ownLine ? undefined : tree.find((t) => t.name === sel);
  const selGames = useMemo(
    () =>
      sel
        ? games
            .filter((g) => g.opening.name === sel || (!ownLine && g.opening.family === sel))
            .sort((a, b) => b.playedAt.localeCompare(a.playedAt))
        : [],
    [games, sel, ownLine],
  );
  // how far the games of one opening are listed: another opening starts at the first page again
  const [listed, setListed] = useState({ of: '', n: GAMES_PAGE });
  const gamesShown = listed.of === sel ? listed.n : GAMES_PAGE;
  const selRow: OpeningRow | undefined = family ?? tree.flatMap((t) => t.variations).find((v) => v.name === sel);
  /** what the Games list needs to show the same games */
  const selFilter = family ? { opening: sel } : { variation: sel };
  const exampleId = (selGames.find((g) => g.opening.name === sel) ?? selGames[0])?.id;
  // only this one game is loaded in full, for the opening's move list
  const example = useLiveQuery(async () => (exampleId ? await db.games.get(exampleId) : undefined), [exampleId]);

  // a variation opens in the trainer at its own position, by the example game's moves
  const learnAt =
    sel && sel !== courseFamily(familyOf(sel)) && example?.opening.name === sel
      ? example.moves.slice(0, example.opening.plies)
      : undefined;

  const as = mostlyAs(playedCourses(selGames).values().next().value);

  if (!all)
    return (
      <>
        <PageHeader title="Openings" />
        <LoadingStats failed={failed} retry={retryGameFacts} />
      </>
    );
  if (!hasMine) {
    return (
      <>
        <PageHeader title="Openings" />
        <Card role="region" className="p-0 max-sm:p-0">
          <EmptyState
            title="No openings to explore yet"
            className="max-sm:p-4"
            actions={
              <>
                <Button asChild>
                  <Link to="/import">
                    <Icon name="import" />
                    Import games
                  </Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to="/settings">Settings</Link>
                </Button>
              </>
            }
          >
            Import games and add your username in Settings so your side of each game is known.
          </EmptyState>
        </Card>
      </>
    );
  }
  const sorted = sortOpenings(
    tree.map((t) => ({ ...t, points: points.family.get(t.name) })),
    sort,
    up,
    MIN_GAMES,
  );
  const shown = showAll ? sorted : sorted.filter((t, i) => i < FAMILY_LIMIT || t.name === open || t.name === sel);

  // `own`: the family's own line, among its variations under the same name
  const row = (name: string, o: OpeningRow, indent: boolean, own = false, toggle?: () => void) => {
    const pts = (indent ? points.line : points.family).get(name);
    // a phone shows one figure: the one the list is sorted by
    const phonePoints = sort === 'points';
    return (
      <tr
        key={`${indent ? 'v' : 'f'}:${name}`}
        className={cn(
          // the margin keeps it clear of the sticky header when it is scrolled to
          'clickrow relative scroll-mt-10',
          // too few games to say much, as on Insights
          o.games < MIN_GAMES && '*:text-muted-foreground',
          sel === name && !!family === !indent && (picked ? 'sel' : 'min-[1181px]:[&>td]:bg-accent'),
        )}
      >
        <td className={cn('c-main', indent && 'pl-12')}>
          <span className="inline-flex items-center gap-1">
            {toggle ? (
              <Button
                variant="ghost"
                size="icon-xs"
                className="relative z-1 size-6 rounded-sm"
                aria-label={`Variations of ${name}`}
                aria-expanded={open === name}
                onClick={toggle}
              >
                <Icon name="chevron" size="sm" className={open === name ? 'rot' : undefined} />
              </Button>
            ) : (
              !indent && <span className="w-6" />
            )}
            {!indent && <span className="eco">{o.eco || '–'}</span>}
            {/* stretched over the row, so the whole row opens the opening and it works like any link */}
            <Link
              to={hrefOf(name, own)}
              aria-current={(sel === name && !!family === !indent) || undefined}
              className={cn(
                o.games >= MIN_GAMES && 'text-foreground',
                'text-inherit no-underline after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring',
                indent ? 'font-normal' : 'font-medium',
              )}
              onClick={(e) => {
                if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                // Back closes the details in one column, and goes to the opening before it in two
                void navigate(hrefOf(name, own), { state: { depth: depth + 1 } });
              }}
            >
              {own ? 'No named variation' : indent ? name.split(':').slice(1).join(':').trim() || name : name}
            </Link>
          </span>
        </td>
        <td className="c-meta">
          {int(o.games)}
          <span className="only-sm"> {o.games === 1 ? 'game' : 'games'}</span>
        </td>
        <td className={BAR}>
          <Wdl o={o} />
        </td>
        <td
          className={cn(
            phonePoints ? 'max-[641px]:hidden' : 'c-end',
            o.games >= MIN_GAMES && o.scorePct < 45 && 'text-destructive',
          )}
        >
          {pct(o.scorePct)}
        </td>
        <td className={cn(phonePoints ? 'c-end' : 'max-[641px]:hidden', o.games >= MIN_GAMES && diffTone(pts))}>
          {pts === undefined ? '–' : fmtDiff(pts)}
        </td>
      </tr>
    );
  };

  const sortHead = (k: OpeningSort, title?: string) => (
    <th title={title} aria-sort={sort !== k ? undefined : up ? 'ascending' : 'descending'}>
      <button
        className="inline-flex cursor-pointer items-center gap-0.5 -my-1 border-0 bg-transparent px-0 py-1 text-inherit uppercase hover:text-foreground [font:inherit] [letter-spacing:inherit]"
        onClick={() => sortBy(k)}
      >
        {SORTS.find((s) => s.k === k)!.label}
        {sort === k && <Arrow up={up} />}
      </button>
    </th>
  );

  return (
    <>
      <PageHeader
        title="Openings"
        end={
          <span
            className="text-xs text-muted-foreground min-[961px]:max-[1180px]:hidden"
            title="Named from the positions you reached, so transpositions land in the right place"
          >
            {games_(games.length)} · {count_(tree.length, 'opening family', 'opening families')}
          </span>
        }
      >
        <StatsFilterControls mine={mine} carry={false} />
      </PageHeader>

      {/* Two columns fill the window and scroll on their own (5.5rem: page padding, header row and gap). */}
      <div
        className={cn(
          'ov-r3 min-[1181px]:h-[calc(100vh-5.5rem)] min-[1181px]:min-h-110 min-[1181px]:grid-rows-[minmax(0,1fr)]',
          picked && 'has-sel',
        )}
      >
        <Card flush className="min-[1181px]:flex min-[1181px]:flex-col">
          {/* the phone cards have no header to sort by */}
          <div className="flex items-center gap-2 px-4 pt-3 text-xs text-muted-foreground min-[641px]:hidden">
            Sort by
            <ButtonGroup aria-label="Sort by">
              {SORTS.map((s) => (
                <ButtonGroupItem key={s.k} active={sort === s.k} onClick={() => sortBy(s.k)}>
                  {s.label}
                  {sort === s.k && <Arrow up={up} />}
                </ButtonGroupItem>
              ))}
            </ButtonGroup>
          </div>
          <div className="tw min-[1181px]:min-h-0 min-[1181px]:overflow-y-auto min-[1181px]:[&_th]:sticky min-[1181px]:[&_th]:top-0 min-[1181px]:[&_th]:z-1 min-[1181px]:[&_th]:bg-card">
            <table className="cards">
              <thead>
                <tr>
                  <th>Opening</th>
                  {sortHead('games')}
                  <th className={BAR}>Won · drawn · lost</th>
                  {sortHead('score', `A draw counts half. Openings with fewer than ${MIN_GAMES} games come last.`)}
                  {sortHead('points', `${POINTS}. Openings with fewer than ${MIN_GAMES} games come last.`)}
                </tr>
              </thead>
              <tbody ref={list}>
                {shown.map((fam) => [
                  row(
                    fam.name,
                    fam,
                    false,
                    false,
                    fam.variations.length > 1 ? () => setOpen(open === fam.name ? null : fam.name) : undefined,
                  ),
                  ...(open === fam.name ? fam.variations.map((v) => row(v.name, v, true, v.name === fam.name)) : []),
                ])}
              </tbody>
            </table>
          </div>
          {tree.length > shown.length && (
            <div className="flex flex-wrap items-center justify-center gap-2.5 p-3">
              <Button variant="outline" onClick={() => setShowAll(true)}>
                Show all {int(tree.length)} families
              </Button>
            </div>
          )}
        </Card>

        {/* keyed: another opening starts at the top again */}
        <Card
          key={`${sel}${ownLine}`}
          className="opening-detail min-[1181px]:static min-[1181px]:self-stretch min-[1181px]:overflow-y-auto"
        >
          {!sel || !selRow ? (
            <div className="px-2 py-10 text-center">
              <Tile size="lg" tone="soft" className="mx-auto mb-3">
                <Icon name="openings" />
              </Tile>
              <h2 className="text-lg">{picked ? `No games in ${picked}` : 'No games match'}</h2>
              <p className="text-sm text-muted-foreground">
                {filtered ? 'None of your games match these filters.' : 'You have not played it.'}
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                {filtered && (
                  <Button variant="outline" onClick={reset}>
                    Clear filters
                  </Button>
                )}
                {picked && (
                  <button className="only-narrow" onClick={showList}>
                    <Icon name="chevron" size="sm" className="rot-back" />
                    All openings
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <CardHeader className="items-start">
                <div>
                  <span className="eco">{selRow.eco || '–'}</span>
                  <h2 className="inline">{sel}</h2>
                  {ownLine && tree.some((t) => t.name === sel) && (
                    <p className="text-xs">Only the games that reached no named variation</p>
                  )}
                </div>
                {sel && sel !== UNCLASSIFIED.family && (
                  <Button asChild variant="outline" size="sm" title="Study this opening's lines in the trainer">
                    <Link to={courseHref(sel, learnAt, as)}>
                      <Icon name="book" />
                      Learn
                    </Link>
                  </Button>
                )}
                <button className="only-narrow" onClick={showList}>
                  <Icon name="chevron" size="sm" className="rot-back" />
                  All openings
                </button>
              </CardHeader>
              {example && (
                <p className="line-moves rounded-lg bg-muted px-3 py-2.5">
                  {lineText(example.moves.slice(0, example.opening.plies))}
                </p>
              )}
              <div className="stat3 grid-cols-[auto_auto_auto] gap-2 min-[961px]:max-[60rem]:grid-cols-1 [&>div]:px-2.5">
                <div>
                  <small className="text-xs text-muted-foreground">Games</small>
                  <div className="big">
                    <GamesLink n={selRow.games} to={gamesOf(selFilter)} />
                  </div>
                </div>
                <div>
                  <small className="text-xs text-muted-foreground" title="A draw counts half">
                    Score
                  </small>
                  <div className="big">{pct(selRow.scorePct)}</div>
                </div>
                <div>
                  <small className="text-xs text-muted-foreground">W · D · L</small>
                  <div className="mt-2 font-semibold whitespace-nowrap">
                    <WdlLinks of={selRow} letters={false} hrefOf={(result) => gamesOf({ ...selFilter, result })} />
                  </div>
                </div>
              </div>
              <OpeningInsights games={games} own={selGames} points={byGame} />
              <LeftBook own={selGames} />
              <div className="mt-5 mb-1.5 flex items-baseline justify-between gap-2.5">
                <p className="text-sm text-muted-foreground">Newest first</p>
                <Link to={gamesOf(selFilter)} className="link">
                  See all in Games
                </Link>
              </div>
              <div className="tw max-h-105 overflow-y-auto min-[1181px]:max-h-none min-[1181px]:overflow-y-visible">
                <table className="cards">
                  <thead>
                    <tr>
                      <th>Opponent</th>
                      <th className="left">Result</th>
                      <th>Date</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {selGames.slice(0, gamesShown).map((g) => (
                      <tr key={g.id}>
                        <td className="c-main">
                          {/* the square stays beside a name that takes two lines */}
                          <span className="flex items-baseline">
                            <i className={`side shrink-0${g.myColor === 'black' ? ' b' : ''}`} />
                            <span className="min-w-0 wrap-anywhere">
                              {g.opponent}
                              <span className="text-xs text-muted-foreground"> · {PLATFORM_LABEL[g.platform]}</span>
                            </span>
                          </span>
                        </td>
                        <td className="left c-end">
                          {g.myResult && <Badge variant={g.myResult}>{RESULT_LABEL[g.myResult]}</Badge>}
                        </td>
                        <td className="c-meta">{dayLabel(g)}</td>
                        <td className="c-act">
                          <Link to={`/game/${g.id}/review`} className="link">
                            {g.reviewed ? 'Open' : 'Review'}
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {selGames.length > gamesShown && (
                  <div className="py-3 text-center">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setListed({ of: sel ?? '', n: gamesShown + GAMES_PAGE })}
                    >
                      Show more ({(selGames.length - gamesShown).toLocaleString()} left)
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </Card>
      </div>
    </>
  );
}
