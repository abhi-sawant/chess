import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { dayLabel } from '../../import/dates';
import Findings from './Findings';
import { Head, SubHead } from '../../ui/InsightParts';
import { cn } from '@/lib/utils';
import {
  byLength,
  byRatingGap,
  byTimeOfDay,
  byWeekday,
  endingProfile,
  MIN_GAMES,
  opponents,
  overall,
  performanceByPool,
  repertoire,
  sessionStats,
  streaks,
  upsets,
  weekHourGrid,
  type InsightGame,
  type ScoreRow,
  type Upset,
} from '../../stats/insights';
import { useStatsFilters, writeStatsUrl } from '../../ui/filterStore';
import Icon from '../../ui/Icon';
import { Kpi } from '../../ui/Kpi';
import { PLATFORM_LABEL, poolLabel } from '../../ui/reviewQueue';
import { Diff, ScoreBars, ScoreKey } from '../../ui/ScoreBars';
import { WeekHeatmap } from '../../ui/WeekHeatmap';
import { fmtDiff, fmtPct } from '../../ui/format';

const int = (n: number) => n.toLocaleString();
const GRID2 = 'grid grid-cols-[minmax(0,1fr)] gap-5 min-[1181px]:grid-cols-2 max-sm:gap-3';
const RESULT_WORD = { win: 'won', loss: 'lost', draw: 'drawn' } as const;

function UpsetList({ items, won }: { items: Upset[]; won: boolean }) {
  if (!items.length)
    return (
      <p className="text-sm text-muted-foreground">{won ? 'No wins against higher-rated opponents yet.' : 'None.'}</p>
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
            <span className="block truncate text-xs text-muted-foreground">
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

/** Opening families with one colour: games, score and score against the ratings. */
function RepertoireTable({ rows, color }: { rows: ScoreRow[]; color: 'White' | 'Black' }) {
  const nav = useNavigate();
  const { state } = useStatsFilters();
  /** the opening with this table's colour and the page's filters, so it shows the same games */
  const hrefOf = (family: string) =>
    `/openings?${writeStatsUrl(new URLSearchParams({ sel: family }), { ...state, color: color === 'White' ? 'white' : 'black' })}`;
  const usual = `Score compared with your usual as ${color}, allowing for your opponents' ratings, in percentage points`;
  return (
    <Card flush>
      <Head title={`Repertoire as ${color}`} note="Opening families played 3 times or more" />
      {rows.length === 0 ? (
        <p className="px-5 pb-4.5 text-sm text-muted-foreground">Not enough games with {color} in this view.</p>
      ) : (
        <div className="tw max-h-110 overflow-y-auto">
          <table>
            <thead>
              <tr>
                <th className="left">Opening</th>
                <th>Games</th>
                <th>Score</th>
                <th title={usual}>vs usual</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.key}
                  className={r.games < MIN_GAMES ? 'clickrow opacity-60' : 'clickrow'}
                  onClick={() => void nav(hrefOf(r.label))}
                >
                  <td className="left">{r.label}</td>
                  <td>{int(r.games)}</td>
                  <td>{fmtPct(r.pct)}</td>
                  <td>{r.games >= MIN_GAMES ? <Diff value={r.diff} className="text-sm" title={usual} /> : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** The Results tab: what the game facts say about your results, read against your opponents' ratings. */
export default function ResultsTab({ games }: { games: InsightGame[] }) {
  const s = useMemo(() => {
    return {
      overall: overall(games),
      pools: performanceByPool(games),
      streaks: streaks(games),
      gap: byRatingGap(games),
      upsets: upsets(games),
      sessions: sessionStats(games),
      weekday: byWeekday(games),
      hours: byTimeOfDay(games),
      grid: weekHourGrid(games),
      length: byLength(games),
      endings: endingProfile(games),
      white: repertoire(games, 'white'),
      black: repertoire(games, 'black'),
      opponents: opponents(games).slice(0, 12),
    };
  }, [games]);

  const main = s.pools.find((p) => p.games >= MIN_GAMES);
  const cur = s.streaks.current;
  const { filtered } = useStatsFilters();
  return (
    <>
      <Findings games={games} />
      <div className="grid grid-cols-4 gap-5 max-[844px]:grid-cols-2 min-[961px]:max-[1124px]:grid-cols-2 max-sm:gap-3">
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
              'No rated games'
            )
          }
        />
        <Kpi
          icon="flame"
          label={filtered ? 'Current streak in this view' : 'Current streak'}
          value={cur ? `${cur.length} ${RESULT_WORD[cur.result]}` : '–'}
          sub={`Best ${s.streaks.longestWin} won · ${s.streaks.longestUnbeaten} unbeaten`}
        />
      </div>

      <div className={GRID2}>
        <Card>
          <Head
            title="Against stronger and weaker opponents"
            note="Opponent's rating compared with yours. Score counts a draw as half."
          />
          <ScoreBars rows={s.gap} />
          <ScoreKey />
        </Card>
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
      </div>

      <div className={GRID2}>
        <Card>
          <Head
            title="Sessions and tilt"
            note={`${int(s.sessions.sessions)} sittings, ${s.sessions.avgGames} games on average. Daily games are left out.`}
          />
          <SubHead>The next game in a sitting</SubHead>
          <ScoreBars rows={s.sessions.after} />
          <SubHead>By game number in the sitting</SubHead>
          <ScoreBars rows={s.sessions.byIndex} />
          <ScoreKey />
        </Card>
        <Card>
          <Head title="Upsets" note="Biggest rating gaps you overcame, and the ones that went the other way" />
          <SubHead>Best wins</SubHead>
          <UpsetList items={s.upsets.wins} won />
          <SubHead>Toughest losses</SubHead>
          <UpsetList items={s.upsets.losses} won={false} />
        </Card>
      </div>

      <Card>
        <Head
          title="When you play"
          note={`Shade is how many games you played, in your time zone (${Intl.DateTimeFormat().resolvedOptions().timeZone}).`}
        />
        <WeekHeatmap grid={s.grid} />
        <div className="mt-6 grid gap-6 min-[1181px]:grid-cols-2">
          <div>
            <SubHead>By time of day</SubHead>
            <ScoreBars rows={s.hours} />
          </div>
          <div>
            <SubHead>By weekday</SubHead>
            <ScoreBars rows={s.weekday} />
          </div>
        </div>
        <ScoreKey />
      </Card>

      <div className={GRID2}>
        <Card>
          <Head title="Game length" note="Short losses usually go wrong in the opening" />
          <ScoreBars rows={s.length} />
          <ScoreKey />
        </Card>
        <Card flush>
          <Head title="How games end" note="Share of all games in each time control" />
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th className="left">Time control</th>
                  <th>Games</th>
                  <th className="hide-sm">Won on time</th>
                  <th>Lost on time</th>
                  <th>Resigned</th>
                </tr>
              </thead>
              <tbody>
                {s.endings.map((e) => (
                  <tr key={e.timeClass}>
                    <td className="left capitalize">{e.timeClass}</td>
                    <td>{int(e.games)}</td>
                    <td className="hide-sm">{fmtPct(e.wonOnTime)}</td>
                    <td>{fmtPct(e.lostOnTime)}</td>
                    <td>{fmtPct(e.resigned)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className={GRID2}>
        <RepertoireTable rows={s.white} color="White" />
        <RepertoireTable rows={s.black} color="Black" />
      </div>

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
                {s.opponents.map((o) => (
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
          </div>
        )}
      </Card>

      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon name="bulb" size="sm" />
        Groups with fewer than {MIN_GAMES} games are dimmed: too few to tell luck from a pattern.
      </p>
    </>
  );
}
