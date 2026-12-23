import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tile } from '@/components/ui/tile';
import { drillHref } from '../openings/useCourses';
import { useDueDrills } from '../openings/useDue';
import { useCardCounts } from '../puzzles/store';
import { count_ } from './format';
import Icon, { type IconName } from './Icon';
import { QUEUE_DAYS } from './reviewQueue';

function Task({
  icon,
  title,
  sub,
  action,
  to,
}: {
  icon: IconName;
  title: string;
  sub: string;
  action: string;
  to: string;
}) {
  return (
    <li className="flex min-w-0 flex-1 basis-72 items-center gap-3">
      <Tile size="lg" tone="soft" className="shrink-0">
        <Icon name={icon} />
      </Tile>
      <div className="min-w-0 flex-1">
        <b className="block text-sm font-semibold">{title}</b>
        <span className="block truncate text-xs text-muted-foreground">{sub}</span>
      </div>
      <Button asChild variant="outline" size="sm">
        <Link to={to}>{action}</Link>
      </Button>
    </li>
  );
}

/**
 * On the Overview: the work that is waiting now. `losses`: the To review queue's size. Losses alone don't bring the card
 * up, because the To review card on the same page lists them.
 */
export default function ThisWeekCard({ losses }: { losses: number }) {
  const lines = useDueDrills();
  const puzzles = useCardCounts()?.due;
  // both counts first, so the card doesn't grow under a finger
  if (!lines || puzzles === undefined || !(puzzles || lines.first)) return null;
  return (
    <Card role="region" aria-label="This week">
      <h2 className="mb-3">This week</h2>
      <ul className="flex flex-wrap gap-x-8 gap-y-3.5">
        {puzzles > 0 && (
          <Task
            icon="retry"
            title={`${count_(puzzles, 'puzzle')} due for review`}
            sub="Missed or solved with a hint"
            action="Review"
            to="/puzzles/review?go=1"
          />
        )}
        {lines.first && (
          <Task
            icon="book"
            title={`${count_(lines.count, 'opening line')} due for review`}
            sub={`First: ${lines.first.name}, as ${lines.first.side === 'white' ? 'White' : 'Black'}`}
            action="Practise"
            to={drillHref(lines.first)}
          />
        )}
        {losses > 0 && (
          <Task
            icon="review"
            title={`${count_(losses, 'loss', 'losses')} to review`}
            sub={`Last ${QUEUE_DAYS} days of your games`}
            action="See all"
            to="/games?review=todo"
          />
        )}
      </ul>
    </Card>
  );
}
