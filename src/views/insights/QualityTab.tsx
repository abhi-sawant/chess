import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/page-header';
import { cn } from '@/lib/utils';
import { TrendChart, TrendKey, type TrendLine } from '../../charts/TrendChart';
import type { GameFact } from '../../db/gameFacts';
import { retryReviewFacts, useReviewFacts, useReviewFactsFailed } from '../../db/useReviewFacts';
import { loadPrefs } from '../../engine/prefs';
import { dayLabel } from '../../import/dates';
import BulkReviewDialog from '../../review/BulkReviewDialog';
import MethodPicker from '../../review/MethodPicker';
import { formatAccuracy } from '../../review/methods';
import { change } from '../../stats/compare';
import { MIN_GAMES } from '../../stats/insights';
import {
  accuracyByMonth,
  accuracyByResult,
  balancedSample,
  conversion,
  joinReviews,
  openingOutcomes,
  phaseStats,
  qualitySummary,
  reviewBias,
  thrownGames,
  weakestPhase,
  type MyReview,
} from '../../stats/reviewInsights';
import { previousName, useGamesHref, useStatsFilters, writeStatsUrl } from '../../ui/filterStore';
import { playGameHref } from '../../play/play';
import { count_, fmtPct, games_ } from '../../ui/format';
import Icon from '../../ui/Icon';
import { GamesLink } from '../../ui/GamesLink';
import { Head, SubHead } from '../../ui/InsightParts';
import { Kpi, KpiChange, KpiGrid } from '../../ui/Kpi';
import { LoadingStats } from '../../ui/LoadingStats';
import { ShowAll } from '../../ui/ShowAll';
import type { Before } from './before';
import PatternsCard from './PatternsCard';

/** Thrown games and openings listed before "Show all" (openings on phones only: a wider screen scrolls them). */
const THROWN = 8;
const PHONE_ROWS = 8;
const GRID2 = 'grid grid-cols-[minmax(0,1fr)] items-start gap-5 min-[1181px]:grid-cols-2 max-sm:gap-3';
const COLUMN = 'grid grid-cols-[minmax(0,1fr)] gap-5 max-sm:gap-3';
/** Under a figure that needs a fair mix of wins and losses. */
const MIXED = 'Needs a mix of wins and losses';
const RESULT_LABEL = { win: 'Wins', draw: 'Draws', loss: 'Losses' } as const;

/** Win% (your side) as a word-free tone: green when the engine likes your position, red when it doesn't. */
const winTone = (w: number | undefined) =>
  w === undefined ? 'text-muted-foreground' : w >= 55 ? 'text-ok' : w <= 45 ? 'text-destructive' : '';
const moveOf = (ply: number) => Math.ceil(ply / 2);

/** The opponents' figure under yours, on screens that hide the opponents' column (`hide-sm`). */
const OppSmall = ({ children }: { children: ReactNode }) => (
  <span className="block text-xs font-normal text-muted-foreground min-[961px]:hidden">opp. {children}</span>
);

/** The Play quality tab: what the engine reviews say about how you play, by the default review method. */
export default function QualityTab({ games, before }: { games: GameFact[]; before?: Before }) {
  const facts = useReviewFacts();
  const failed = useReviewFactsFailed();
  // starts at the default method; picking another one here only changes this view, as on the review page
  const [method, setMethod] = useState(() => loadPrefs().method);
  const acc = (v: number | undefined) => (v === undefined ? '–' : formatAccuracy(method, v));

  const [allThrown, setAllThrown] = useState(false);
  const [allOpenings, setAllOpenings] = useState(false);
  // the games picked when the button was pressed: reviews finishing behind the dialog must not change them
  const [bulkFor, setBulkFor] = useState<string[] | null>(null);
  const reviewed = useMemo(() => games.filter((g) => g.reviewed).length, [games]);
  const s = useMemo(() => {
    if (!facts) return undefined;
    const rs = joinReviews(games, facts, method);
    const phases = phaseStats(rs);
    const bias = reviewBias(games, rs);
    const months = accuracyByMonth(rs);
    return {
      rs,
      sum: qualitySummary(rs),
      phases,
      bias,
      sample: bias ? balancedSample(games) : [],
      // over mostly lost games you are behind in every phase, whatever your play is like
      weakest: bias ? undefined : weakestPhase(phases),
      conv: conversion(rs),
      thrown: thrownGames(rs),
      openings: openingOutcomes(rs),
      byResult: accuracyByResult(rs),
      trend: [
        {
          key: 'me',
          label: 'You',
          color: 'var(--accent)',
          data: months.map((p) => ({ date: p.date, value: p.acc })),
        },
        {
          key: 'opp',
          label: 'Opponents',
          color: 'var(--muted)',
          dashed: true,
          data: months.map((p) => ({ date: p.date, value: p.oppAcc })),
        },
      ] satisfies TrendLine[],
    };
  }, [facts, games, method]);

  const was = useMemo(() => {
    if (!s || !facts || !before) return undefined;
    const old = joinReviews(before.games, facts, method);
    const of = (f: (r: MyReview) => number) => change(s.rs.map(f), old.map(f));
    // a different mix of wins and losses among the reviews would pass for a change in play
    const fair = !s.bias && !reviewBias(before.games, old);
    return fair ? { acc: of((r) => r.me.acc), blunders: of((r) => r.me.blunders) } : undefined;
  }, [s, facts, before, method]);
  const { state } = useStatsFilters();
  const from = before && previousName(state.range, before.period);
  const gamesOf = useGamesHref();

  if (!s) return <LoadingStats failed={failed} retry={retryReviewFacts} />;
  const pending = reviewed - s.rs.length;
  if (!s.rs.length)
    return (
      <Card flush>
        <EmptyState
          title={pending > 0 ? `Working out ${pending.toLocaleString()} reviews…` : 'No reviewed games in this view'}
          actions={
            pending > 0 ? undefined : (
              <Button asChild>
                <Link to="/games?review=unreviewed">Review games</Link>
              </Button>
            )
          }
        >
          {pending > 0
            ? 'Play quality is read from your engine reviews. This runs once in the background.'
            : 'Play quality comes from engine reviews. Select games on the Games page to review them in bulk.'}
        </EmptyState>
      </Card>
    );

  const { sum, conv, bias } = s;
  const share = Math.round((s.rs.length / games.length) * 100);
  const errLine = [
    count_(sum.mistakes, 'mistake', 'mistakes', 1),
    ...(method === 'chesscom' ? [count_(sum.misses, 'miss', 'misses', 1)] : []),
    count_(sum.inaccuracies, 'inaccuracy', 'inaccuracies', 1),
  ].join(' · ');
  return (
    <>
      <div className="-mt-1 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <p className="text-sm text-muted-foreground">
          From{' '}
          {pending > 0 ? (
            count_(s.rs.length, 'reviewed game')
          ) : (
            <GamesLink n={s.rs.length} to={gamesOf({ review: 'reviewed' })}>
              {count_(s.rs.length, 'reviewed game')}
            </GamesLink>
          )}{' '}
          ({share}% of this view)
          {pending > 0 && `, ${pending.toLocaleString()} more being worked out`}.{' '}
          {share < 50 && (
            <Link to={gamesOf({ review: 'unreviewed' })} className="link">
              Review more games
            </Link>
          )}
        </p>
        <MethodPicker compact value={method} onChange={setMethod} />
      </div>

      {bias && (
        <Card className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
          <div className="min-w-0 flex-1 basis-80">
            <h2>Your reviews lean towards {RESULT_LABEL[bias.result].toLowerCase()}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {RESULT_LABEL[bias.result]} are {bias.reviewedPct}% of your reviewed games but {bias.allPct}% of all games
              in this view.{' '}
              {bias.result === 'loss' ? 'You would look weaker than you are' : 'The figures would mislead'}, so accuracy
              and the winning and lost position figures are left out until the mix is closer.
            </p>
          </div>
          {s.sample.length > 0 && (
            <Button onClick={() => setBulkFor(s.sample)}>
              Review {s.sample.length.toLocaleString()} more to balance
            </Button>
          )}
        </Card>
      )}
      {bulkFor && <BulkReviewDialog ids={bulkFor} onClose={() => setBulkFor(null)} />}

      <KpiGrid>
        <Kpi
          icon="target"
          label="Accuracy"
          value={bias ? '–' : acc(sum.acc)}
          sub={bias ? MIXED : `Opponents ${acc(sum.oppAcc)}`}
          change={<KpiChange change={was?.acc} from={from} />}
        />
        <Kpi
          icon="thumbdown"
          label="Blunders per game"
          value={sum.blunders.toFixed(1)}
          sub={errLine}
          change={<KpiChange change={was?.blunders} from={from} better="down" />}
        />
        <Kpi
          icon="trophy"
          label="Winning positions won"
          value={bias || conv.convertedPct === undefined ? '–' : fmtPct(conv.convertedPct)}
          sub={bias ? MIXED : `${conv.converted.toLocaleString()} of ${conv.winning.toLocaleString()} games`}
        />
        <Kpi
          icon="heart"
          label="Lost positions saved"
          value={bias || conv.savedPct === undefined ? '–' : fmtPct(conv.savedPct)}
          sub={bias ? MIXED : `${conv.saved.toLocaleString()} of ${conv.losing.toLocaleString()} games`}
        />
      </KpiGrid>

      <PatternsCard rs={s.rs} method={method} />

      <div className={GRID2}>
        <div className={COLUMN}>
          <Card flush>
            <Head
              title="By phase"
              note={
                s.weakest
                  ? `You lose most ground in the ${s.weakest.phase.toLowerCase()}: accuracy ${acc(s.weakest.acc)} against ${acc(s.weakest.oppAcc)}`
                  : `${bias ? 'Errors' : 'Accuracy and errors'} in each part of the game`
              }
            />
            <div className="tw">
              <table>
                <thead>
                  <tr>
                    <th className="left">Phase</th>
                    {!bias && (
                      <>
                        <th>Accuracy</th>
                        <th className="hide-sm" title="Your opponents' accuracy">
                          Opp.
                        </th>
                      </>
                    )}
                    <th title="Your mistakes, misses and blunders per 10 of your moves in this phase">Errors / 10</th>
                    <th className="hide-sm" title="Your opponents' mistakes, misses and blunders per 10 moves">
                      Opp.
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {s.phases.map((p) => (
                    <tr key={p.phase} className={p.games < MIN_GAMES ? 'opacity-60' : ''}>
                      <td className="left">
                        {p.phase}
                        {p === s.weakest && (
                          <span className="ml-2 text-xs font-semibold text-destructive">weakest</span>
                        )}
                        <span className="block text-xs text-muted-foreground">{games_(p.games)}</span>
                      </td>
                      {!bias && (
                        <>
                          <td>
                            {acc(p.acc)}
                            <OppSmall>{acc(p.oppAcc)}</OppSmall>
                          </td>
                          <td className="hide-sm">{acc(p.oppAcc)}</td>
                        </>
                      )}
                      <td>
                        <b>{p.errPer10?.toFixed(1) ?? '–'}</b>
                        <OppSmall>{p.oppErrPer10?.toFixed(1) ?? '–'}</OppSmall>
                      </td>
                      <td className="hide-sm">{p.oppErrPer10?.toFixed(1) ?? '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="px-5 py-3 text-xs text-muted-foreground">
              {sum.firstErrorMove !== undefined && <>Your first mistake comes around move {sum.firstErrorMove}. </>}
              {fmtPct(sum.clean)} of your games have no mistake at all.
            </p>
          </Card>
          <Card>
            <Head
              title="Thrown games"
              note={`Games you stood clearly winning in (about +4) but ${conv.drawnFromWinning ? 'drew or ' : ''}lost: ${conv.lostFromWinning.toLocaleString()} lost, ${conv.drawnFromWinning.toLocaleString()} drawn`}
            />
            {s.thrown.length === 0 ? (
              <p className="text-sm text-muted-foreground">None: every winning position became a win.</p>
            ) : (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-1">
                {s.thrown.slice(0, allThrown ? undefined : THROWN).map((t) => (
                  <div key={t.game.id} className="flex min-w-0 items-center gap-2">
                    <Link
                      to={`/game/${t.game.id}/review?view=moves&ply=${t.throwPly ?? t.winningPly}`}
                      className="-ml-2 flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1.5 text-foreground no-underline hover:bg-muted"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">
                          {t.game.myResult === 'draw' ? 'Drew with' : 'Lost to'} {t.game.opponent}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          Winning at move {moveOf(t.winningPly)}
                          {t.throwPly && <>, lost it at {moveOf(t.throwPly)}</>}
                          {t.game.termination === 'timeout' && <> · on time</>} · {dayLabel(t.game)}
                        </span>
                      </span>
                      {t.loss !== undefined && (
                        <span className="shrink-0 text-sm font-semibold text-destructive" title="Winning chances lost">
                          −{Math.round(t.loss)}%
                        </span>
                      )}
                    </Link>
                    <Button asChild variant="outline" size="icon" className="shrink-0">
                      <Link
                        to={playGameHref(t.game.id, t.winningPly, 'win')}
                        aria-label={`Win it against the engine: ${t.game.opponent}, move ${moveOf(t.winningPly)}`}
                        title="Play the winning position against the engine"
                      >
                        <Icon name="swords" />
                      </Link>
                    </Button>
                  </div>
                ))}
                {!allThrown && s.thrown.length > THROWN && (
                  <ShowAll total={s.thrown.length} onClick={() => setAllThrown(true)} className="mt-2" />
                )}
              </div>
            )}
          </Card>
        </div>
        <div className={COLUMN}>
          <Card>
            <Head title="Accuracy over time" note="Monthly average, months with 3 or more reviewed games" />
            {bias ? (
              <p className="text-sm text-muted-foreground">{MIXED}, like the other accuracy figures.</p>
            ) : s.trend[0].data.length > 1 ? (
              <>
                <TrendChart lines={s.trend} label="Your and your opponents' accuracy by month" format={acc} />
                <TrendKey lines={s.trend} />
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Review games from more months to see a trend.</p>
            )}
            {!bias && (
              <>
                <SubHead>By result</SubHead>
                <div className="grid grid-cols-3 gap-3">
                  {s.byResult.map((r) => (
                    <div key={r.result} className="rounded-xl bg-muted px-3 py-2">
                      <div className="text-xs text-muted-foreground">{RESULT_LABEL[r.result]}</div>
                      <div className="text-lg font-bold tabular-nums">{acc(r.acc)}</div>
                      <div className="text-xs text-muted-foreground">
                        <GamesLink n={r.games} to={gamesOf({ review: 'reviewed', result: r.result })}>
                          {games_(r.games)}
                        </GamesLink>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </Card>
          <Card flush>
            <Head
              title="Where your openings leave you"
              note="Your winning chances by the engine after move 10 and 15 (50% is level), 5 reviewed games or more"
            />
            {s.openings.length === 0 ? (
              <p className="px-5 pb-4.5 text-sm text-muted-foreground">Not enough reviewed games per opening yet.</p>
            ) : (
              <div className="tw sm:max-h-125 sm:overflow-y-auto">
                <table>
                  <thead>
                    <tr>
                      <th className="left">Opening</th>
                      <th>Games</th>
                      <th>Move 10</th>
                      <th>Move 15</th>
                      <th className="hide-sm">Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.openings.map((o, i) => (
                      <tr
                        key={`${o.color}${o.family}`}
                        className={cn(!allOpenings && i >= PHONE_ROWS && 'max-sm:hidden')}
                      >
                        <td className="left">
                          <Link
                            to={`/openings?${writeStatsUrl(new URLSearchParams({ sel: o.family }), { ...state, color: o.color })}`}
                            className="text-foreground"
                          >
                            {o.family}
                          </Link>
                          <span className="block text-xs text-muted-foreground">as {o.color}</span>
                        </td>
                        <td>
                          <GamesLink
                            n={o.games}
                            to={gamesOf({ review: 'reviewed', color: o.color, opening: o.family })}
                          />
                        </td>
                        <td className={cn('font-semibold', winTone(o.win20))}>
                          {o.win20 === undefined ? '–' : `${Math.round(o.win20)}%`}
                        </td>
                        <td className={cn('font-semibold', winTone(o.win30))}>
                          {o.win30 === undefined ? '–' : `${Math.round(o.win30)}%`}
                        </td>
                        <td className="hide-sm">{fmtPct(o.pct)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!allOpenings && s.openings.length > PHONE_ROWS && (
                  <ShowAll
                    total={s.openings.length}
                    onClick={() => setAllOpenings(true)}
                    className="p-3 text-center sm:hidden"
                  />
                )}
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
