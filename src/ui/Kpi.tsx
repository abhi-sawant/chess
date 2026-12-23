import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { Tile } from '@/components/ui/tile';
import Icon, { type IconName } from './Icon';

/** A row of KPI cards: four, two by two, or one below the other when the text is set large on a phone. */
export function KpiGrid({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-4 gap-5 max-[844px]:grid-cols-2 max-sm:grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] max-sm:gap-3 min-[961px]:max-[1124px]:grid-cols-2 min-[961px]:max-[60rem]:grid-cols-2">
      {children}
    </div>
  );
}

/** A KPI card: icon tile, a label, the value and a muted line under it. */
export function Kpi({ icon, label, value, sub }: { icon: IconName; label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <Card className="flex items-center gap-3.5 max-sm:gap-2.5">
      <Tile size="xl" tone="soft" className="shrink-0 max-sm:size-9.5">
        <Icon name={icon} />
      </Tile>
      <div className="min-w-0">
        <small className="block text-xs font-medium text-muted-foreground">{label}</small>
        <span className="text-2xl leading-tight font-bold tracking-tight tabular-nums max-sm:text-xl">{value}</span>
        {sub && <em className="block text-xs font-medium text-muted-foreground not-italic">{sub}</em>}
      </div>
    </Card>
  );
}
