import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Card } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/page-header';
import { useGameFacts } from '../db/useGameFacts';
import { applyFilters } from '../stats';
import { preGameRatings, withSittings } from '../stats/insights';
import { useStatsFilters } from '../ui/filterStore';
import { games_ } from '../ui/format';
import { StatsFilterControls } from '../ui/StatsFilters';
import QualityTab from './insights/QualityTab';
import ResultsTab from './insights/ResultsTab';
import TimeTab from './insights/TimeTab';

const TABS = [
  ['results', 'Results'],
  ['quality', 'Play quality'],
  ['time', 'Time'],
] as const;
type Tab = (typeof TABS)[number][0];

export default function Insights() {
  const all = useGameFacts();
  const [params] = useSearchParams();
  const tab: Tab = TABS.find(([t]) => t === params.get('tab'))?.[0] ?? 'results';
  const { f, reset } = useStatsFilters();
  /** The same filters on another tab. */
  const tabLink = (t: Tab) => {
    const p = new URLSearchParams(params);
    if (t === 'results') p.delete('tab');
    else p.set('tab', t);
    return { search: p.toString() };
  };
  const mine = useMemo(() => applyFilters(all ?? [], {}), [all]);
  // ratings from before each game (Chess.com reports them after) and each game's place in its sitting, both worked out
  // over all your games before filtering
  const pre = useMemo(() => withSittings(preGameRatings(mine)), [mine]);
  const games = useMemo(() => applyFilters(pre, f), [pre, f]);

  if (!all)
    return (
      <>
        <PageHeader title="Insights" />
        <p className="text-sm text-muted-foreground">Loading…</p>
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
      <PageHeader title="Insights" end={<span className="text-xs text-muted-foreground">{games_(games.length)}</span>}>
        <ButtonGroup aria-label="Insights">
          {TABS.map(([t, label]) => (
            <ButtonGroupItem key={t} asChild active={t === tab}>
              <Link to={tabLink(t)} aria-current={t === tab ? 'page' : undefined}>
                {label}
              </Link>
            </ButtonGroupItem>
          ))}
        </ButtonGroup>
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
            Try a longer date range or another time control.
          </EmptyState>
        </Card>
      ) : tab === 'quality' ? (
        <QualityTab games={games} />
      ) : tab === 'time' ? (
        <TimeTab games={games} />
      ) : (
        <ResultsTab games={games} />
      )}
    </>
  );
}
