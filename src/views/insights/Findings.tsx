import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { useReviewFacts } from '../../db/useReviewFacts';
import { loadPrefs } from '../../engine/prefs';
import { findings, type Finding } from '../../stats/findings';
import type { InsightGame } from '../../stats/insights';
import { joinReviews } from '../../stats/reviewInsights';
import { joinClocks } from '../../stats/timeInsights';
import { useGamesHref } from '../../ui/filterStore';
import Icon from '../../ui/Icon';
import { Head } from '../../ui/InsightParts';

const TONE: Record<Finding['tone'], { icon: 'thumbup' | 'thumbdown' | 'bulb'; className: string }> = {
  good: { icon: 'thumbup', className: 'bg-ok/10 text-ok' },
  bad: { icon: 'thumbdown', className: 'bg-destructive/10 text-destructive' },
  neutral: { icon: 'bulb', className: 'bg-muted text-muted-foreground' },
};
const TAB_LINK: Record<Finding['tab'], string> = {
  results: '/insights',
  when: '/insights?tab=when',
  openings: '/insights?tab=openings',
  quality: '/insights?tab=quality',
  time: '/insights?tab=time',
};
const TAB_LABEL: Record<Finding['tab'], string> = {
  results: 'Results',
  when: 'When you play',
  openings: 'Openings',
  quality: 'Play quality',
  time: 'Clock',
};

function Action({ label, to }: { label?: string; to?: string }) {
  if (!to) return null;
  const className = 'text-xs whitespace-nowrap';
  if (!to.startsWith('#'))
    return (
      <Link to={to} className={className}>
        {label}
      </Link>
    );
  // further down this page: a router link would drop the filters from the address
  return (
    <a
      href={to}
      className={className}
      onClick={(e) => {
        e.preventDefault();
        const el = document.getElementById(to.slice(1));
        el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        el?.focus({ preventScroll: true });
      }}
    >
      {label}
    </a>
  );
}

/** The strongest findings over the filtered games, as sentences, at the top of the Results tab. */
export default function Findings({ games }: { games: InsightGame[] }) {
  const facts = useReviewFacts();
  const [method] = useState(() => loadPrefs().method);
  const list = useMemo(
    () => findings(games, facts ? joinReviews(games, facts, method) : [], joinClocks(games)),
    [games, facts, method],
  );
  const gamesOf = useGamesHref();
  const actionOf = (f: Finding) =>
    f.action
      ? { label: f.action.label, to: 'to' in f.action ? f.action.to : gamesOf(f.action.games) }
      : f.tab !== 'results'
        ? { label: `See ${TAB_LABEL[f.tab]}`, to: TAB_LINK[f.tab] }
        : undefined;
  if (!list.length) return null;
  return (
    <Card>
      <Head
        title="What stands out"
        note="The clearest differences in your games. Treat them as hints: one can still be luck."
      />
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">
        {list.map((f) => (
          <li key={f.id} className="flex items-start gap-3">
            <span
              className={cn('mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg', TONE[f.tone].className)}
              aria-hidden
            >
              <Icon name={TONE[f.tone].icon} className="size-4" />
            </span>
            <span className="min-w-0 flex-1 text-sm leading-6">
              {f.text} <Action {...actionOf(f)} />
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
