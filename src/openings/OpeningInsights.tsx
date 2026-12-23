import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { TrendChart } from '../charts/TrendChart';
import type { GameFact } from '../db/gameFacts';
import { useReviewFacts } from '../db/useReviewFacts';
import { loadPrefs } from '../engine/prefs';
import { MIN_GAMES, mostlyRated, openingScores, pointsByMonth } from '../stats/insights';
import { joinReviews, openingOutcomes } from '../stats/reviewInsights';
import { useStatsFilters, writeStatsUrl } from '../ui/filterStore';
import { fmtDiff, fmtPct, games_ } from '../ui/format';
import { Diff } from '../ui/ScoreBars';

const VS_USUAL =
  "Score compared with your usual with this colour, allowing for your opponents' ratings, in percentage points";
const win = (v: number | undefined) => (v === undefined ? '–' : `${Math.round(v)}%`);

/**
 * What the Insights page says about one opening: per colour the score against your usual one and where the engine
 * reviews say it leaves you, then its points (`gamePoints`) added up over time. `own`: its games, of all `games` in view.
 */
export default function OpeningInsights({
  games,
  own,
  points,
}: {
  games: GameFact[];
  own: GameFact[];
  points: Map<string, number>;
}) {
  const reviews = useReviewFacts();
  const { state } = useStatsFilters();
  const rows = useMemo(() => openingScores(games, own), [games, own]);
  // the engine's figures are the same with every review method
  const outcomes = useMemo(
    () => (reviews ? openingOutcomes(joinReviews(own, reviews, loadPrefs().method)) : []),
    [reviews, own],
  );
  const trend = useMemo(() => pointsByMonth(own, points), [own, points]);
  const lines = useMemo(() => [{ key: 'points', label: 'Points', color: 'var(--accent)', data: trend }], [trend]);
  const enough = own.length >= MIN_GAMES;
  return (
    <>
      <div className="tw">
        {/* five columns in a panel that can be 310px wide */}
        <table className="[&_:is(th,td)]:pr-0 [&_:is(th,td):not(:first-child)]:pl-1.5 [&_td:first-child]:whitespace-nowrap [&_th]:tracking-normal [&_th]:normal-case">
          <thead>
            <tr>
              <th className="left">Colour</th>
              <th>Score</th>
              <th title={VS_USUAL}>vs usual</th>
              {outcomes.length > 0 && (
                <>
                  <th title="Your winning chances by the engine after move 10, in 5 or more reviewed games; 50% is level">
                    Move 10
                  </th>
                  <th title="Your winning chances by the engine after move 15, in 5 or more reviewed games; 50% is level">
                    Move 15
                  </th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const o = outcomes.find((x) => x.color === r.key);
              return (
                <tr key={r.key} className={cn(r.games < MIN_GAMES && '*:text-muted-foreground')}>
                  <td className="left">
                    {r.label}
                    <span className="block text-xs text-muted-foreground">{games_(r.games)}</span>
                  </td>
                  <td>{fmtPct(r.pct)}</td>
                  <td>
                    {r.games >= MIN_GAMES && mostlyRated(r) ? (
                      <Diff value={r.diff} className="text-sm" title={VS_USUAL} />
                    ) : (
                      '–'
                    )}
                  </td>
                  {outcomes.length > 0 && (
                    <>
                      <td>{win(o?.win20)}</td>
                      <td>{win(o?.win30)}</td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {enough && trend.length > 2 && (
        <div className="mt-3">
          <p className="text-xs text-muted-foreground">
            Points against your usual score, added up: it falls while this opening costs you points
          </p>
          <TrendChart
            lines={lines}
            label="Points against your usual score, added up by month"
            height={120}
            format={fmtDiff}
          />
        </div>
      )}
      <Link
        to={`/insights?${writeStatsUrl(new URLSearchParams({ tab: 'openings' }), state)}`}
        className="link mt-2 inline-block"
      >
        Compare in Insights
      </Link>
    </>
  );
}
