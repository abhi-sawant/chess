import { useMemo } from 'react';
import { Card } from '@/components/ui/card';
import { byTimeOfDay, byWeekday, sessionStats, weekHourGrid, type InsightGame } from '../../stats/insights';
import { count_ } from '../../ui/format';
import { FewGamesNote, Head, SubHead } from '../../ui/InsightParts';
import { ScoreBars, ScoreKey } from '../../ui/ScoreBars';
import { WeekHeatmap } from '../../ui/WeekHeatmap';

/** The When you play tab: sittings, and the days and hours you play at. */
export default function WhenTab({ games }: { games: InsightGame[] }) {
  const s = useMemo(
    () => ({
      sessions: sessionStats(games),
      weekday: byWeekday(games),
      hours: byTimeOfDay(games),
      grid: weekHourGrid(games),
    }),
    [games],
  );
  return (
    <>
      <Card>
        <Head
          title="Days and hours"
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

      <Card>
        <Head
          title="Sessions and tilt"
          note={`${count_(s.sessions.sessions, 'sitting')}, ${s.sessions.avgGames.toFixed(1)} games on average. Daily games are left out.`}
        />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-5 min-[1181px]:grid-cols-2">
          <div>
            <SubHead>The next game in a sitting</SubHead>
            <ScoreBars rows={s.sessions.after} />
          </div>
          <div>
            <SubHead>By game number in the sitting</SubHead>
            <ScoreBars rows={s.sessions.byIndex} />
          </div>
        </div>
        <ScoreKey />
      </Card>
      <FewGamesNote />
    </>
  );
}
