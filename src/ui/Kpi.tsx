import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Tile } from '@/components/ui/tile';
import { cn } from '@/lib/utils';
import type { Change } from '../stats/compare';
import { fmtDiff } from './format';
import Icon, { type IconName } from './Icon';

/** A row of KPI cards: four, two by two, or one below the other when the text is set large on a phone. */
export function KpiGrid({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-4 gap-5 max-[844px]:grid-cols-2 max-sm:grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] max-sm:gap-3 min-[961px]:max-[1124px]:grid-cols-2 min-[961px]:max-[60rem]:grid-cols-2">
      {children}
    </div>
  );
}

/**
 * Under a KPI's value: how much it moved from the period before. Coloured only when it is more than luck usually makes.
 * `better` is the direction that is good news; `null` for a figure that is neither.
 */
export function KpiChange({
  change,
  from,
  better = 'up',
  digits = 1,
}: {
  change?: Change;
  /** the period before, in words (`previousName`) */
  from?: string;
  better?: 'up' | 'down' | null;
  digits?: 0 | 1;
}) {
  if (!change || !from) return null;
  const text = fmtDiff(change.delta);
  const good = better && change.delta > 0 === (better === 'up');
  return (
    <em
      className="block text-xs font-medium text-muted-foreground not-italic"
      title={!better || change.sure ? undefined : 'A change this small can be luck'}
    >
      <b className={cn('font-semibold tabular-nums', better && change.sure && (good ? 'text-ok' : 'text-destructive'))}>
        {digits ? text : text.replace(/\.0$/, '')}
      </b>{' '}
      from {from}
    </em>
  );
}

/** A KPI card: icon tile, a label, the value and a muted line under it. `to` opens the games the value counts. */
export function Kpi({
  icon,
  label,
  value,
  sub,
  to,
  change,
}: {
  icon: IconName;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  to?: string;
  /** a `KpiChange` */
  change?: ReactNode;
}) {
  return (
    <Card className="flex items-center gap-3.5 max-sm:gap-2.5">
      <Tile size="xl" tone="soft" className="shrink-0 max-sm:size-9.5">
        <Icon name={icon} />
      </Tile>
      <div className="min-w-0">
        <small className="block text-xs font-medium text-muted-foreground">{label}</small>
        <span className="text-2xl leading-tight font-bold tracking-tight tabular-nums max-sm:text-xl">
          {to ? (
            <Link
              to={to}
              title="See these games"
              className="text-inherit underline decoration-muted-foreground/40 decoration-1 underline-offset-4 hover:decoration-current"
            >
              {value}
            </Link>
          ) : (
            value
          )}
        </span>
        {sub && <em className="block text-xs font-medium text-muted-foreground not-italic">{sub}</em>}
        {change}
      </div>
    </Card>
  );
}
