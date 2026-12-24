import { useDeferredValue, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/page-header';
import { retryGameFacts, useGameFacts, useGameFactsFailed } from '../db/useGameFacts';
import { applyFilters } from '../stats';
import { previousPeriod } from '../stats/compare';
import { preGameRatings, withSittings } from '../stats/insights';
import { filterNames, useGamesHref, useStatsFilters } from '../ui/filterStore';
import { games_ } from '../ui/format';
import { GamesLink } from '../ui/GamesLink';
import { LoadingStats } from '../ui/LoadingStats';
import { insightTab } from '../ui/subPages';
import { StatsFilterControls } from '../ui/StatsFilters';
import OpeningsTab from './insights/OpeningsTab';
import QualityTab from './insights/QualityTab';
import ResultsTab from './insights/ResultsTab';
import TimeTab from './insights/TimeTab';
import WhenTab from './insights/WhenTab';

export default function Insights() {
  const all = useGameFacts();
  const failed = useGameFactsFailed();
  const [params] = useSearchParams();
  const tab = insightTab(params.toString());
  const { f: picked, state, reset } = useStatsFilters();
  // the controls answer at once; a large library follows a moment later
  const f = useDeferredValue(picked);
  const mine = useMemo(() => applyFilters(all ?? [], {}), [all]);
  // ratings from before each game (Chess.com reports them after) and each game's place in its sitting, both worked out
  // over all your games before filtering
  const pre = useMemo(() => withSittings(preGameRatings(mine)), [mine]);
  const games = useMemo(() => applyFilters(pre, f), [pre, f]);
  const before = useMemo(() => {
    const period = previousPeriod(f);
    return period && { period, games: applyFilters(pre, period) };
  }, [pre, f]);
  const gamesOf = useGamesHref();

  if (!all)
    return (
      <>
        <PageHeader title="Insights" />
        <LoadingStats failed={failed} retry={retryGameFacts} />
      </>
    );
  if (mine.length === 0)
    return (
      <>
        <PageHeader title="Insights" />
        <Card flush>
          <EmptyState
            title="No games of yours yet"
            actions={
              <Button asChild>
                <Link to={all.length ? '/settings' : '/import'}>{all.length ? 'Add usernames' : 'Import games'}</Link>
              </Button>
            }
          >
            Insights are worked out from the games matched to your usernames.
          </EmptyState>
        </Card>
      </>
    );

  return (
    <>
      <PageHeader
        title="Insights"
        end={
          <span className="text-xs text-muted-foreground min-[961px]:max-[1360px]:hidden">
            <GamesLink n={games.length} to={gamesOf()}>
              {games_(games.length)}
            </GamesLink>
          </span>
        }
      >
        <StatsFilterControls mine={mine} />
      </PageHeader>

      {games.length === 0 ? (
        <Card flush>
          <EmptyState
            title="No games match these filters"
            actions={
              <Button variant="outline" onClick={reset}>
                Reset filters
              </Button>
            }
          >
            You have no games for: {filterNames(state)}.
          </EmptyState>
        </Card>
      ) : tab === 'when' ? (
        <WhenTab games={games} />
      ) : tab === 'openings' ? (
        <OpeningsTab games={games} />
      ) : tab === 'quality' ? (
        <QualityTab games={games} before={before} />
      ) : tab === 'time' ? (
        <TimeTab games={games} before={before} />
      ) : (
        <ResultsTab games={games} before={before} />
      )}
    </>
  );
}
