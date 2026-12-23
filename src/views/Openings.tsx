import { Tile } from '@/components/ui/tile';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { useGameFacts } from '../db/useGameFacts';
import { dayLabel } from '../import/dates';
import { applyFilters, openingTree, type OpeningRow } from '../stats';
import { MIN_GAMES } from '../stats/insights';
import { db } from '../db/schema';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { EmptyState, PageHeader } from '@/components/page-header';
import { cn } from '@/lib/utils';
import Icon from '../ui/Icon';
import { courseFamily, courseHref } from '../openings/courses';
import { familyOf, UNCLASSIFIED } from '../openings/family';
import { useStatsFilters } from '../ui/filterStore';
import { PLATFORM_LABEL } from '../ui/reviewQueue';
import { StatsFilterControls } from '../ui/StatsFilters';

const int = (n: number) => n.toLocaleString();
const pct = (n: number) => `${n.toFixed(1)}%`;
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

export default function Openings() {
  const all = useGameFacts();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const navType: string = useNavigationType();
  /** how many details were opened from the list in a row (history entries), on a single-column layout */
  const depth = (useLocation().state as { depth?: number } | null)?.depth ?? 0;
  const { f, filtered, reset } = useStatsFilters();
  const [open, setOpen] = useState<string | null>(null); // expanded family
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

  const games = useMemo(() => applyFilters(all ?? [], f), [all, f]);
  const tree = useMemo(() => openingTree(games), [games]);
  // Nothing picked yet: the details start on the most played opening. With one column they stay hidden until a pick.
  const sel = picked ?? tree[0]?.name;
  const mine = useMemo(() => applyFilters(all ?? [], {}), [all]);
  const hasMine = mine.length > 0;

  // A family or a variation picked from search or the overview shows the variations of the family.
  const pickedFamily = useMemo(
    () => (tree.find((t) => t.name === picked) ?? tree.find((t) => t.variations.some((v) => v.name === picked)))?.name,
    [picked, tree],
  );
  useEffect(() => {
    if (pickedFamily) setOpen(pickedFamily);
  }, [pickedFamily]);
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
  const selRow: OpeningRow | undefined = family ?? tree.flatMap((t) => t.variations).find((v) => v.name === sel);
  const exampleId = (selGames.find((g) => g.opening.name === sel) ?? selGames[0])?.id;
  // only this one game is loaded in full, for the opening's move list
  const example = useLiveQuery(async () => (exampleId ? await db.games.get(exampleId) : undefined), [exampleId]);

  // a variation opens in the trainer at its own position, by the example game's moves
  const learnAt =
    sel && sel !== courseFamily(familyOf(sel)) && example?.opening.name === sel
      ? example.moves.slice(0, example.opening.plies)
      : undefined;

  if (!all)
    return (
      <>
        <PageHeader title="Openings" />
        <p className="text-sm text-muted-foreground">Loading…</p>
      </>
    );
  if (!hasMine) {
    return (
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
    );
  }
  const shown = showAll ? tree : tree.filter((t, i) => i < FAMILY_LIMIT || t.name === open || t.name === sel);

  // `own`: the family's own line, among its variations under the same name
  const row = (name: string, o: OpeningRow, indent: boolean, own = false, toggle?: () => void) => (
    <tr
      key={`${indent ? 'v' : 'f'}:${name}`}
      className={cn(
        'clickrow relative',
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
          {!indent && <span className="eco">{o.eco || '—'}</span>}
          {/* stretched over the row, so the whole row opens the opening and it works like any link */}
          <Link
            to={hrefOf(name, own)}
            aria-current={(sel === name && !!family === !indent) || undefined}
            className={cn(
              'text-foreground no-underline after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring',
              indent ? 'font-normal' : 'font-medium',
            )}
            onClick={(e) => {
              if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              // in one column the details are a screen of their own: Back closes them
              if (twoColumns()) void navigate(hrefOf(name, own), { replace: true });
              else void navigate(hrefOf(name, own), { state: { depth: depth + 1 } });
            }}
          >
            {own ? 'No named variation' : indent ? name.split(':').slice(1).join(':').trim() || name : name}
          </Link>
        </span>
      </td>
      <td className="c-meta">
        {int(o.games)}
        <span className="only-sm"> games</span>
      </td>
      <td className="hide-sm">
        <Wdl o={o} />
      </td>
      <td className={cn('c-end', o.games >= MIN_GAMES && o.scorePct < 45 && 'text-destructive')}>{pct(o.scorePct)}</td>
    </tr>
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
            {int(games.length)} games · {int(tree.length)} opening families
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
          <div className="tw min-[1181px]:min-h-0 min-[1181px]:overflow-y-auto min-[1181px]:[&_th]:sticky min-[1181px]:[&_th]:top-0 min-[1181px]:[&_th]:z-1 min-[1181px]:[&_th]:bg-card">
            <table className="cards">
              <thead>
                <tr>
                  <th>Opening</th>
                  <th>Games</th>
                  <th className="hide-sm">Won · drawn · lost</th>
                  <th title="A draw counts half">Score</th>
                </tr>
              </thead>
              <tbody>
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

        <Card className="opening-detail min-[1181px]:static min-[1181px]:flex min-[1181px]:flex-col min-[1181px]:self-stretch">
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
                  <span className="eco">{selRow.eco || '—'}</span>
                  <h2 className="inline">{sel}</h2>
                  {ownLine && tree.some((t) => t.name === sel) && (
                    <p className="text-xs">Only the games that reached no named variation</p>
                  )}
                </div>
                {sel && sel !== UNCLASSIFIED.family && (
                  <Button asChild variant="outline" size="sm" title="Study this opening's lines in the trainer">
                    <Link to={courseHref(sel, learnAt)}>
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
              <div className="stat3 grid-cols-[auto_auto_auto] gap-2 [&>div]:px-2.5">
                <div>
                  <small className="text-xs text-muted-foreground">Games</small>
                  <div className="big">{int(selRow.games)}</div>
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
                    {selRow.wins} · {selRow.draws} · {selRow.losses}
                  </div>
                </div>
              </div>
              <p className="mb-1.5 text-sm text-muted-foreground">Newest first, up to 50 games.</p>
              <div className="tw max-h-105 overflow-y-auto min-[1181px]:max-h-none min-[1181px]:min-h-0 min-[1181px]:[&_th]:sticky min-[1181px]:[&_th]:top-0 min-[1181px]:[&_th]:z-1 min-[1181px]:[&_th]:bg-card">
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
                    {selGames.slice(0, 50).map((g) => (
                      <tr key={g.id}>
                        <td className="c-main wrap-anywhere">
                          <i className={`side${g.myColor === 'black' ? ' b' : ''}`} />
                          {g.opponent}
                          <span className="text-xs text-muted-foreground"> · {PLATFORM_LABEL[g.platform]}</span>
                        </td>
                        <td className="left c-end">
                          {g.myResult && <Badge variant={g.myResult}>{RESULT_LABEL[g.myResult]}</Badge>}
                        </td>
                        <td className="c-meta">{dayLabel(g)}</td>
                        <td className="c-act">
                          <Link to={`/game/${g.id}/review`} className="link">
                            Review
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      </div>
    </>
  );
}
