import type { ReactNode } from 'react';
import { CardHeader } from '@/components/ui/card';
import { MIN_GAMES } from '../stats/insights';
import Icon from './Icon';

/** A card's title row on the Insights page: h2, a muted note, and something on the right. */
export function Head({ title, note, end }: { title: string; note?: string; end?: ReactNode }) {
  return (
    <CardHeader>
      <div>
        <h2>{title}</h2>
        {note && <p>{note}</p>}
      </div>
      {end}
    </CardHeader>
  );
}

export function SubHead({ children }: { children: ReactNode }) {
  return <h3 className="mt-5 mb-2.5 text-sm font-semibold first:mt-0">{children}</h3>;
}

/** Under the score bars and tables. */
export function FewGamesNote() {
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Icon name="bulb" size="sm" />
      Groups with fewer than {MIN_GAMES} games are dimmed: too few to tell luck from a pattern.
    </p>
  );
}
