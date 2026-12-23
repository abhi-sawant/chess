import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { reviewHref, type GameStep } from '../../gamesTrail';
import Icon from '../../ui/Icon';

/** To the previous and next game of the Games list the user came from. */
export default function ListSteps({
  steps: { at, of, prev, next },
  className,
}: {
  steps: GameStep;
  className?: string;
}) {
  const step = (id: string | undefined, label: string, icon: 'prev' | 'next') =>
    id ? (
      <Button asChild variant="outline" size="icon">
        <Link to={reviewHref(id)} aria-label={label} title={label}>
          <Icon name={icon} />
        </Link>
      </Button>
    ) : (
      <Button variant="outline" size="icon" disabled aria-label={label}>
        <Icon name={icon} />
      </Button>
    );
  return (
    <nav aria-label="Games list" className={cn('flex items-center justify-between gap-2', className)}>
      {step(prev, 'Previous game in the list', 'prev')}
      <span className="text-xs text-muted-foreground tabular-nums">
        Game {at.toLocaleString()} of {of.toLocaleString()} in your list
      </span>
      {step(next, 'Next game in the list', 'next')}
    </nav>
  );
}
