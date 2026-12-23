import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tile } from '@/components/ui/tile';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { useGameFacts } from '../db/useGameFacts';
import { applyFilters, openingTree, timeClassesByCount, type Filters } from '../stats';
import { db } from '../db/schema';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { EmptyState, PageHeader } from '@/components/page-header';
import { cn } from '@/lib/utils';
import Icon from '../ui/Icon';
import { courseFamily, courseHref } from '../openings/courses';
import { familyOf, UNCLASSIFIED } from '../openings/detectOpening';
import { PLATFORM_LABEL } from '../ui/reviewQueue';

const int = (n: number) => n.toLocaleString();
const pct = (n: number) => `${n.toFixed(1)}%`;
const RESULT_LABEL = { win: 'Won', loss: 'Lost', draw: 'Drawn' } as const;

function lineText(moves: string[]): string {
  return moves.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(' ');
}

type Row = { eco: string; games: number; wins: number; losses: number; draws: number; winPct: number };

function Wdl({ o }: { o: Row }) {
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
  const [f, setF] = useState<Filters>({});
  const [open, setOpen] = useState<string | null>(null); // expanded family
  const [showAll, setShowAll] = useState(false); // a big library has hundreds of families: render the top ones first
  const picked = params.get('sel');
  const setSel = (name: string) => setParams({ sel: name }, { replace: true });

  const games = useMemo(() => applyFilters(all ?? [], f), [all, f]);
  const tree = useMemo(() => openingTree(games), [games]);
  // Nothing picked yet: the details start on the most played opening. With one column they stay hidden until a pick.
  const sel = picked ?? tree[0]?.name;
  const mine = useMemo(() => applyFilters(all ?? [], {}), [all]);
  const hasMine = mine.length > 0;
  const classes = useMemo(() => timeClassesByCount(mine), [mine]);

  // A family picked from search or the overview opens its variations.
  useEffect(() => {
    if (picked && tree.some((t) => t.name === picked)) setOpen(picked);
  }, [picked, tree]);
  // On a single-column layout the detail card sits above the list, so bring it into view when one is picked.
  useEffect(() => {
    if (picked && window.matchMedia('(max-width: 1180px)').matches) window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [picked]);

  const selGames = useMemo(
    () =>
      sel
        ? games
            .filter((g) => g.opening.name === sel || g.opening.family === sel)
            .sort((a, b) => b.playedAt.localeCompare(a.playedAt))
        : [],
    [games, sel],
  );
  const selRow: Row | undefined = useMemo(() => {
    if (!sel) return undefined;
    const fam = tree.find((t) => t.name === sel);
    return fam ?? tree.flatMap((t) => t.variations).find((v) => v.name === sel);
  }, [tree, sel]);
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
  const set = (k: keyof Filters, v: string) => setF((p) => ({ ...p, [k]: v || undefined }));

  const row = (name: string, o: Row, indent: boolean, toggle?: () => void) => (
    <tr
      key={`${indent ? 'v' : 'f'}:${name}`}
      className={cn('clickrow', sel === name && (picked ? 'sel' : 'min-[1181px]:[&>td]:bg-accent'))}
      onClick={() => setSel(name)}
    >
      <td className={cn('c-main', indent && 'pl-12')}>
        <span className="inline-flex items-center gap-1">
          {toggle ? (
            <Button
              variant="ghost"
              size="icon-xs"
              className="size-6 rounded-sm"
              aria-label={open === name ? 'Hide variations' : 'Show variations'}
              onClick={(e) => {
                e.stopPropagation();
                toggle();
              }}
            >
              <Icon name="chevron" size="sm" className={open === name ? 'rot' : undefined} />
            </Button>
          ) : (
            !indent && <span className="w-6" />
          )}
          {!indent && <span className="eco">{o.eco || '—'}</span>}
          <span className={indent ? 'font-normal' : 'font-medium'}>
            {indent ? name.split(':').slice(1).join(':').trim() || name : name}
          </span>
        </span>
      </td>
      <td className="c-meta">
        {int(o.games)}
        <span className="only-sm"> games</span>
      </td>
      <td className="hide-sm">
        <Wdl o={o} />
      </td>
      <td className={cn('c-end', o.winPct < 45 && 'text-destructive')}>{pct(o.winPct)}</td>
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
        <ButtonGroup aria-label="Colour">
          {(
            [
              ['both', 'Both colours'],
              ['white', 'As White'],
              ['black', 'As Black'],
            ] as const
          ).map(([v, l]) => (
            <ButtonGroupItem
              key={v}
              active={(f.color || 'both') === v}
              onClick={() => set('color', v === 'both' ? '' : v)}
            >
              {l}
            </ButtonGroupItem>
          ))}
        </ButtonGroup>
        <Select value={f.timeClass ?? 'all'} onValueChange={(v) => set('timeClass', v === 'all' ? '' : v)}>
          <SelectTrigger aria-label="Time control">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All time controls</SelectItem>
            {classes.map((c) => (
              <SelectItem key={c} value={c}>
                {c[0].toUpperCase() + c.slice(1)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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
                  <th>Win rate</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((fam) => [
                  row(
                    fam.name,
                    fam,
                    false,
                    fam.variations.length > 1 ? () => setOpen(open === fam.name ? null : fam.name) : undefined,
                  ),
                  ...(open === fam.name ? fam.variations.map((v) => row(v.name, v, true)) : []),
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
              <h2 className="text-lg">Pick an opening</h2>
              <p className="text-sm text-muted-foreground">
                See its moves, how you score with it and every game you played in it.
              </p>
            </div>
          ) : (
            <>
              <CardHeader className="items-start">
                <div>
                  <span className="eco">{selRow.eco || '—'}</span>
                  <h2 className="inline">{sel}</h2>
                </div>
                {sel && sel !== UNCLASSIFIED.family && (
                  <Button asChild variant="outline" size="sm" title="Study this opening's lines in the trainer">
                    <Link to={courseHref(sel, learnAt)}>
                      <Icon name="book" />
                      Learn
                    </Link>
                  </Button>
                )}
                <button className="only-narrow" onClick={() => setParams({}, { replace: true })}>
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
                  <small className="text-xs text-muted-foreground">Win rate</small>
                  <div className="big">{pct(selRow.winPct)}</div>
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
                        <td className="c-meta">
                          {new Date(g.playedAt).toLocaleDateString(undefined, {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </td>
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
