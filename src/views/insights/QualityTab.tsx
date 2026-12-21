import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/page-header';
import { cn } from '@/lib/utils';
import { TrendChart, TrendKey, type TrendLine } from '../../charts/TrendChart';
import type { GameFact } from '../../db/gameFacts';
import { useReviewFacts } from '../../db/useReviewFacts';
import { loadPrefs } from '../../engine/prefs';
import { formatAccuracy, METHOD_INFO } from '../../review/methods';
import { MIN_GAMES } from '../../stats/insights';
import {
  accuracyByMonth,
  accuracyByResult,
  conversion,
  joinReviews,
  openingOutcomes,
  phaseStats,
  qualitySummary,
  thrownGames,
  weakestPhase,
} from '../../stats/reviewInsights';
import { fmtPct } from '../../ui/format';
import { Head, SubHead } from '../../ui/InsightParts';
import { Kpi } from '../../ui/Kpi';
import { shortDate } from '../../ui/reviewQueue';

const GRID2 = 'grid grid-cols-[minmax(0,1fr)] gap-5 min-[1181px]:grid-cols-2 max-sm:gap-3';
const RESULT_LABEL = { win: 'Wins', draw: 'Draws', loss: 'Losses' } as const;

/** Win% (your side) as a word-free tone: green when the engine likes your position, red when it doesn't. */
const winTone = (w: number | undefined) =>
  w === undefined ? 'text-muted-foreground' : w >= 55 ? 'text-ok' : w <= 45 ? 'text-destructive' : '';
const moveOf = (ply: number) => Math.ceil(ply / 2);

/** The Play quality tab: what the engine reviews say about how you play, by the default review method. */
export default function QualityTab({ games }: { games: GameFact[] }) {
  const facts = useReviewFacts();
  // the default method, read once per visit (Settings changes it on another page)
  const [method] = useState(() => loadPrefs().method);
  const acc = (v: number | undefined) => (v === undefined ? '–' : formatAccuracy(method, v));

  const reviewed = useMemo(() => games.filter((g) => g.reviewed).length, [games]);
  const s = useMemo(() => {
    if (!facts) return undefined;
    const rs = joinReviews(games, facts, method);
    const phases = phaseStats(rs);
    const months = accuracyByMonth(rs);
    return {
      rs,
      sum: qualitySummary(rs),
      phases,
      weakest: weakestPhase(phases),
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

  if (!s) return <p className="text-sm text-muted-foreground">Loading…</p>;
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

  const { sum, conv } = s;
  const share = Math.round((s.rs.length / games.length) * 100);
  const errLine = [
    `${sum.mistakes} mistakes`,
    ...(method === 'chesscom' ? [`${sum.misses} misses`] : []),
    `${sum.inaccuracies} inaccuracies`,
  ].join(' · ');
  return (
    <>
      <p className="-mt-1 text-sm text-muted-foreground">
        From {s.rs.length.toLocaleString()} reviewed games ({share}% of this view)
        {pending > 0 && `, ${pending.toLocaleString()} more being worked out`}, judged by the{' '}
        {METHOD_INFO[method].label} method (
        <Link to="/settings" className="link">
          change
        </Link>
        ).{' '}
        {share < 50 && (
          <Link to="/games?review=unreviewed" className="link">
            Review more games
          </Link>
        )}
      </p>

      <div className="grid grid-cols-4 gap-5 max-[844px]:grid-cols-2 min-[961px]:max-[1124px]:grid-cols-2 max-sm:gap-3">
        <Kpi icon="target" label="Accuracy" value={acc(sum.acc)} sub={`Opponents ${acc(sum.oppAcc)}`} />
        <Kpi icon="thumbdown" label="Blunders per game" value={sum.blunders.toFixed(1)} sub={errLine} />
        <Kpi
          icon="trophy"
          label="Winning positions won"
          value={conv.convertedPct === undefined ? '–' : fmtPct(conv.convertedPct)}
          sub={`${conv.converted.toLocaleString()} of ${conv.winning.toLocaleString()} games`}
        />
        <Kpi
          icon="heart"
          label="Lost positions saved"
          value={conv.savedPct === undefined ? '–' : fmtPct(conv.savedPct)}
          sub={`${conv.saved.toLocaleString()} of ${conv.losing.toLocaleString()} games`}
        />
      </div>

      <div className={GRID2}>
        <Card flush>
          <Head
            title="By phase"
            note={
              s.weakest
                ? `Most errors in the ${s.weakest.phase.toLowerCase()}: ${s.weakest.errPer10} per 10 moves`
                : 'Accuracy and errors in each part of the game'
            }
          />
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th className="left">Phase</th>
                  <th>Accuracy</th>
                  <th className="hide-sm" title="Your opponents' accuracy">
                    Opp.
                  </th>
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
                      {p === s.weakest && <span className="ml-2 text-xs font-semibold text-destructive">weakest</span>}
                      <span className="block text-xs text-muted-foreground">{p.games.toLocaleString()} games</span>
                    </td>
                    <td>{acc(p.acc)}</td>
                    <td className="hide-sm">{acc(p.oppAcc)}</td>
                    <td>
                      <b>{p.errPer10 ?? '–'}</b>
                    </td>
                    <td className="hide-sm">{p.oppErrPer10 ?? '–'}</td>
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
          <Head title="Accuracy over time" note="Monthly average, months with 3 or more reviewed games" />
          {s.trend[0].data.length > 1 ? (
            <>
              <TrendChart lines={s.trend} label="Your and your opponents' accuracy by month" format={acc} />
              <TrendKey lines={s.trend} />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Review games from more months to see a trend.</p>
          )}
          <SubHead>By result</SubHead>
          <div className="grid grid-cols-3 gap-3">
            {s.byResult.map((r) => (
              <div key={r.result} className="rounded-xl bg-muted px-3 py-2">
                <div className="text-xs text-muted-foreground">{RESULT_LABEL[r.result]}</div>
                <div className="text-lg font-bold tabular-nums">{acc(r.acc)}</div>
                <div className="text-xs text-muted-foreground">{r.games.toLocaleString()} games</div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className={GRID2}>
        <Card>
          <Head
            title="Thrown games"
            note={`Games you stood clearly winning in (about +4) but ${conv.drawnFromWinning ? 'drew or ' : ''}lost: ${conv.lostFromWinning.toLocaleString()} lost, ${conv.drawnFromWinning.toLocaleString()} drawn`}
          />
          {s.thrown.length === 0 ? (
            <p className="text-sm text-muted-foreground">None: every winning position became a win.</p>
          ) : (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-1">
              {s.thrown.map((t) => (
                <Link
                  key={t.game.id}
                  to={`/game/${t.game.id}/review?view=moves&ply=${t.throwPly ?? t.winningPly}`}
                  className="-mx-2 flex min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 text-foreground no-underline hover:bg-muted"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {t.game.myResult === 'draw' ? 'Drew with' : 'Lost to'} {t.game.opponent}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      Winning from move {moveOf(t.winningPly)}
                      {t.throwPly && <> · gave it away with move {moveOf(t.throwPly)}</>}
                      {t.game.termination === 'timeout' && <> · on time</>} · {shortDate(t.game.playedAt)}{' '}
                      {t.game.playedAt.slice(0, 4)}
                    </span>
                  </span>
                  {t.loss !== undefined && (
                    <span className="shrink-0 text-sm font-semibold text-destructive" title="Winning chances lost">
                      −{Math.round(t.loss)}%
                    </span>
                  )}
                </Link>
              ))}
            </div>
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
            <div className="tw max-h-110 overflow-y-auto">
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
                  {s.openings.map((o) => (
                    <tr key={`${o.color}${o.family}`}>
                      <td className="left">
                        <Link to={`/openings?sel=${encodeURIComponent(o.family)}`} className="text-foreground">
                          {o.family}
                        </Link>
                        <span className="block text-xs text-muted-foreground">as {o.color}</span>
                      </td>
                      <td>{o.games.toLocaleString()}</td>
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
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
