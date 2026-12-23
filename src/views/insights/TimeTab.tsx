import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/page-header';
import type { GameFact } from '../../db/gameFacts';
import { retryReviewFacts, useReviewFacts, useReviewFactsFailed } from '../../db/useReviewFacts';
import { loadPrefs } from '../../engine/prefs';
import { dayLabel } from '../../import/dates';
import { joinReviews } from '../../stats/reviewInsights';
import {
  clockLeadScores,
  clockUse,
  joinClocks,
  lostOnTimeBetter,
  pressureErrors,
  timeSummary,
  troubleScores,
} from '../../stats/timeInsights';
import { count_, fmtPct, games_ } from '../../ui/format';
import { Head, SubHead } from '../../ui/InsightParts';
import { Kpi, KpiGrid } from '../../ui/Kpi';
import { LoadingStats } from '../../ui/LoadingStats';
import { ScoreBars, ScoreKey } from '../../ui/ScoreBars';
import { ShowAll } from '../../ui/ShowAll';

const GRID2 = 'grid grid-cols-[minmax(0,1fr)] items-start gap-5 min-[1181px]:grid-cols-2 max-sm:gap-3';
const COLUMN = 'grid grid-cols-[minmax(0,1fr)] gap-5 max-sm:gap-3';
/** Games listed before "Show all". */
const LISTED = 8;
/** Moves in time trouble needed before their error rate is shown. */
const MIN_LOW_MOVES = 30;
const pct0 = (n: number | undefined) => (n === undefined ? '–' : `${Math.round(n)}%`);

/** The Clock tab: how you use your clock, from the games' clock comments (and the reviews, for errors). */
export default function TimeTab({ games }: { games: GameFact[] }) {
  const facts = useReviewFacts();
  const failed = useReviewFactsFailed();
  const [allLost, setAllLost] = useState(false);
  const [method] = useState(() => loadPrefs().method);
  const s = useMemo(() => {
    const cs = joinClocks(games);
    return {
      cs,
      sum: timeSummary(cs),
      trouble: troubleScores(cs),
      lead: clockLeadScores(cs),
      use: clockUse(cs),
    };
  }, [games]);
  const rv = useMemo(() => {
    if (!facts) return undefined;
    const rs = joinReviews(games, facts, method);
    return { pressure: pressureErrors(rs), lostBetter: lostOnTimeBetter(rs) };
  }, [facts, games, method]);

  if (!s.cs.length)
    return (
      <Card flush>
        <EmptyState title="No clock times in these games">
          Time stats need the clock times in the game record. Chess.com and Lichess games have them; daily games and
          many PGN files don't.
        </EmptyState>
      </Card>
    );

  const { sum } = s;
  const p = rv?.pressure;
  const none = s.trouble.find((r) => r.key === 'none');
  const mine = s.trouble.find((r) => r.key === 'me');
  // an error rate over a handful of moves says nothing
  const enough = !!p && p.movesLow >= MIN_LOW_MOVES;
  return (
    <>
      <p className="-mt-1 text-sm text-muted-foreground">
        From {games_(s.cs.length)} with clock times. Time trouble is a tenth of your starting time or less (never under
        10 seconds), or running out of time.
      </p>

      <KpiGrid>
        <Kpi
          icon="clock"
          label="Games in time trouble"
          value={pct0(sum.trouble)}
          sub={`Opponents ${pct0(sum.oppTrouble)}`}
        />
        <Kpi
          icon="trophy"
          label="Score in time trouble"
          value={mine?.games ? fmtPct(mine.pct) : '–'}
          sub={none?.games ? `When only you were · ${fmtPct(none.pct)} when neither` : 'When only you were'}
        />
        <Kpi
          icon="x"
          label="Losses on time"
          value={pct0(sum.lostOnTimePct)}
          sub={`${games_(sum.lostOnTime)} · won ${sum.wonOnTime.toLocaleString()} on time`}
        />
        <Kpi
          icon="bolt"
          label="Errors in time trouble"
          value={enough && p.lowPer10 !== undefined ? p.lowPer10.toFixed(1) : '–'}
          sub={
            !p?.games
              ? 'Per 10 moves, from reviews'
              : !enough
                ? `Too few moves in time trouble (${p.movesLow})`
                : `per 10 moves · ${p.normalPer10?.toFixed(1) ?? '–'} otherwise`
          }
        />
      </KpiGrid>

      <div className={GRID2}>
        <div className={COLUMN}>
          <Card>
            <Head title="Score and the clock" note="Score counts a draw as half" />
            <SubHead>Who got into time trouble</SubHead>
            <ScoreBars rows={s.trouble} />
            <ScoreKey />
            <SubHead>Clock at move 20, compared with your opponent&apos;s</SubHead>
            <p className="mb-2.5 text-xs text-muted-foreground">
              Only the {games_(s.lead.games)} that reached move 20. You score {fmtPct(s.lead.pct)} in them, and shorter
              games are left out.
            </p>
            <ScoreBars
              rows={s.lead.rows}
              reference="your average there"
              diffTitle="Score compared with your average in games that reached move 20, in percentage points"
            />
            <ScoreKey reference="Your average in these games" />
          </Card>
          <Card>
            <Head
              title="Lost on time in a better position"
              note="Reviewed games you lost on time with 60% or more winning chances on the board"
            />
            {!rv ? (
              <LoadingStats failed={failed} retry={retryReviewFacts} />
            ) : !rv.lostBetter.length ? (
              <p className="text-sm text-muted-foreground">None in your reviewed games.</p>
            ) : (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-1">
                {rv.lostBetter.slice(0, allLost ? undefined : LISTED).map(({ game: g, endWin }) => (
                  <Link
                    key={g.id}
                    to={`/game/${g.id}/review`}
                    className="-mx-2 flex min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 text-foreground no-underline hover:bg-muted"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">Lost to {g.opponent}</span>
                      <span className="block text-xs text-muted-foreground">
                        {g.opening.name} · <span className="capitalize">{g.timeClass}</span> · {dayLabel(g)}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold text-ok" title="Your winning chances at the end">
                      {Math.round(endWin)}%
                    </span>
                  </Link>
                ))}
                {!allLost && rv.lostBetter.length > LISTED && (
                  <ShowAll total={rv.lostBetter.length} onClick={() => setAllLost(true)} className="mt-2" />
                )}
              </div>
            )}
          </Card>
        </div>
        <div className={COLUMN}>
          <Card flush>
            <Head title="Clock left" note="Average share of the starting time left after each move" />
            <div className="tw">
              <table>
                <thead>
                  <tr>
                    <th className="left">After move</th>
                    <th>Games</th>
                    <th>You</th>
                    <th>Opponents</th>
                  </tr>
                </thead>
                <tbody>
                  {s.use.map((u) => (
                    <tr key={u.move}>
                      <td className="left">{u.move}</td>
                      <td>{u.games.toLocaleString()}</td>
                      <td>
                        <b>{pct0(u.me)}</b>
                      </td>
                      <td>{pct0(u.opp)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="px-5 py-3 text-xs text-muted-foreground">
              Less than your opponents means you spend more time early on. Increments can take the clock over 100%.
            </p>
          </Card>
          <Card>
            <Head
              title="Mistakes under time pressure"
              note="Your mistakes, misses and blunders per 10 moves, from reviewed games with clock times"
            />
            {!p || !p.games ? (
              <p className="text-sm text-muted-foreground">Review games to see how the clock affects your moves.</p>
            ) : (
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-muted px-3 py-2">
                  <div className="text-xs text-muted-foreground">In time trouble</div>
                  <div className="text-lg font-bold tabular-nums">{enough ? (p.lowPer10?.toFixed(1) ?? '–') : '–'}</div>
                  <div className="text-xs text-muted-foreground">{count_(p.movesLow, 'move')}</div>
                </div>
                <div className="rounded-xl bg-muted px-3 py-2">
                  <div className="text-xs text-muted-foreground">Otherwise</div>
                  <div className="text-lg font-bold tabular-nums">{p.normalPer10?.toFixed(1) ?? '–'}</div>
                  <div className="text-xs text-muted-foreground">{games_(p.games)}</div>
                </div>
                <div className="rounded-xl bg-muted px-3 py-2">
                  <div className="text-xs text-muted-foreground">Share of your errors</div>
                  <div className="text-lg font-bold tabular-nums">{enough ? pct0(p.lowShare) : '–'}</div>
                  <div className="text-xs text-muted-foreground">made in time trouble</div>
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
