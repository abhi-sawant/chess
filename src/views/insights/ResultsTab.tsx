import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { dayLabel } from '../../import/dates';
import {
  byLength,
  byRatingGap,
  endingProfile,
  MIN_GAMES,
  opponents,
  overall,
  performanceByPool,
  streaks,
  upsets,
  type InsightGame,
  type Upset,
} from '../../stats/insights';
import { useStatsFilters } from '../../ui/filterStore';
import { fmtDiff, fmtPct } from '../../ui/format';
import { FewGamesNote, Head, SubHead } from '../../ui/InsightParts';
import { Kpi, KpiGrid } from '../../ui/Kpi';
import { PLATFORM_LABEL, poolLabel } from '../../ui/reviewQueue';
import { ScoreBars, ScoreKey } from '../../ui/ScoreBars';
import { ShowAll } from '../../ui/ShowAll';
import Findings from './Findings';

const int = (n: number) => n.toLocaleString();
const COLUMNS = 'grid grid-cols-[minmax(0,1fr)] items-start gap-5 min-[1181px]:grid-cols-2 max-sm:gap-3';
const COLUMN = 'grid grid-cols-[minmax(0,1fr)] gap-5 max-sm:gap-3';
const RESULT_WORD = { win: 'won', loss: 'lost', draw: 'drawn' } as const;
/** Opponents listed before "Show all". */
const OPPONENTS = 8;

function UpsetList({ items, won }: { items: Upset[]; won: boolean }) {
  if (!items.length)
    return (
      <p className="text-sm text-muted-foreground">
        {won ? 'No wins against higher-rated opponents yet.' : 'No losses to lower-rated opponents.'}
      </p>
    );
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-1">
      {items.map(({ game: g, gap }) => (
        <Link
          key={g.id}
          to={`/game/${g.id}/review`}
          className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5 text-foreground no-underline hover:bg-muted"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">
              {won ? 'Beat' : 'Lost to'} {g.opponent} ({g.oppRating})
            </span>
            <span className="block text-xs text-muted-foreground">
              {g.opening.name} · <span className="capitalize">{g.timeClass}</span> · {dayLabel(g)}
            </span>
          </span>
          <span
            className={
              won ? 'shrink-0 text-sm font-semibold text-ok' : 'shrink-0 text-sm font-semibold text-destructive'
            }
          >
            {gap > 0 ? '+' : '−'}
            {Math.abs(gap)}
          </span>
        </Link>
      ))}
    </div>
  );
}

/** The Results tab: what the game facts say about your results, read against your opponents' ratings. */
export default function ResultsTab({ games }: { games: InsightGame[] }) {
  const s = useMemo(
    () => ({
      overall: overall(games),
      pools: performanceByPool(games),
      streaks: streaks(games),
      gap: byRatingGap(games),
      upsets: upsets(games),
      length: byLength(games),
      endings: endingProfile(games),
      opponents: opponents(games),
    }),
    [games],
  );
  const [allOpponents, setAllOpponents] = useState(false);

  const main = s.pools.find((p) => p.games >= MIN_GAMES);
  const needsRated = s.pools.length ? `Needs ${MIN_GAMES} rated games` : 'No rated games';
  const cur = s.streaks.current;
  const { filtered } = useStatsFilters();
  return (
    <>
      <Findings games={games} />
      <KpiGrid>
        <Kpi
          icon="trophy"
          label="Score"
          value={fmtPct(s.overall.score.pct)}
          sub={`${int(s.overall.score.wins)}W · ${int(s.overall.score.draws)}D · ${int(s.overall.score.losses)}L`}
        />
        <Kpi
          icon="scale"
          label="Against expectation"
          value={
            s.overall.pointsVsExpected === undefined ? (
              '–'
            ) : (
              <span title="Points scored above or below what the rating gaps predicted">
                {fmtDiff(s.overall.pointsVsExpected)} pts
              </span>
            )
          }
          sub={s.overall.score.expPct !== undefined ? `Expected ${fmtPct(s.overall.score.expPct)}` : 'No rated games'}
        />
        <Kpi
          icon="target"
          label="Performance"
          value={main ? int(main.performance) : '–'}
          sub={
            main ? (
              <>
                {poolLabel(main)} <span className="capitalize">{main.timeClass}</span> · rated {int(main.rating)}
              </>
            ) : (
              needsRated
            )
          }
        />
        <Kpi
          icon="flame"
          label={filtered ? 'Current streak in this view' : 'Current streak'}
          value={cur ? `${cur.length} ${RESULT_WORD[cur.result]}` : '–'}
          sub={`Best ${s.streaks.longestWin} won · ${s.streaks.longestUnbeaten} unbeaten`}
        />
      </KpiGrid>

      <div className={COLUMNS}>
        <div className={COLUMN}>
          <Card>
            <Head
              title="Against stronger and weaker opponents"
              note="Opponent's rating compared with yours. Score counts a draw as half."
            />
            <ScoreBars rows={s.gap} />
            <ScoreKey />
          </Card>
        </div>
        <div className={COLUMN}>
          <Card flush>
            <Head title="Performance rating" note="What your results were worth, per site and time control" />
            <div className="tw">
              <table>
                <thead>
                  <tr>
                    <th className="left">Pool</th>
                    <th>Games</th>
                    <th title="Your average rating in these games">Rating</th>
                    <th className="hide-sm" title="Average rating of your opponents">
                      Opponents
                    </th>
                    <th>Performance</th>
                  </tr>
                </thead>
                <tbody>
                  {s.pools.map((p) => {
                    const d = p.performance - p.rating;
                    return (
                      <tr key={`${poolLabel(p)}${p.timeClass}`} className={p.games < MIN_GAMES ? 'opacity-60' : ''}>
                        <td className="left">
                          {poolLabel(p)} <span className="capitalize">{p.timeClass}</span>
                        </td>
                        <td>{int(p.games)}</td>
                        <td>{int(p.rating)}</td>
                        <td className="hide-sm">{int(p.avgOpp)}</td>
                        <td>
                          {p.games < MIN_GAMES ? (
                            '–'
                          ) : (
                            <>
                              <b>{int(p.performance)}</b>{' '}
                              <span
                                className={cn(
                                  'text-xs',
                                  Math.abs(d) < 15 ? 'text-muted-foreground' : d > 0 ? 'text-ok' : 'text-destructive',
                                )}
                              >
                                {d >= 0 ? '+' : '−'}
                                {Math.abs(d)}
                              </span>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {s.pools.length === 0 && (
                <p className="px-5 pb-4.5 text-sm text-muted-foreground">No rated games in this view.</p>
              )}
            </div>
          </Card>
          <Card>
            <Head title="Game length" note="Short losses usually go wrong in the opening" />
            <ScoreBars rows={s.length} />
            <ScoreKey />
          </Card>
        </div>
      </div>

      <Card flush>
        <Head title="How games end" note="Share of all games in each time control, draws included" />
        <div className="tw max-sm:[&_:is(th,td)]:px-2 max-sm:[&_th]:whitespace-normal max-sm:[&_:is(th,td):first-child]:pl-5">
          <table>
            <thead>
              <tr>
                <th className="left">Time control</th>
                <th className="hide-sm">Games</th>
                <th className="hide-sm">Won on time</th>
                <th>Lost on time</th>
                <th>You resigned</th>
                <th title="Games you lost by checkmate">Mated</th>
                <th>Drawn</th>
              </tr>
            </thead>
            <tbody>
              {s.endings.map((e) => (
                <tr key={e.timeClass}>
                  <td className="left capitalize">{e.timeClass}</td>
                  <td className="hide-sm">{int(e.games)}</td>
                  <td className="hide-sm">{fmtPct(e.wonOnTime)}</td>
                  <td>{fmtPct(e.lostOnTime)}</td>
                  <td>{fmtPct(e.resigned)}</td>
                  <td>{fmtPct(e.mated)}</td>
                  <td>{fmtPct(e.draws)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <Head title="Upsets" note="Biggest rating gaps you overcame, and the ones that went the other way" />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-5 min-[1181px]:grid-cols-2">
          <div>
            <SubHead>Best wins</SubHead>
            <UpsetList items={s.upsets.wins} won />
          </div>
          <div>
            <SubHead>Losses to lower-rated players</SubHead>
            <UpsetList items={s.upsets.losses} won={false} />
          </div>
        </div>
      </Card>

      <Card flush>
        <Head title="Opponents you meet most" note="Players you have faced 3 times or more" />
        {s.opponents.length === 0 ? (
          <p className="px-5 pb-4.5 text-sm text-muted-foreground">No repeat opponents in this view.</p>
        ) : (
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th className="left">Opponent</th>
                  <th>Games</th>
                  <th className="hide-sm">Won</th>
                  <th className="hide-sm">Drawn</th>
                  <th className="hide-sm">Lost</th>
                  <th>Score</th>
                  <th className="hide-sm">Last played</th>
                </tr>
              </thead>
              <tbody>
                {s.opponents.slice(0, allOpponents ? undefined : OPPONENTS).map((o) => (
                  <tr key={o.key}>
                    <td className="left">
                      <Link to={`/games?vs=${encodeURIComponent(o.label)}&site=${o.platform}`} className="link">
                        {o.label}
                      </Link>{' '}
                      <span className="text-xs text-muted-foreground">{PLATFORM_LABEL[o.platform]}</span>
                    </td>
                    <td>{int(o.games)}</td>
                    <td className="hide-sm">{int(o.wins)}</td>
                    <td className="hide-sm">{int(o.draws)}</td>
                    <td className="hide-sm">{int(o.losses)}</td>
                    <td>{fmtPct(o.pct)}</td>
                    <td className="hide-sm">{dayLabel(o.last)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {s.opponents.length > OPPONENTS && !allOpponents && (
              <ShowAll total={s.opponents.length} onClick={() => setAllOpponents(true)} className="p-3 text-center" />
            )}
          </div>
        )}
      </Card>

      <FewGamesNote />
    </>
  );
}
